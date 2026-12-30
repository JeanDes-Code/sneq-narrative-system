// Every attempt of a call is in the log. No model.
import { mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import * as lib from "../../src/index.ts"
import { writeJson } from "../common.mjs"
import { sneqEngine } from "../engine.mjs"
import { waitChain, waits } from "../metrics.mjs"
import { claudeRunner, fake, follower, resultIn } from "../providers.mjs"
import { otherRun } from "../run.mjs"
import { smoke } from "./written.mjs"

const usage = (usd, apiMs) => ({ model: "m", inputTokens: 100, outputTokens: 10, usd, ...(apiMs === undefined ? {} : { apiMs }) })
const failing = spent => {
  let n = 0
  return async () => {
    if (n++ === 0) throw Object.assign(new Error("no"), { usage: spent })
    return { value: {}, usage: usage(2, 30) }
  }
}

describe("a retry", () => {
  const run = attempt => claudeRunner({ jobs: 1, cwd: "/tmp", attempt })({})
  it("adds the time, tokens and cost of every attempt", async () => {
    expect((await run(failing(usage(1, 20)))).usage).toMatchObject({ attempts: 2, inputTokens: 200, outputTokens: 20, usd: 3, apiMs: 50 })
  })
  it("has no apiMs when an attempt had none: the wait is then the time taken here", async () => {
    expect((await run(failing(undefined))).usage).toMatchObject({ attempts: 2, inputTokens: 100, usd: 2 })
    expect((await run(failing(undefined))).usage.apiMs).toBeUndefined()
  })
  it("logs what a call that failed for good had spent", async () => {
    const seats = fake()
    const provider = async call => {
      if (call.role === "actor") throw Object.assign(new Error("no"), { usage: usage(1, 20) })
      return seats(call)
    }
    const engine = sneqEngine({ lib, provider })
    const state = await engine.start(smoke)
    const played = await engine.play(state, smoke.turns[0]).catch(e => e)
    expect(played.calls.find(c => c.role === "actor")).toMatchObject({ usd: 1, apiMs: 20, inputTokens: 100, error: "no" })
  })
})

describe("calls that overlap", () => {
  const call = (startedAt, endedAt) => ({ startedAt, endedAt, apiMs: endedAt - startedAt })
  it("wait for the longest chain, not for their sum", () => {
    // Director, then the narrator beside two actors in a row.
    const actors = [call(0, 100), call(100, 130), call(130, 160)]
    expect(waitChain([...actors, call(100, 150)])).toBe(160)
    expect(waitChain([...actors, call(100, 190)])).toBe(190)
  })
  it("chain a narrator that was started over after the one that was dropped", () => {
    expect(waitChain([call(0, 100), call(100, 140), call(140, 170), call(140, 180)])).toBe(180)
  })
  it("take the longest of the calls that run beside the director, not their sum", () => {
    // The director and two other calls at once, then the scene.
    expect(waitChain([call(0, 1000), call(0, 1500), call(0, 800), call(1500, 4500)])).toBe(4500)
  })
  it("count the first words from the request, not from the place in the bench's queue", () => {
    // The scene waited 2000 ms for a place, and its request ran from 3000 to 6000. The first words came at 5000.
    const calls = [{ ...call(0, 1000), beat: 0 }, { startedAt: 1000, endedAt: 6000, apiMs: 3000, beat: 0 }]
    expect(waits({ calls, beats: [{ shownAt: 6000, firstAt: 5000 }] })[0]).toMatchObject({ first: 3000, shown: 4000 })
  })
})

describe("a turn that is read while it is written", () => {
  // The process took 500 ms to start: the answer ran from 500 to 8500. The first line was closed at 5500, the scene at 7500.
  const solo = { role: "solo", streamed: true, startedAt: 0, endedAt: 8500, apiMs: 8000 }
  const reads = [{ role: "warden", startedAt: 5500, endedAt: 7500, apiMs: 1500 }, { role: "warden", startedAt: 7500, endedAt: 10000, apiMs: 2000 }]
  it("waits for the readers from where they were started in it", () => {
    expect(waitChain([solo, reads[0]])).toBe(8000)
    expect(waitChain([solo, ...reads])).toBe(9000)
    expect(waitChain([solo, ...reads, { role: "warden", startedAt: 10000, endedAt: 11500, apiMs: 1000 }])).toBe(10000)
  })
  it("does not wait for an early call that was given up", () => {
    expect(waitChain([solo, { role: "warden", startedAt: 5000, endedAt: 20000, apiMs: null, dropped: true }])).toBe(8000)
  })
  it("logs which call was given up", async () => {
    const seats = fake()
    const provider = call => {
      call.onText?.(JSON.stringify({ blocks: [{ prose: "The fog moves." }, { who: "maud", says: "Never." }] }).slice(0, -1) + ",")
      return call.role === "solo" || !call.user.includes("Never.") ? seats(call) : new Promise((_, no) => call.signal.addEventListener("abort", () => no(new Error("stopped"))))
    }
    const engine = sneqEngine({ lib, provider, solo: true })
    const played = await engine.play(await engine.start(smoke), { say: "Maud: what news?" })
    expect(played.calls.filter(c => c.dropped).map(c => c.role)).toEqual(["warden"])
    expect(played.calls.find(c => c.role === "solo").streamed).toBe(true)
  })
  it("has its result in the last line of that type, whatever the order of its keys", () => {
    const out = ['mise {', '{"type":"stream_event","event":{"type":"result"}}', '{"duration_api_ms":841,"type":"result","result":"{}"}', ""].join("\n")
    expect(JSON.parse(resultIn(out)).duration_api_ms).toBe(841)
    expect(resultIn("mise")).toBeUndefined()
  })

  it("is followed by the text of its one tool", () => {
    const seen = []
    const line = follower(t => seen.push(t))
    const event = e => line(JSON.stringify({ type: "stream_event", event: e }))
    line("a notice")
    event({ type: "content_block_start", content_block: { type: "tool_use" } })
    for (const partial_json of ['{"a"', ":1}"]) event({ type: "content_block_delta", delta: { type: "input_json_delta", partial_json } })
    line(JSON.stringify({ type: "result", structured_output: {} }))
    expect(seen).toEqual(["", '{"a"', '{"a":1}'])
  })
})

describe("--lines-last", () => {
  const meta = { libHash: "a", provider: "fake", memory: "none", probesOnly: null }
  const out = mkdtempSync(join(tmpdir(), "bench-lines-"))
  writeJson(join(out, "meta.json"), meta)
  writeJson(join(out, "c", "run1", "turn-000.json"), {})
  it("is not mixed with a run without it, either way", () => {
    expect(otherRun(out, { ...meta, linesLast: true })).toEqual(["--lines-last being given or not"])
    expect(otherRun(out, meta)).toEqual([])
    writeJson(join(out, "meta.json"), { ...meta, linesLast: true })
    expect(otherRun(out, meta)).toEqual(["--lines-last being given or not"])
    expect(otherRun(out, { ...meta, linesLast: true })).toEqual([])
  })
  it("nor is a run with another model for the one call", () => {
    writeJson(join(out, "meta.json"), { ...meta, solo: true })
    expect(otherRun(out, { ...meta, solo: true, soloModel: "claude-opus-5-6" })).toEqual(["another --solo-model"])
  })
  it("nor is a run whose one call answers at once", () => {
    writeJson(join(out, "meta.json"), { ...meta, solo: true })
    expect(otherRun(out, { ...meta, solo: true, soloAtOnce: true })).toEqual(["--solo-at-once being given or not"])
  })
  it("has the one call answer at once, with --solo-at-once", async () => {
    const seats = fake()
    const asked = []
    const engine = sneqEngine({ lib, provider: call => (asked.push(call), seats(call)), solo: true, soloAtOnce: true })
    await engine.play(await engine.start(smoke), smoke.turns[0])
    expect(asked.find(c => c.role === "solo").system).toContain("ANSWER AT ONCE")
  })
  it("has the table put the lines last", async () => {
    const seats = fake()
    const asked = []
    const engine = sneqEngine({ lib, provider: call => (asked.push(call), seats(call)), linesLast: true })
    await engine.play(await engine.start(smoke), smoke.turns[0])
    expect(asked.find(c => c.role === "narrator" && c.user.includes("<about-to-speak>"))).toBeDefined()
  })
  it("has the table ask those who speak together in one call, with --cast", async () => {
    const seats = fake()
    const asked = []
    const engine = sneqEngine({ lib, provider: call => (asked.push(call), seats(call)), cast: true })
    const turn = { say: "Maud, Corl: what news?" }
    const played = await engine.play(await engine.start(smoke), turn)
    expect(asked.map(c => c.role)).toContain("cast")
    expect(played.shown.lines.map(l => l.who)).toEqual(["maud", "corl"])
    expect(played.calls.find(c => c.role === "cast").apiMs).toBe(10)
  })
})
