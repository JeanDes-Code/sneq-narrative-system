import type Anthropic from "@anthropic-ai/sdk"
import { describe, expect, it } from "vitest"
import { anthropic } from "../src/providers/anthropic.js"

describe("the API provider, streaming", () => {
  it("gives the text so far, and drops what a model that declined mid-way had written", async () => {
    const events = [
      { type: "content_block_start", content_block: { type: "text" } }, { type: "content_block_delta", delta: { type: "text_delta", text: "{\"no" } },
      { type: "content_block_start", content_block: { type: "fallback" } }, { type: "content_block_start", content_block: { type: "text" } },
      { type: "content_block_delta", delta: { type: "text_delta", text: "{\"a\"" } }, { type: "content_block_delta", delta: { type: "text_delta", text: ":1}" } },
    ]
    let on: (e: unknown) => void = () => undefined
    const client = { beta: { messages: { stream: () => ({
      on: (_: string, f: typeof on) => { on = f },
      finalMessage: async () => {
        for (const e of events) on(e)
        return { model: "m", stop_reason: "end_turn", content: [{ type: "text", text: "{\"a\":1}" }], usage: { input_tokens: 1, output_tokens: 1 } }
      },
    }) } } } as unknown as Anthropic
    const seen: string[] = []
    const answer = await anthropic({ client })({ role: "cast", as: null, system: "s", user: "u", schema: { type: "object", properties: {} }, signal: new AbortController().signal, onText: t => seen.push(t) })
    expect(answer.value).toEqual({ a: 1 })
    expect(seen).toEqual(["", "{\"no", "", "", "{\"a\"", "{\"a\":1}"])
  })
})

describe("a seat with thinking between tools", () => {
  const seats = { cast: { model: "claude-sonnet-5-5", effort: "low" as const, thinking: "between_tools" as const } }
  const ask = async (stops: string[], stream = false) => {
    const sent: Record<string, unknown>[] = []
    const answerOf = (params: { model: string }) => ({ model: params.model, stop_reason: stops[sent.length - 1], content: [{ type: "text", text: "{\"a\":1}" }], usage: { input_tokens: 1_000_000, output_tokens: 0 } })
    const client = { beta: { messages: {
      create: async (params: { model: string }) => { sent.push(params); return answerOf(params) },
      stream: (params: { model: string }) => {
        sent.push(params)
        const at = sent.length
        let on: (e: unknown) => void = () => undefined
        return {
          on: (_: string, f: typeof on) => { on = f },
          finalMessage: async () => {
            on({ type: "content_block_start", content_block: { type: "text" } })
            on({ type: "content_block_delta", delta: { type: "text_delta", text: at === 1 ? "declined" : "{\"a\":1}" } })
            return answerOf(params)
          },
        }
      },
    } } } as unknown as Anthropic
    const seen: string[] = []
    const answer = await anthropic({ client, seats })({ role: "cast", as: null, system: "s", user: "u", schema: { type: "object", properties: {} }, signal: new AbortController().signal, ...(stream ? { onText: (t: string) => seen.push(t) } : {}) })
    return { sent, seen, answer }
  }

  it("sends that field alone, with no fallback", async () => {
    const { sent } = await ask(["end_turn"])
    expect(sent[0]!["thinking"]).toEqual({ type: "between_tools" })
    expect(sent[0]).not.toHaveProperty("fallbacks")
    expect(sent[0]).not.toHaveProperty("betas")
  })

  it("asks Sonnet as usual when the model declines, and starts the text over", async () => {
    const { sent, seen, answer } = await ask(["refusal", "end_turn"], true)
    expect(sent[1]).toMatchObject({ model: "claude-sonnet-5-6", fallbacks: "default", output_config: { effort: "low" } })
    expect(sent[1]).not.toHaveProperty("thinking")
    // Emptied at once, and emptied again when the new block opens.
    expect(seen).toEqual(["", "declined", "", "", "{\"a\":1}"])
    expect(answer.usage).toMatchObject({ model: "claude-sonnet-5-6", inputTokens: 2_000_000, usd: 4 })
  })
})
