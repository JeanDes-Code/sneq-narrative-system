/** Seats Claude through the API. Needs `@anthropic-ai/sdk`, which finds the credentials by itself. */

import Anthropic from "@anthropic-ai/sdk"
import { jsonSchemaOutputFormat } from "@anthropic-ai/sdk/helpers/json-schema"
import type { Provider, Role } from "../seat.js"

type Effort = "low" | "medium" | "high"
export interface ClaudeSeat { model: string; effort: Effort }

const SONNET = "claude-sonnet-5-6"
const HAIKU = "claude-haiku-5-5"

/** The director and the writers get the stronger model. The jobs that only read and sort get the small one. */
export const DEFAULT_SEATS: Record<Role, ClaudeSeat> = {
  director: { model: SONNET, effort: "low" },
  solo: { model: SONNET, effort: "low" },
  architect: { model: SONNET, effort: "medium" },
  actor: { model: SONNET, effort: "low" },
  cast: { model: SONNET, effort: "low" },
  narrator: { model: SONNET, effort: "low" },
  warden: { model: HAIKU, effort: "low" },
  chronicler: { model: HAIKU, effort: "low" },
  faction: { model: HAIKU, effort: "low" },
}

/**
 * USD for a million tokens: input, output, and input read from the cache, on 2026-12-29. A write to the 5-minute cache
 * costs 1.25 of the input price. A model that is not here is billed as unknown. Haiku costs more above 100,000 tokens
 * of prompt, which no seat comes near.
 */
const PRICES: Record<string, [number, number, number]> = { [SONNET]: [2, 10, 0.1], [HAIKU]: [0.1, 0.5, 0.01], "claude-opus-5-6": [4, 20, 0.2] }
const WRITE = 1.25

/** The prompt cut where its stable parts end. A request has four breakpoints, and the system prompt has one of them. */
function blocks(user: string, stable: readonly number[] = []) {
  const ends = [...new Set(stable)].filter(at => at > 0 && at < user.length)
  // The first holds when the later ones are written again. An entry of the last call is found from the ones after it.
  const marked = new Set([...ends.slice(0, 1), ...ends.slice(-2)])
  return [...ends, user.length].map((end, i) => ({
    type: "text" as const, text: user.slice(ends[i - 1] ?? 0, end), ...(marked.has(end) ? { cache_control: { type: "ephemeral" as const } } : {}),
  }))
}

export function anthropic(options: { client?: Anthropic; seats?: Partial<Record<Role, ClaudeSeat>> } = {}): Provider {
  const client = options.client ?? new Anthropic()
  const seats = { ...DEFAULT_SEATS, ...options.seats }
  return async call => {
    const { model, effort } = seats[call.role]
    // `transform` turns the schema into what the API takes.
    const { type, schema } = jsonSchemaOutputFormat(call.schema as { type: "object" })
    const params = {
      model, max_tokens: 16_000,
      // The system prompt of a role never changes, so it is read from the cache from the second call on.
      system: [{ type: "text" as const, text: call.system, cache_control: { type: "ephemeral" as const } }],
      messages: [{ role: "user" as const, content: blocks(call.user, call.stable) }],
      output_config: { effort, format: { type, schema } },
      // A request the model declines is tried on the fallback the API picks.
      betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const,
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
    if (message.stop_reason !== "end_turn") throw new Error(`${model} stopped with "${message.stop_reason}"`)
    const text = message.content.findLast(b => b.type === "text")?.text ?? ""
    const u = message.usage
    const written = u.cache_creation_input_tokens ?? 0
    const read = u.cache_read_input_tokens ?? 0
    const price = PRICES[message.model]
    return {
      value: JSON.parse(text) as unknown,
      usage: {
        model: message.model, inputTokens: u.input_tokens + written + read, outputTokens: u.output_tokens,
        usd: price === undefined ? null : ((u.input_tokens + written * WRITE) * price[0] + u.output_tokens * price[1] + read * price[2]) / 1e6,
      },
    }
  }
}
