import { describe, expect, it } from "vitest"
import { vet } from "../src/plan.js"
import { twoDice, type Rules } from "../src/rules.js"
import { apply, found } from "../src/world.js"
import { check, plan, quay } from "./helpers.js"

const w = found(quay())
const see = (p: Parameters<typeof plan>[0], world = w, rules: Rules = twoDice) => vet(world, plan(p), rules)

describe("what the director may ask for", () => {
  it("reads a plain name as the id it stands for", () => {
    const { plan: p, problems } = see({ speakers: [{ who: "Corl", does: "dodges", gives: [] }], clues: [] })
    expect(problems).toEqual([])
    expect(p.speakers[0]!.who).toBe("corl")
  })
  it("does not let a wary man give up his secret for the asking", () => {
    const { plan: p, problems } = see({ speakers: [{ who: "corl", does: "gives", gives: ["quay.bribe"] }] })
    expect(problems.join()).toMatch(/takes a check on corl/)
    expect(p.speakers).toEqual([{ who: "corl", does: "dodges", gives: [] }])
  })
  it("lets a warm one say it", () => {
    const warm = apply(w, [{ k: "stance", who: "corl", to: "warm" }])
    expect(see({ speakers: [{ who: "corl", does: "gives", gives: ["quay.bribe"] }] }, warm).problems).toEqual([])
  })
  it("does not let anyone give what they do not know", () => {
    expect(see({ speakers: [{ who: "maud", does: "gives", gives: ["quay.bribe"] }] }).problems.join()).toMatch(/maud does not know/)
  })
  it("keeps a clue for a check behind the check", () => {
    const { plan: p, problems } = see({ clues: ["quay.c-slat", "quay.c-scrape", "inn.c-wax"] })
    expect(p.clues).toEqual(["quay.c-scrape"])
    expect(problems).toHaveLength(2)
  })
  it("wins from a person only what they have", () => {
    expect(see({ check: check() }).problems).toEqual([])
    expect(see({ check: check({ wins: ["quay.taken"] }) }).plan.check!.wins).toEqual([])
  })
  it("cuts a line that holds a tell", () => {
    const { plan: p, problems } = see({ happens: ["He was paid ten silver, and it shows.", "A gull lands."] })
    expect(p.happens).toEqual(["A gull lands."])
    expect(problems.join()).toMatch(/gives a secret away/)
  })
  it("needs a found clue behind what the hero works out", () => {
    expect(see({ realises: ["quay.taken"] }).plan.realises).toEqual([])
    const after = apply(w, [{ k: "clue", clue: "quay.c-scrape" }])
    expect(see({ realises: ["quay.taken"] }, after).plan.realises).toEqual(["quay.taken"])
    expect(see({ realises: ["quay.taken", "quay.hiding"] }, after).plan.realises).toEqual(["quay.taken"])
  })
  it("opens only the screens of the game, and one thing at a time", () => {
    const handoff = { screen: "fight", against: "corl", why: "He draws.", goal: "Get past him." }
    expect(see({ handoff }).plan.handoff).toBeNull()
    const rules: Rules = { ...twoDice, screens: [{ id: "fight", when: "Blows." }] }
    const both = see({ handoff, check: check() }, w, rules)
    expect(both.plan.handoff).toEqual(handoff)
    expect(both.plan.check).toBeNull()
    expect(both.problems.join()).toMatch(/only one of/)
  })
  it("changes nothing on a question to the Game Master", () => {
    const { plan: p } = see({ heard: "question-to-gm", answer: "It is night.", happens: ["A gull lands."], hours: 4 })
    expect(p).toMatchObject({ answer: "It is night.", happens: [], hours: 0 })
  })
})
