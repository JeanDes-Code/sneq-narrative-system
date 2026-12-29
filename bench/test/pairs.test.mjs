// Which turns are paired, and what a judge's two readings count for. No model.
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import * as lib from "../../src/index.ts"
import { seeded, writeJson } from "../common.mjs"
import { sneqEngine } from "../engine.mjs"
import { judgePairs, makePairs, QUESTIONS, resultTable, tally, windows } from "../pairs.mjs"
import { fake } from "../providers.mjs"
import { playRun } from "../run.mjs"
import { quiet, smoke } from "./written.mjs"

const scratch = mkdtempSync(join(tmpdir(), "bench-"))
afterAll(() => rmSync(scratch, { recursive: true, force: true }))

const make = async (name, campaign, probesOnly = null) => {
  const out = join(scratch, name)
  writeJson(join(out, campaign.id, "campaign.json"), campaign)
  writeJson(join(out, "meta.json"), { runs: 1, campaigns: [campaign.id], probesOnly })
  await playRun({ engine: sneqEngine({ lib, provider: fake() }), campaign, dir: join(out, campaign.id, "run1") })
  return out
}
const all = pick => Object.fromEntries(Object.keys(QUESTIONS).map(q => [q, { pick, reason: "" }]))

describe("windows", () => {
  const long = { turns: Array.from({ length: 30 }, (_, i) => ({ say: "a", ...(i < 9 ? { canned: {} } : {}) })), odd: [12, 20] }
  it("hold no written turn and do not overlap", () => {
    for (const seed of ["1", "2", "5"]) {
      const starts = windows(long, 12, seeded(seed)).sort((a, b) => a - b)
      expect(starts.length).toBeGreaterThan(3)
      expect(starts[0]).toBeGreaterThanOrEqual(9)
      starts.slice(1).forEach((s, i) => expect(s - starts[i]).toBeGreaterThanOrEqual(3))
    }
  })
})

describe("pairs", () => {
  let out, copied, written
  const options = { count: 4, controls: 1, seed: "1" }
  beforeAll(async () => {
    out = await make("out", smoke)
    copied = await make("copied", smoke, "/elsewhere")
    written = await make("written", quiet("w"))
  })

  it("takes no written or copied turn", () => {
    expect(() => makePairs({ a: out, b: copied, ...options })).toThrow("--probes")
    expect(() => makePairs({ a: written, b: written, ...options })).toThrow("--probes")
  })

  it("can pair the probes instead", () => {
    const pairs = makePairs({ a: written, b: written, ...options, probes: true })
    expect(pairs.filter(p => !p.control).map(p => p.probe).sort()).toEqual(["got", "never", "told", "untold"])
    expect(pairs[0].a).toContain("PLAYER:")
  })

  it("has each pair judged in both orders: two winners make a tie", async () => {
    const pairs = [{ id: "p1", x: "one", y: "two" }, { id: "p2", x: "three", y: "four" }]
    // p1: the judge takes whatever is on X. p2: it takes "four" wherever that is.
    const ask = async ({ user }) => {
      const x = user.split("</side-X>")[0]
      const verdict = all(x.includes("four") || x.includes("one") || x.includes("two") ? "X" : "Y")
      return verdict
    }
    const { answers } = await judgePairs({ pairs, ask, dir: join(scratch, "judged") })
    const result = tally({ p1: { x: "a", control: false }, p2: { x: "a", control: false } }, answers)
    expect(result.pairs.people).toMatchObject({ wins: 1, losses: 0, ties: 1, flips: 1 })
    expect(resultTable(result)).toContain("two different winners in the two orders: 50.0% of the answers")
  })

  it("shows a judge's noise on the controls", () => {
    const result = tally({ c: { x: "a", control: true } }, { c: [all("X"), all("X")] })
    expect(result.controls.people).toMatchObject({ wins: 1, losses: 1 })
  })
})
