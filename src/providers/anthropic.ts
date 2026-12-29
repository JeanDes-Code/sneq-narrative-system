/** Seats Claude through the API. Needs `@anthropic-ai/sdk`, which finds the credentials by itself. */

import Anthropic from "@anthropic-ai/sdk"
import { jsonSchemaOutputFormat } from "@anthropic-ai/sdk/helpers/json-schema"
import type { Provider, Role } from "../seat.js"

type Effort = "low" | "medium" | "high"
/** `thinking`: the model answers without thinking first. Claude Sonnet 5.5 alone takes it. */
export interface ClaudeSeat { model: string; effort: Effort; thinking?: "between_tools" }

const SONNET = "claude-sonnet-5-6"
const SONNET_55 = "claude-sonnet-5-5"
const HAIKU = "claude-haiku-5-5"

/** The director and the writers get the stronger model. The jobs that only read and sort get the small one. */
export const DEFAULT_SEATS: Record<Role, ClaudeSeat> = {
  director: { model: SONNET, effort: "medium" },
  architect: { model: SONNET, effort: "medium" },
  actor: { model: SONNET, effort: "low" },
  // It writes without thinking first: what takes thought, the recall seat has done beside the director.
  cast: { model: SONNET_55, effort: "low", thinking: "between_tools" },
  narrator: { model: SONNET, effort: "low" },
  recall: { model: HAIKU, effort: "medium" },
  warden: { model: HAIKU, effort: "low" },
  chronicler: { model: HAIKU, effort: "low" },
  faction: { model: HAIKU, effort: "low" },
}

/**
 * USD for a million tokens: input, output, and input read from the cache, on 2026-12-29. A write to the 5-minute cache
 * costs 1.25 of the input price. A model that is not here is billed as unknown. Haiku costs more above 100,000 tokens
 * of prompt, which no seat comes near.
 */
const PRICES: Record<string, [number, number, number]> = { [SONNET]: [2, 10, 0.1], [SONNET_55]: [2, 10, 0.1], [HAIKU]: [0.1, 0.5, 0.01], "claude-opus-5-6": [4, 20, 0.2] }
const WRITE = 1.25

export function anthropic(options: { client?: Anthropic; seats?: Partial<Record<Role, ClaudeSeat>> } = {}): Provider {
  const client = options.client ?? new Anthropic()
  const seats = { ...DEFAULT_SEATS, ...options.seats }
  /** One request, and what it cost. */
  const ask = async (call: Parameters<Provider>[0], { model, effort, thinking }: ClaudeSeat) => {
    // `transform` turns the schema into what the API takes.
    const { type, schema } = jsonSchemaOutputFormat(call.schema as { type: "object" })
    const params = {
      model, max_tokens: 16_000,
      // The system prompt of a role never changes, so it is read from the cache from the second call on.
      system: [{ type: "text" as const, text: call.system, cache_control: { type: "ephemeral" as const } }],
      messages: [{ role: "user" as const, content: call.user }],
      output_config: { effort, format: { type, schema } },
      // A request the model declines is tried on the fallback the API picks. With `thinking` the other models would refuse
      // the request, so it has no fallback: it is asked again below. The SDK's types do not have this value yet.
      ...(thinking === undefined ? { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const } : { thinking: { type: thinking } as unknown as { type: "disabled" } }),
    }
    const { onText } = call
    let message
    if (onText === undefined) message = await client.beta.messages.create(params, { signal: call.signal })
    else {
      const stream = client.beta.messages.stream(params, { signal: call.signal })
      let soFar = ""
      stream.on("streamEvent", e => {
        // A new text block starts the answer over. So does a model that declined mid-way: what it wrote does not stay.
        if (e.type === "content_block_start" && (e.content_block.type === "text" || e.content_block.type === "fallback")) onText(soFar = "")
        else if (e.type === "content_block_delta" && e.delta.type === "text_delta") onText(soFar += e.delta.text)
      })
      message = await stream.finalMessage()
    }
    const u = message.usage
    const written = u.cache_creation_input_tokens ?? 0
    const read = u.cache_read_input_tokens ?? 0
    const price = PRICES[message.model]
    const usage = {
      model: message.model, inputTokens: u.input_tokens + written + read, outputTokens: u.output_tokens,
      usd: price === undefined ? null : ((u.input_tokens + written * WRITE) * price[0] + u.output_tokens * price[1] + read * price[2]) / 1e6,
    }
    return { model, message, usage }
  }
  return async call => {
    const seat = seats[call.role]
    let { model, message, usage } = await ask(call, seat)
    // Without its thinking field, on the usual Sonnet with its fallback: a new answer from the start.
    if (seat.thinking !== undefined && message.stop_reason === "refusal") {
      call.onText?.("")
      const again = await ask(call, { model: SONNET, effort: seat.effort })
      usage = {
        model: again.usage.model, inputTokens: usage.inputTokens + again.usage.inputTokens, outputTokens: usage.outputTokens + again.usage.outputTokens,
        usd: usage.usd === null || again.usage.usd === null ? null : usage.usd + again.usage.usd,
      };
      ({ model, message } = again)
    }
    if (message.stop_reason !== "end_turn") throw new Error(`${model} stopped with "${message.stop_reason}"`)
    const text = message.content.findLast(b => b.type === "text")?.text ?? ""
    return { value: JSON.parse(text) as unknown, usage }
  }
}
