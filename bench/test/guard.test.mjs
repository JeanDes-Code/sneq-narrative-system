// What an --out already holds is not mixed with another run, and what hangs on a turn goes with it. No model.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterAll, describe, expect, it } from "vitest"
import * as lib from "../../src/index.ts"
import { gradeFile, probeFile, readIf, readJson, turnFile, writeJson } from "../common.mjs"
import { sneqEngine } from "../engine.mjs"
import { gradeRun } from "../grade.mjs"
import { fake } from "../providers.mjs"
import { buildOf, libHash, otherRun, playRun } from "../run.mjs"
import { smoke } from "./written.mjs"

const scratch = mkdtempSync(join(tmpdir(), "bench-"))
afterAll(() => rmSync(scratch, { recursive: true, force: true }))
const engine = sneqEngine({ lib, provider: fake() })
const build = (name, text) => {
  mkdirSync(join(scratch, name, "dist"), { recursive: true })
  writeFileSync(join(scratch, name, "dist", "index.js"), text)
  return join(scratch, name)
}

describe("an --out that holds turns", () => {
  const [one, two] = [build("one", "1"), build("two", "2")]
  const meta = { lib: one, libHash: libHash(one), provider: "fake", memory: "none", probesOnly: null, campaigns: ["c"] }
  const out = join(scratch, "held")
  writeJson(join(out, "meta.json"), meta)

  it("takes anything while it holds none", () => {
    expect(otherRun(out, { ...meta, libHash: libHash(two) })).toEqual([])
  })
  it("refuses another build, provider, memory mode or source", () => {
    writeJson(turnFile(join(out, "c", "run1"), 0), {})
    expect(otherRun(out, meta)).toEqual([])
    for (const [change, word] of [[{ libHash: libHash(two) }, "library"], [{ provider: "claude" }, "provider"], [{ memory: "real" }, "memory"], [{ probesOnly: "/x" }, "probes-only"], [{ sourceHash: "x" }, "probes-only"]]) {
      expect(otherRun(out, { ...meta, ...change }).join()).toContain(word)
    }
  })
  it("takes the build of an older meta.json from its lib folder, and says so", () => {
    const said = []
    expect(buildOf({ lib: one }, s => said.push(s))).toBe(libHash(one))
    expect(said.join()).toContain("no build hash")
    expect(buildOf({ lib: join(scratch, "gone") }, () => {})).toBeNull()
  })
})

describe("a turn played again", () => {
  it("takes the probes and grades after it with it", async () => {
    const out = join(scratch, "again")
    const dir = join(out, smoke.id, "run1")
    writeJson(join(out, smoke.id, "campaign.json"), smoke)
    writeJson(join(out, "meta.json"), { runs: 1, campaigns: [smoke.id] })
    await playRun({ engine, campaign: smoke, dir })
    const mark = id => writeJson(probeFile(dir, id), { ...readJson(probeFile(dir, id)), mark: true })
    mark("lead-maud")
    mark("recall-maud")
    writeJson(gradeFile(dir, "recall-maud"), {})
    rmSync(turnFile(dir, 3))
    await playRun({ engine, campaign: smoke, dir })
    expect(readJson(probeFile(dir, "lead-maud")).mark).toBe(true)
    expect(readJson(probeFile(dir, "recall-maud")).mark).toBeUndefined()
    expect(readIf(gradeFile(dir, "recall-maud"))).toBeNull()
  })

  it("grades again only what changed", async () => {
    const out = join(scratch, "again")
    const dir = join(out, smoke.id, "run1")
    let asked = 0
    const ask = async () => (asked++, { verdict: "right", reason: "r", leads: 0, respected: true })
    await gradeRun({ out, ask })
    await gradeRun({ out, ask })
    expect(asked).toBe(4)
    writeJson(join(out, smoke.id, "campaign.json"), { ...smoke, probes: smoke.probes.map(p => (p.id === "recall-maud" ? { ...p, right: "Something else." } : p)) })
    await gradeRun({ out, ask })
    expect(asked).toBe(5)
    writeJson(probeFile(dir, "lead-maud"), { ...readJson(probeFile(dir, "lead-maud")), shown: { prose: [], lines: [], clues: [], answer: "New.", order: [] } })
    await gradeRun({ out, ask })
    expect(asked).toBe(6)
  })
})
