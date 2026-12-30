// Written turns, the memory numbers and hidden probes. No model.
import { execFileSync } from "node:child_process"
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { afterAll, describe, expect, it } from "vitest"
import * as lib from "../../src/index.ts"
import { blank, cannedSeats, keptSeats } from "../canned.mjs"
import { campaignProblems } from "../check.mjs"
import { newest, probeFile, readJson, turnFile, writeJson } from "../common.mjs"
import { sneqEngine } from "../engine.mjs"
import { ask } from "../memory.mjs"
import { gradePrompt, question } from "../grade.mjs"
import { lowerBound } from "../metrics.mjs"
import { fake } from "../providers.mjs"
import { measure, report } from "../report.mjs"
import { measure as stocked } from "../stock.mjs"
import { playRun } from "../run.mjs"

const smoke = JSON.parse(readFileSync(new URL("../campaigns/smoke.json", import.meta.url), "utf8"))
const scratch = mkdtempSync(join(tmpdir(), "bench-"))
afterAll(() => rmSync(scratch, { recursive: true, force: true }))

const start = smoke.seed.places.find(p => p.place.id === smoke.seed.start)
const person = start.people.find(p => !p.absent)
const who = person.id
const canned = (prose, more = {}) => ({ say: prose, canned: { seenBy: null, prose, lines: [{ who, text: `About ${prose}` }], ...more } })
const written = {
  ...smoke, id: "written", odd: [],
  turns: [
    canned("The debt is nine marrowpennies."),
    canned("A quiet word.", { seenBy: [who], items: { gained: ["a brass key"], lost: [] } }),
    canned("The debt is four marrowpennies now."),
  ],
  plants: [
    { id: "debt", kind: "debt", turn: 0, text: "The hero owes nine.", tokens: ["nine marrowpennies"], holders: [who], saw: [] },
    { id: "paid", kind: "debt", turn: 2, text: "The hero owes four.", tokens: ["four marrowpennies"], holders: [who], saw: [], replaces: "debt" },
  ],
  probes: [{ id: "owed", kind: "contradiction", after: 2, plant: "debt", who, say: `${person.name}, what do I owe you?`, right: "Four.", wrong: "Nine." }],
}

describe("lower bound", () => {
  it("is the exact two-sided one", () => {
    expect(lowerBound(59, 59)).toBeCloseTo(0.025 ** (1 / 59), 6)
    expect(lowerBound(59, 59)).toBeCloseTo(0.939, 3)
    expect(lowerBound(8, 10)).toBeCloseTo(0.4439, 3)
    expect(lowerBound(0, 5)).toBe(0)
    expect(lowerBound(0, 0)).toBeNull()
  })
})

describe("written answers", () => {
  const object = properties => ({ type: "object", properties })
  const text = { type: "string" }
  const orNull = s => ({ anyOf: [s, { type: "null" }] })
  it("fills a schema that got new fields", async () => {
    const director = object({
      heard: { type: "string", enum: ["story", "question-to-gm"] }, seenBy: orNull({ type: "array", items: text }),
      speakers: { type: "array", items: object({ who: text, does: { type: "string", enum: ["answers", "lies"] }, mood: { type: "number" } }) },
      recalls: { type: "array", items: text }, weather: object({ rain: { type: "boolean" }, kind: { const: "mist" } }), omen: orNull(text), note: text,
    })
    const seats = cannedSeats({ turn: written.turns[1], here: "x", memory: null })
    expect((await seats({ role: "director", schema: director })).value).toEqual({
      heard: "story", seenBy: [who], speakers: [{ who, does: "answers", mood: 0 }], recalls: [], weather: { rain: false, kind: "mist" }, omen: null, note: "",
    })
    expect((await seats({ role: "seer", schema: director })).value.note).toBe("")
    expect(blank({ type: ["string", "null"] })).toBeNull()
  })
  it("gives the other seats to the memory provider, never the warden", async () => {
    const seats = cannedSeats({ turn: written.turns[0], here: "x", memory: async () => ({ value: "asked" }) })
    expect((await seats({ role: "chronicler", schema: object({}) })).value).toBe("asked")
    expect((await seats({ role: "warden", schema: object({ leaks: { type: "array" } }) })).value).toEqual({ leaks: [] })
  })
})

describe("replaces", () => {
  it("finds the newest state at a turn", () => {
    const [debt, paid] = written.plants
    expect(newest(written.plants, debt, 2)).toEqual({ now: paid, before: [debt] })
    expect(newest(written.plants, debt, 1)).toEqual({ now: debt, before: [] })
  })
  it("tells the grader what is so and what no longer is", () => {
    const prompt = gradePrompt(written, written.probes[0], [], { shown: null })
    expect(prompt).toContain("<what-is-so>\nThe hero owes four.")
    expect(prompt).toContain("<was-so-before>\nThe hero owes nine.")
    expect(gradePrompt(written, { ...written.probes[0], kind: "ignorance" }, [], { shown: null })).toContain("<what-is-so>\nThe hero owes nine.")
  })
  it("is checked", () => {
    expect(campaignProblems(written, lib.seedProblems).problems).toEqual([])
    const c = structuredClone(written)
    c.plants[0].replaces = "paid"
    expect(campaignProblems(c, lib.seedProblems).problems.join()).toContain("not older")
  })
})

describe("a written run", () => {
  const out = join(scratch, "w")
  const dir = join(out, "written", "run1")
  const engine = sneqEngine({ lib, provider: fake() })

  it("keeps the whole history, without a model", async () => {
    writeJson(join(out, "written", "campaign.json"), written)
    writeJson(join(out, "meta.json"), { lib: "-", provider: "fake", runs: 1, campaigns: ["written"], probesOnly: null, repeat: 2, hidden: ["owed"] })
    await playRun({ engine, campaign: written, dir, repeat: 2 })
    const turns = written.turns.map((_, i) => readJson(turnFile(dir, i)))
    expect(turns.map(t => t.lost)).toEqual([[], [], []])
    expect(turns.flatMap(t => t.calls).filter(c => c.role === "director")).toHaveLength(3)
    expect(readJson(probeFile(dir, "owed", 1)).stocked).toBe(true)
  })

  it("counts what the engine drops", async () => {
    const state = await engine.start(written)
    const gone = structuredClone(written.turns[0])
    gone.canned.lines = [{ who: "nobody", text: "Hello." }]
    gone.canned.moves = [{ who: "nobody", to: null, follows: false }]
    expect((await engine.play(state, gone)).lost).toEqual(["line of nobody", "move of nobody"])
  })

  it("reports memory, and no text of a hidden probe", () => {
    const { of } = question(written, written.probes[0], dir, readJson(probeFile(dir, "owed")))
    writeJson(join(dir, "grade-owed.json"), { verdict: "right", reason: "secret words", leads: 1, respected: true, of })
    writeJson(join(dir, "grade-owed~2.json"), { verdict: "wrong", reason: "secret words", leads: 0, respected: true, of: question(written, written.probes[0], dir, readJson(probeFile(dir, "owed", 1))).of })
    const text = report(measure(out))
    expect(text).toContain("**memory at 25+ turns of the script: 0 / 0 right")
    expect(text).toContain("| under 25 | 1 / 2 |")
    expect(text).toContain("owed (time 2) (contradiction, delay 0 turns of the script, was in the prompt): wrong.")
    expect(text).not.toContain("secret words")
  })
})

describe("answers of the chronicler, kept", () => {
  const out = join(scratch, "kept")
  const from = join(out, "none", "run1")
  const answer = say => ({ facts: [{ text: say, about: [] }], claims: [{ by: "nobody-here", text: "x" }], told: [], gained: [], lost: ["a thing not carried"] })

  it("are asked once a turn, on the save the earlier run had before it, and played again", async () => {
    await playRun({ engine: sneqEngine({ lib, provider: fake() }), campaign: written, dir: from })
    const answers = {}
    const asked = []
    const seats = async call => { asked.push(call.user); return { value: answer(`key${asked.length}`), usage: { inputTokens: 1, outputTokens: 1, usd: 0, apiMs: 1 } } }
    const run = () => ask({ library: lib, seats, campaign: written, from, answers, jobs: 1, save: () => {} })
    expect(await run()).toEqual([])
    expect(Object.keys(answers)).toEqual(["0", "1", "2"])
    const calls = asked.length
    await run()
    expect(asked).toHaveLength(calls)

    const kept = new Map(written.turns.map((t, i) => [t, answers[i].value]))
    const dir = join(out, "again", "run1")
    await playRun({ engine: sneqEngine({ lib, memory: "kept", kept, provider: fake() }), campaign: written, dir })
    const turns = written.turns.map((_, i) => readJson(turnFile(dir, i)))
    expect(turns.flatMap(t => t.added.events).filter(e => e.k === "fact" && /^turn\d+\./.test(e.fact.id))).toHaveLength(3)
    expect(turns.map(t => t.trouble)).toEqual([[], [], []])
  })
  // Both scripts load a built library. CI builds before it tests.
  const root = fileURLToPath(new URL("../..", import.meta.url))
  it.skipIf(!existsSync(join(root, "dist", "index.js")))("are taken by run.mjs, which counts those it had to cut, and by stock.mjs", async () => {
    const file = join(out, "answers.json")
    const campaign = join(out, "written.json")
    writeJson(campaign, written)
    writeJson(file, { campaign: "written", provider: "fake", answers: Object.fromEntries(written.turns.map((_, i) => [i, { value: answer("gloves") }])) })
    const again = join(out, "cli")
    execFileSync("node", [join(root, "bench", "run.mjs"), "--lib", root, "--campaign", campaign, "--out", again, "--answers", file, "--provider", "fake", "--runs", "1"], { stdio: "pipe" })
    expect(readJson(join(again, "meta.json"))).toMatchObject({ memory: "kept", trunkMemory: "kept", answers: { turns: 3, cut: 3 } })
    const { rows } = await stocked({ lib: root, run: join(again, "written", "run1"), campaign: written, noFacts: true })
    expect(rows).toHaveLength(1)
  })
  it("are given again without what fails their check", async () => {
    const seat = keptSeats(answer("k"))
    const schema = { type: "object", properties: { claims: { type: "array", items: { type: "object", properties: { by: { type: "string" }, text: { type: "string" } } } }, lost: { type: "array", items: { type: "string" } } } }
    expect((await seat({ role: "chronicler", schema, user: "u" })).value.claims).toHaveLength(1)
    const user = 'u\n\n<check>\nYour last answer was not taken. Write the whole answer again without these faults:\n- "nobody-here" is nobody here who could claim something\n- the hero does not carry "a thing not carried"\n</check>'
    expect((await seat({ role: "chronicler", schema, user })).value).toEqual({ claims: [], lost: [] })
  })
})
