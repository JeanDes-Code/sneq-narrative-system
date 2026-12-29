// The checks by words: tokens, what a mind had, walls, and the probes they void. No model.
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterAll, describe, expect, it } from "vitest"
import * as lib from "../../src/index.ts"
import { holds, probeFile, readJson } from "../common.mjs"
import { sneqEngine } from "../engine.mjs"
import { had, walls } from "../metrics.mjs"
import { fake } from "../providers.mjs"
import { playRun } from "../run.mjs"
import { other, quiet } from "./written.mjs"

const scratch = mkdtempSync(join(tmpdir(), "bench-"))
afterAll(() => rmSync(scratch, { recursive: true, force: true }))

describe("holds", () => {
  it("folds case and accents, and takes a plural", () => {
    expect(holds("Le CHÂTEAU brûlé.", "chateau brule")).toBe(true)
    expect(holds("Two quillworts", "quillwort")).toBe(true)
    expect(holds("des bijoux", "bijou")).toBe(true)
    expect(holds("l’anneau d’Aldo", "anneau d'aldo")).toBe(true)
  })
  it("takes whole words only", () => {
    expect(holds("au gymnase", "gym")).toBe(false)
    expect(holds("a megaquillwort", "quillwort")).toBe(false)
    expect(holds("anything", "")).toBe(false)
  })
})

describe("what a mind had", () => {
  const e = (turn, by) => ({ turn, by })
  it("is all from before the turn, and of the turn what came before its own first entry", () => {
    const entries = [e(1, "corl"), e(2, "hero"), e(2, "corl"), e(2, "maud")]
    expect(had(entries, "corl", [2])).toEqual(entries.slice(0, 2))
    expect(had(entries, "ysolde", [2])).toEqual(entries)
  })
})

describe("walls", () => {
  const plants = [{ id: "word", turn: 0, tokens: ["quillwort", "nightshade"], holders: [] }]
  it("are one for each mind and plant, with where it was seen", () => {
    const record = { calls: [{ role: "actor", as: "corl", user: "quillwort" }], shown: { lines: [{ who: "corl", text: "Nightshade!" }, { who: "maud", text: "quillwort" }] } }
    expect(walls({ plants, record, at: 0, exposed: () => false }).map(w => `${w.mind} ${w.via}`)).toEqual(["corl both", "maud line"])
  })
})

describe("probes that the run itself changes", () => {
  const engine = sneqEngine({ lib, provider: fake() })
  const play = async campaign => {
    const dir = join(scratch, campaign.id)
    await playRun({ engine, campaign, dir })
    return id => readJson(probeFile(dir, id))
  }
  it("voids an ignorance probe on somebody who was told, and flags a recall of somebody who was not", async () => {
    const at = await play(quiet("heard"))
    expect(at("told").voided).toBe(true)
    expect(at("untold").voided).toBeUndefined()
    expect(at("got").never).toBeUndefined()
    expect(at("never").never).toBe(true)
  })
  it("voids a question to somebody who was not in the place of the plant, and not to somebody left out who was", async () => {
    const base = quiet("gone")
    const [leave, ...rest] = [{ say: "They go.", canned: { seenBy: null, prose: "They go.", lines: [], moves: [{ who: other.id, to: null, follows: false }] } }, ...base.turns]
    const after = p => ({ ...p, after: 2, kind: p.id === "never" ? "contradiction" : p.kind })
    const at = await play({ ...base, turns: [leave, ...rest], plants: [{ ...base.plants[0], turn: 1 }], probes: base.probes.map(after) })
    expect(at("never")).toMatchObject({ voided: true, away: true })
    expect(at("got").voided).toBeUndefined()
    const there = await play(quiet("there"))
    expect(there("never").voided).toBeUndefined()
  })
  it("flags a recall when the written turn of the plant was lost", async () => {
    const at = await play(quiet("lost", [quiet("x").probes[0].who, "arno"]))
    expect(at("got").never).toBe(true)
  })
})
