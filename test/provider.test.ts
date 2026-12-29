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
