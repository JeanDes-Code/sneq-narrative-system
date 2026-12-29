import { describe, expect, it } from "vitest"
import { apply, clueLives, found, HERO, knows, seedProblems, truth, type Event } from "../src/world.js"
import { heardBy, factsOf, recall, seal, SealError, called } from "../src/view.js"
import { quay } from "./helpers.js"

const learn = (fact: string, mind = HERO): Event => ({ k: "learn", mind, fact, how: "told", from: null })

describe("open questions", () => {
  it("settles when the hero learns an option, and closes the others", () => {
    const w = apply(found(quay()), [learn("quay.taken")])
    expect(truth(w, "quay.taken")).toBe("true")
    expect(truth(w, "quay.hiding")).toBe("false")
    expect(() => apply(w, [learn("quay.hiding")])).not.toThrow() // an attempt later changes nothing
    expect(w.questions["quay.where"]!.settled).toBe("quay.taken")
  })
  it("rules out what a found clue does not agree with", () => {
    const w = apply(found(quay()), [{ k: "clue", clue: "quay.c-scrape" }])
    expect(truth(w, "quay.enlisted")).toBe("false")
    expect(truth(w, "quay.hiding")).toBe("open")
    expect(clueLives(w, w.clues["quay.c-list"]!)).toBe(false)
    expect(() => apply(w, [learn("quay.enlisted")])).toThrow(/ruled out/)
  })
  it("tells the insiders of the option that came true, and only them", () => {
    const seed = quay()
    seed.places[0]!.questions[0]!.options[0]!.insiders = ["corl"]
    const w = found(seed)
    expect(knows(w, "corl", "quay.taken")).toBe(false)
    const after = apply(w, [learn("quay.taken")])
    expect(knows(after, "corl", "quay.taken")).toBe(true)
    expect(knows(after, "maud", "quay.taken")).toBe(false)
  })
  it("does not touch the world it is given", () => {
    const w = found(quay())
    const before = structuredClone(w)
    apply(w, [learn("quay.taken"), { k: "time", hours: 3 }])
    expect(w).toEqual(before)
  })
})

describe("what a mind has", () => {
  const said = (time: number, heard: string[], text: string): Event => ({ k: "entry", entry: { turn: 1, time, place: "quay", kind: "said", by: "maud", text, heard } })
  it("keeps what was said to one person from another in the same place", () => {
    const w = apply(found(quay()), [said(0, [HERO, "maud"], "He went to the green lamp.")])
    expect(heardBy(w, "maud")).toHaveLength(1)
    expect(heardBy(w, "corl")).toHaveLength(0)
  })
  it("brings a report to a faction after its delay, never sooner", () => {
    const w = apply(found(quay()), [said(0, [HERO, "maud", "corl"], "Where is Arno?"), learn("quay.lamp", "corl")])
    expect(heardBy(w, "tidemen")).toHaveLength(0)
    const later = apply(w, [{ k: "time", hours: 1 }])
    expect(heardBy(later, "tidemen")).toHaveLength(1)
    expect(factsOf(later, "tidemen").map(f => f.id)).toContain("quay.lamp")
    // What Corl has always known is his own business.
    expect(factsOf(later, "tidemen").map(f => f.id)).not.toContain("quay.bribe")
  })
  it("calls somebody by their looks until their name is heard", () => {
    const w = found(quay())
    expect(called(w, HERO, "corl")).toBe("the tall watchman")
    expect(called(w, "maud", "corl")).toBe("Corl")
    expect(called(w, "corl", HERO)).toBe("the stranger")
    expect(called(apply(w, [{ k: "name", mind: HERO, of: "corl" }]), HERO, "corl")).toBe("Corl")
  })
  it("recalls an old line that the moment brings back", () => {
    const entries = Array.from({ length: 100 }, (_, i) => ({ turn: i, time: i, place: "quay", kind: "said" as const, by: "maud", text: i === 3 ? "You owe me a barrel of herring." : `Line ${i}.`, heard: [HERO] }))
    const got = recall(entries, "What about the herring?")
    expect(got[0]!.turn).toBe(3)
    expect(got).toHaveLength(13)
  })
  it("refuses a prompt that holds a fact its reader does not have", () => {
    const w = found(quay())
    const { text } = w.facts["quay.bribe"]!
    expect(() => seal(w, HERO, `x ${text} y`)).toThrow(SealError)
    expect(() => seal(w, "maud", text)).toThrow(SealError)
    expect(() => seal(w, "corl", text)).toThrow(SealError) // he keeps it back
    expect(() => seal(w, "corl", text, ["quay.bribe"])).not.toThrow()
  })
})

describe("a world before play", () => {
  it("finds what would break play", () => {
    const seed = quay()
    const p = seed.places[0]!
    p.people[1]!.look = "A watchman who was paid ten silver."
    p.people[0]!.knows.push("quay.taken")
    p.clues[0]!.at = "nowhere"
    p.facts.push({ id: "quay.lost", text: "Nobody can learn this one.", tells: ["nobody can"], about: [] })
    p.clues.push({ ...p.clues[1]! })
    const all = seedProblems(seed).join("\n")
    for (const part of ["shows in a look", "it is open", "sits on nothing", "could never learn it", "used twice"]) expect(all).toContain(part)
  })
  it("takes the world it ships", () => { expect(seedProblems(quay())).toEqual([]) })
})

describe("a save from another build", () => {
  it("replays with events of a kind this one does not write", () => {
    const before = found(quay())
    expect(apply(before, [{ k: "keys", words: ["gloves"] } as unknown as Event])).toEqual(before)
  })
})
