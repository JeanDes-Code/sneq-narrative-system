import { chmodSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import Anthropic from "@anthropic-ai/sdk"
import { describe, expect, it } from "vitest"
import { z } from "zod"
import { anthropic } from "../src/providers/anthropic.js"
import { claudeCli } from "../src/providers/claude-cli.js"
import { mailbox } from "../src/providers/mailbox.js"
import { ask, seatFor, type Call, type Job, type Provider } from "../src/seat.js"
import { Leaks } from "../src/agents/warden.js"

const job: Job<{ n: number }> = { role: "warden", as: null, system: "s", user: "u", schema: z.object({ n: z.number() }), check: v => (v.n > 1 ? ["too big"] : []) }
const call = (): Call => ({ role: "warden", as: null, system: "s", user: "hello", schema: z.toJSONSchema(Leaks) as Record<string, unknown>, signal: new AbortController().signal })
const answers = (...values: unknown[]) => {
  const users: string[] = []
  const provider: Provider = async c => { users.push(c.user); const value = values.shift(); if (value instanceof Error) throw value; return { value } }
  return { provider, users }
}

describe("asking a seat", () => {
  it("asks once more with the faults, then takes what it gets", async () => {
    const { provider, users } = answers({ n: 5 }, { n: 4 })
    expect(await ask(job, { seats: provider, timeoutMs: 1000 })).toEqual({ n: 4 })
    expect(users[1]).toContain("too big")
  })
  it("keeps the first answer when the second call fails", async () => {
    expect(await ask(job, { seats: answers({ n: 5 }, new Error("down")).provider, timeoutMs: 1000 })).toEqual({ n: 5 })
  })
  it("gives up on two answers of the wrong shape, and on silence", async () => {
    await expect(ask(job, { seats: answers({}, "no").provider, timeoutMs: 1000 })).rejects.toThrow(/schema/)
    await expect(ask(job, { seats: () => new Promise(() => undefined), timeoutMs: 20 })).rejects.toThrow("no answer in 20 ms")
  })
  it("seats one agent for one character", () => {
    const [a, b, c] = [answers().provider, answers().provider, answers().provider]
    const seats = { default: a, actor: b, "actor:corl": c }
    expect(seatFor(seats, "actor", "corl")).toBe(c)
    expect(seatFor(seats, "actor", "maud")).toBe(b)
    expect(seatFor(seats, "narrator", null)).toBe(a)
  })
})

describe("who can sit there", () => {
  it("Claude through the API", async () => {
    let sent: Record<string, any> = {}
    const reply = (stop: string) => new Anthropic({
      apiKey: "test", maxRetries: 0,
      fetch: async (_url, init) => {
        sent = JSON.parse(String(init?.body))
        return new Response(JSON.stringify({ id: "m", type: "message", role: "assistant", model: sent["model"], stop_reason: stop, content: [{ type: "text", text: '{"leaks":[]}' }], usage: { input_tokens: 1000, output_tokens: 100 } }), { headers: { "content-type": "application/json" } })
      },
    })
    const got = await anthropic({ client: reply("end_turn") })(call())
    expect(got.value).toEqual({ leaks: [] })
    expect(got.usage!.usd).toBeCloseTo(0.00015)
    expect(sent).toMatchObject({ model: "claude-haiku-5-5", output_config: { effort: "low", format: { type: "json_schema" } } })
    expect(sent["output_config"].format.schema.additionalProperties).toBe(false)
    await expect(anthropic({ client: reply("refusal") })(call())).rejects.toThrow(/refusal/)
  })
  it("Claude through the API, with what the cache read and wrote at its own price", async () => {
    const client = new Anthropic({
      apiKey: "test", maxRetries: 0,
      fetch: async (_url, init) => new Response(JSON.stringify({
        id: "m", type: "message", role: "assistant", model: JSON.parse(String(init?.body)).model, stop_reason: "end_turn", content: [{ type: "text", text: "{}" }],
        usage: { input_tokens: 1000, cache_creation_input_tokens: 1000, cache_read_input_tokens: 1000, output_tokens: 100 },
      }), { headers: { "content-type": "application/json" } }),
    })
    const small = (await anthropic({ client })(call())).usage!
    expect(small.inputTokens).toBe(3000)
    expect(small.usd).toBeCloseTo((1000 * 0.1 + 1000 * 0.125 + 1000 * 0.01 + 100 * 0.5) / 1e6, 10)
    // Sonnet reads its cache at half the usual rate.
    const strong = (await anthropic({ client })({ ...call(), role: "director" })).usage!
    expect(strong.usd).toBeCloseTo((1000 * 2 + 1000 * 2.5 + 1000 * 0.1 + 100 * 10) / 1e6, 10)
  })
  it("Claude through the claude command", async () => {
    const dir = mkdtempSync(join(tmpdir(), "sneq-"))
    const fake = join(dir, "claude")
    writeFileSync(fake, `#!/usr/bin/env node
let s = ""; process.stdin.on("data", d => s += d).on("end", () => console.log(JSON.stringify(s === "hello"
  ? { is_error: false, structured_output: { leaks: [] }, usage: { input_tokens: 3, output_tokens: 4 }, total_cost_usd: 0.1 } : { is_error: true, result: "not signed in" })))`)
    chmodSync(fake, 0o755)
    expect(await claudeCli({ command: fake })(call())).toEqual({ value: { leaks: [] }, usage: { model: "haiku", usd: 0.1, inputTokens: 3, outputTokens: 4 } })
    await expect(claudeCli({ command: fake })({ ...call(), user: "x" })).rejects.toThrow("not signed in")
  })
  it("Claude through the claude command, with nothing of whoever runs it", async () => {
    const dir = mkdtempSync(join(tmpdir(), "sneq-"))
    const fake = join(dir, "claude")
    writeFileSync(fake, `#!/usr/bin/env node
process.stdin.resume().on("end", () => console.log("a notice\\n{not json either\\n" + JSON.stringify({ structured_output: process.argv.slice(2), duration_api_ms: 1234 })))`)
    chmodSync(fake, 0o755)
    const got = await claudeCli({ command: fake })(call())
    const args = got.value as string[]
    const after = (flag: string) => args[args.indexOf(flag) + 1]
    for (const flag of ["--safe-mode", "--no-chrome", "--disable-slash-commands"]) expect(args).toContain(flag)
    expect(after("--permission-mode")).toBe("default")
    expect(JSON.parse(after("--settings")!)).toEqual({ outputStyle: "default" })
    expect(after("--effort")).toBe("low")
    expect(got.usage!.apiMs).toBe(1234)
    expect((await claudeCli({ command: fake })({ ...call(), role: "architect" })).value).toContain("medium")
    const high = (await claudeCli({ command: fake, efforts: { warden: "high" } })(call())).value as string[]
    expect(high[high.indexOf("--effort") + 1]).toBe("high")
  })
  it("Claude through the claude command, with the answer as it is written", async () => {
    const dir = mkdtempSync(join(tmpdir(), "sneq-"))
    const fake = join(dir, "claude")
    writeFileSync(fake, `#!/usr/bin/env node
const say = o => console.log(JSON.stringify(o)), start = { type: "stream_event", event: { type: "content_block_start", content_block: { type: "tool_use" } } }
const add = partial_json => say({ type: "stream_event", event: { type: "content_block_delta", delta: { type: "input_json_delta", partial_json } } })
process.stdin.resume().on("end", () => { console.log("a notice"); say(start); add('{"no'); say(start); add('{"a"'); add(":1}"); say({ type: "result", structured_output: { a: 1, args: process.argv.slice(2) }, duration_api_ms: 12 }) })`)
    chmodSync(fake, 0o755)
    const seen: string[] = []
    const got = await claudeCli({ command: fake })({ ...call(), onText: t => seen.push(t) })
    expect(seen).toEqual(["", '{"no', "", '{"a"', '{"a":1}'])
    expect(got.value).toMatchObject({ a: 1, args: expect.arrayContaining(["stream-json", "--include-partial-messages", "--verbose"]) })
    expect(got.usage!.apiMs).toBe(12)
  })
  it("anybody who can write a file", async () => {
    const dir = mkdtempSync(join(tmpdir(), "sneq-"))
    const waiting = mailbox(dir, { everyMs: 5 })({ ...call(), role: "actor", as: "corl" })
    await new Promise(r => setTimeout(r, 40))
    expect(readdirSync(dir)).toEqual(["0001-actor.corl.call.json"])
    expect(JSON.parse(readFileSync(join(dir, "0001-actor.corl.call.json"), "utf8"))).toMatchObject({ user: "hello" })
    writeFileSync(join(dir, "0001-actor.corl.answer.json"), '{"says":"Hm."}')
    expect((await waiting).value).toEqual({ says: "Hm." })
  })
})
