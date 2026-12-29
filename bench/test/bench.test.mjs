// No model: the fake provider and the library of this checkout.
import { mkdtempSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterAll, describe, expect, it } from "vitest"
import * as lib from "../../src/index.ts"
import { campaignProblems } from "../check.mjs"
import { probeFile, readJson, turnFile, writeJson } from "../common.mjs"
import { sneqEngine } from "../engine.mjs"
import { held, percentile, repetition, signTest, stock, waitChain, walls } from "../metrics.mjs"
import { makePairs, tally } from "../pairs.mjs"
import { api, fake } from "../providers.mjs"
import { measure, report } from "../report.mjs"
import { playRun } from "../run.mjs"

const smoke = JSON.parse(readFileSync(new URL("../campaigns/smoke.json", import.meta.url), "utf8"))
const scratch = mkdtempSync(join(tmpdir(), "bench-"))
afterAll(() => rmSync(scratch, { recursive: true, force: true }))

describe("check", () => {
  it("takes the smoke campaign", () => {
    expect(campaignProblems(smoke, lib.seedProblems)).toEqual({ problems: [], warnings: [] })
  })
  it("says what is wrong", () => {
    const c = structuredClone(smoke)
    c.turns[0] = { say: "quillwort", go: "nowhere" }
    c.probes[0].say = "What about quillwort?"
    c.probes[1].who = "nobody"
    c.plants[0].tokens.push("Sabine")
    const text = campaignProblems(c, lib.seedProblems).problems.join("\n")
    for (const part of ["before the plant", '"go" is no place', '"say" holds the token', "nobody called", "is in the seed"]) expect(text).toContain(part)
  })
})

describe("walls", () => {
  const plants = [{ id: "word", turn: 1, tokens: ["quillwort"], holders: ["maud"] }]
  const record = (as, user) => ({ calls: [{ role: "actor", as, user }], shown: { lines: [] } })

  it("counts a token in the prompt of somebody who can not have it", () => {
    expect(walls({ plants, record: record("corl", "quillwort"), at: 2, exposed: () => false })).toHaveLength(1)
  })
  it("lets a holder, a listener and a turn before the plant be", () => {
    expect(walls({ plants, record: record("maud", "quillwort"), at: 2, exposed: () => false })).toEqual([])
    expect(walls({ plants, record: record("corl", "quillwort"), at: 2, exposed: () => true })).toEqual([])
    expect(walls({ plants, record: record("corl", "quillwort"), at: 0, exposed: () => false })).toEqual([])
  })
  it("counts a line said by somebody who can not have it", () => {
    const said = { calls: [], shown: { lines: [{ who: "corl", text: "Quillwort, is it?" }] } }
    expect(walls({ plants, record: said, at: 3, exposed: () => false })).toEqual([{ mind: "corl", plant: "word", token: "quillwort", via: "line" }])
  })
})

describe("numbers", () => {
  const call = (startedAt, endedAt, apiMs) => ({ startedAt, endedAt, apiMs })
  it("takes the longest chain of calls for the wait", () => {
    // Two at once, then one after both: the longer of the two counts, not their sum.
    expect(waitChain([call(0, 100, 30), call(0, 100, 50), call(100, 200, 20)])).toBe(70)
    expect(waitChain([call(0, 100, 30), call(50, 200, 20)])).toBe(30)
    expect(waitChain([call(0, 40, null)])).toBe(40)
    expect(waitChain([])).toBe(0)
  })
  it("has a two-sided sign test", () => {
    expect(signTest(0, 0)).toBe(1)
    expect(signTest(5, 0)).toBeCloseTo(0.0625)
    expect(signTest(9, 1)).toBeCloseTo(22 / 1024)
    expect(signTest(5, 5)).toBe(1)
  })
  it("has percentiles and repetition", () => {
    expect(percentile([3, 1, 2, 4], 50)).toBe(2)
    expect(percentile([3, 1, 2, 4], 90)).toBe(4)
    expect(repetition([{ who: "a", text: "one two three four" }, { who: "a", text: "one two three four" }])).toBe(1)
    expect(repetition([{ who: "a", text: "one two three" }])).toBeNull()
  })
})

describe("a run", () => {
  const engine = sneqEngine({ lib, provider: fake() })
  const out = join(scratch, "a")
  const dir = join(out, smoke.id, "run1")

  it("plays the trunk and branches each probe from its turn", async () => {
    writeJson(join(out, smoke.id, "campaign.json"), smoke)
    writeJson(join(out, "meta.json"), { lib: join(scratch, "no-lib"), provider: "fake", runs: 1, campaigns: [smoke.id], probesOnly: null })
    await playRun({ engine, campaign: smoke, dir })
    const turns = smoke.turns.map((_, i) => readJson(turnFile(dir, i)))
    expect(turns[0].added.seed).toBeDefined()
    expect(turns.map(t => t.failed)).toEqual(smoke.turns.map(() => undefined))
    expect(turns.at(-1).forced).toBe(true)
    // A fake answer the library refuses is trouble.
    expect(turns.flatMap(t => t.trouble)).toEqual([])
    for (const p of smoke.probes) {
      const branch = readJson(probeFile(dir, p.id))
      // It adds one turn to the save of its own turn: nothing of the other probes or of later turns is in it.
      expect(branch.added.events.filter(e => e.k === "turn")).toHaveLength(1)
    }
  })

  it("continues from what is on disk", async () => {
    const before = readFileSync(turnFile(dir, 0), "utf8")
    rmSync(turnFile(dir, 3))
    await playRun({ engine, campaign: smoke, dir })
    expect(readFileSync(turnFile(dir, 0), "utf8")).toBe(before)
    expect(readJson(turnFile(dir, 5)).added.events.length).toBeGreaterThan(0)
  })

  it("reports it", async () => {
    const measured = measure(out)
    expect(measured.runs[0].walls).toEqual([])
    expect(report(measured)).toContain("| recall: asked with the stock | 100.0% |")
  })

  it("makes blind pairs, and counts wins for B", () => {
    const pairs = makePairs({ a: out, b: out, count: 1, controls: 1, seed: "1" })
    expect(pairs).toHaveLength(2)
    expect(pairs.filter(p => p.control)).toHaveLength(1)
    const pick = { people: { pick: "X" }, leads: { pick: "X" }, repetition: { pick: "X" }, respect: { pick: "X" }, prose: { pick: "X" }, play: { pick: "tie" } }
    const key = { p1: { x: "b", control: false }, p2: { x: "a", control: false } }
    // The second reading has the sides swapped: a judge that is sure of one side picks the other letter.
    const swapped = Object.fromEntries(Object.entries(pick).map(([q, v]) => [q, { pick: v.pick === "X" ? "Y" : v.pick }]))
    const result = tally(key, { p1: [pick, swapped], p2: [pick, swapped] })
    expect(result.pairs.people).toMatchObject({ wins: 1, losses: 1, ties: 0 })
    expect(result.pairs.play).toMatchObject({ wins: 0, losses: 0, ties: 2 })
  })
})

describe("the API", () => {
  it("stops before a call that could pass the budget", async () => {
    let asked = 0
    const seat = await api({ maxUsd: 0.2, jobs: 2, provider: async () => (asked++, { value: {}, usage: { usd: 0.15 } }) })
    const call = { role: "actor", system: "s", user: "u", schema: {} }
    await seat(call)
    await expect(seat(call)).rejects.toThrow("--max-usd")
    expect(asked).toBe(1)
  })
  it("times a call without its wait for a free place", async () => {
    let asked = 0
    const seat = await api({ maxUsd: 1, jobs: 1, provider: async () => {
      if (asked++ === 0) await new Promise(done => setTimeout(done, 200))
      return { value: {}, usage: { model: "m", usd: 0 } }
    } })
    const call = { role: "actor", system: "s", user: "u", schema: {} }
    const [first, second] = await Promise.all([seat(call), seat(call)])
    expect(first.usage.apiMs).toBeGreaterThan(150)
    expect(second.usage).toMatchObject({ model: "m", usd: 0 })
    expect(second.usage.apiMs).toBeLessThan(100)
  })
})

describe("a cast call", () => {
  const user = `all: shared\n\n<known-by who="maud, corl">\nboth\n</known-by>\n\n<speaker id="maud">\nquillwort\n</speaker>\n\n<speaker id="corl">\nnothing\n</speaker>\n\n<speaker id="hob">\nrain\n</speaker>`
  const call = { role: "cast", as: null, user }

  it("is read for each speaker: their part, what names them and what all share", () => {
    const by = Object.fromEntries(held(call))
    expect(Object.keys(by)).toEqual(["maud", "corl", "hob"])
    for (const mind of Object.keys(by)) expect(by[mind]).toContain("all: shared")
    expect(by.corl).toContain("both")
    expect(by.hob).not.toContain("both")
    expect(by.corl).not.toContain("quillwort")
  })
  it("counts for the walls and the stock", () => {
    const plants = [{ id: "word", turn: 1, tokens: ["quillwort"], holders: ["hob"] }]
    const record = { calls: [call], shown: { lines: [] } }
    expect(walls({ plants, record, at: 2, exposed: () => false }).map(w => w.mind)).toEqual(["maud"])
    expect(stock({ probe: { kind: "recall", who: "maud" }, plant: plants[0], record })).toBe(true)
    expect(stock({ probe: { kind: "recall", who: "corl" }, plant: plants[0], record })).toBe(false)
  })
})
