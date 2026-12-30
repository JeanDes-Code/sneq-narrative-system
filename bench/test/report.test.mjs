// What the report counts, and what it says when it can not. No model.
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import * as lib from "../../src/index.ts"
import { probeFile, readJson, turnFile, writeJson } from "../common.mjs"
import { sneqEngine } from "../engine.mjs"
import { gradeRun } from "../grade.mjs"
import { signTest, waits } from "../metrics.mjs"
import { fake } from "../providers.mjs"
import { measure, report } from "../report.mjs"
import { playRun } from "../run.mjs"
import { quiet } from "./written.mjs"

const scratch = mkdtempSync(join(tmpdir(), "bench-"))
afterAll(() => rmSync(scratch, { recursive: true, force: true }))

describe("sign test", () => {
  it("holds for large n", () => {
    expect(signTest(550, 550)).toBeCloseTo(1, 2)
    expect(signTest(600, 500)).toBeCloseTo(0.0028, 3)
    expect(signTest(9, 1)).toBeCloseTo(22 / 1024)
  })
})

describe("the wait until the first words", () => {
  const call = (startedAt, endedAt) => ({ beat: 0, startedAt, endedAt, apiMs: endedAt - startedAt })

  it("counts a call that still runs up to the first block, and none that starts after it", () => {
    const record = { beats: [{ shownAt: 9000, firstAt: 3000 }], calls: [call(0, 1000), call(1000, 8000), call(8000, 9000)] }
    expect(waits(record)).toEqual([{ first: 3000, shown: 9000, done: 9000 }])
  })

  it("ends inside the one call that writes the turn, after the reader of its first block", () => {
    const solo = { ...call(0, 8000), role: "solo", streamed: true }
    const record = { beats: [{ shownAt: 8500, firstAt: 4000 }], calls: [solo, call(3200, 4000), call(3900, 4700), call(7600, 8500)] }
    expect(waits(record)).toEqual([{ first: 4000, shown: 8500, done: 8500 }])
  })
})

describe("the report", () => {
  const campaign = quiet("told")
  const out = join(scratch, "run")
  const dir = join(out, campaign.id, "run1")
  const right = async () => ({ verdict: "right", reason: "r", leads: 1, respected: true })
  const text = () => report(measure(out))
  const row = label => new RegExp(`\\| ${label.replace(/[()]/g, "\\$&")} \\| ([^|]*) \\|`).exec(text())?.[1]

  beforeAll(async () => {
    writeJson(join(out, campaign.id, "campaign.json"), campaign)
    writeJson(join(out, "meta.json"), { lib: scratch, provider: "fake", runs: 1, repeat: 2, memory: "none", campaigns: [campaign.id], probesOnly: null })
    await playRun({ engine: sneqEngine({ lib, provider: fake() }), campaign, dir, repeat: 2 })
  })

  it("gives no memory verdict while probes are not graded", () => {
    expect(row("probes planned")).toBe("8")
    expect(row("probes played")).toBe("8")
    expect(row("probes void (told, or not there)")).toBe("2")
    expect(row("probes graded")).toBe("0")
    expect(text()).toContain("WARNING: 6 probes are not graded")
    expect(text()).not.toContain("memory at 25+")
  })

  it("counts a silent answer and a plant never got as not right, and keeps void probes apart", async () => {
    // "got" says nothing the first time.
    const silent = readJson(probeFile(dir, "got"))
    writeJson(probeFile(dir, "got"), { ...silent, shown: { ...silent.shown, lines: [], order: [] } })
    await gradeRun({ out, ask: right })
    const all = text()
    expect(all).not.toContain("WARNING")
    expect(row("probes graded")).toBe("6")
    expect(all).toContain("memory at 25+ turns of the script: 0 / 0 right")
    expect(all).toContain("| under 25 | 1 / 4 |")
    expect(all).toMatch(/got \(recall, delay 1 turns of the script.*\): silent/)
    expect(all).toMatch(/never \(recall.*never got it/)
    expect(all).toMatch(/## Void probes\n(.*\n)*?- told run 1, told /)
    expect(all).not.toMatch(/told \(ignorance/)
  })

  it("gives the bound over distinct questions with --repeat", () => {
    expect(text()).toContain("not independent")
    expect(text()).toContain("Under 25, over distinct questions: 0 / 2 right")
  })

  it("names the trunk's memory mode, the check by words, and why a number is a dash", () => {
    const all = text()
    expect(all).toContain("Trunk memory mode: none")
    expect(all).toContain("check by words")
    for (const line of all.split("\n").filter(l => l.startsWith("|"))) expect(line).not.toMatch(/– \||\| –$/)
  })

  it("keeps the waits of the trunk and of the probes apart, live turns only, and counts what failed", () => {
    expect(row("wait until shown per request, trunk, p50 (s, estimate)")).toContain("– (no live turn")
    expect(row("wait until shown per request, probes, p50 (s, estimate)")).toBe("0.0")
    expect(row("wait until the first words per request, probes, p50 (s, estimate)")).toContain("or no seat streamed")
    expect(row("failed turns and probes")).toBe("0")
    writeJson(turnFile(dir, 1), { ...readJson(turnFile(dir, 1)), failed: "no", ms: 2500, calls: [{ role: "actor", apiMs: null, inputTokens: 0, outputTokens: 0, startedAt: 0, endedAt: 1, beat: 0 }] })
    expect(row("failed turns and probes")).toBe("1")
    expect(row("time of failed turns and probes (s)")).toBe("2.5")
    expect(row("calls with no apiMs")).toBe("1")
    expect(text()).toContain("1 calls had no apiMs")
  })
})
