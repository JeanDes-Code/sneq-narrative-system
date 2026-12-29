import { describe, expect, it } from "vitest"
import { Table } from "../src/table.js"
import { mindView, recall } from "../src/view.js"
import { applyTo, found, HERO, knows, type Entry, type Pending } from "../src/world.js"
import { check, line, plan, quay, script, table } from "./helpers.js"

const cue = (who: string) => ({ who, does: "answers" as const, gives: [] })
const bribe = quay().places[0]!.facts.find(f => f.id === "quay.bribe")!

describe("what code can see by itself", () => {
  it.each([
    ["seen", { seen: bribe.text }],
    ["a line that says the player's words back", { travel: null, seen: `The stranger says that ${bribe.text}` }],
  ])("is in no prompt while the warden still reads: %s", async (_, more) => {
    const { table: t, seats } = table({ director: [plan({ ...more, speakers: [cue("maud")] })] }, { linesLast: true })
    await t.say("I watch them.")
    for (const role of ["actor", "narrator"] as const) {
      expect(seats.of(role)).toHaveLength(1)
      expect(seats.of(role)[0]!.user).not.toContain(bribe.text)
    }
    expect(JSON.stringify(t.world.entries)).not.toContain(bribe.text)
  })
})

describe("what somebody does", () => {
  const SEAL = "A counterfeit seal is hidden on the underside of the lamp."
  const sealed = () => {
    const seed = quay()
    seed.places[0]!.facts.push({ id: "quay.seal", text: SEAL, tells: ["counterfeit seal"], about: [] })
    seed.places[0]!.people.find(p => p.id === "maud")!.knows.push("quay.seal")
    return seed
  }
  const says = (more = {}) => line({ says: null, does: "shows a counterfeit seal under the lamp", ...more })

  it.each([true, false])("is left out when it gives away what the hero is not getting, linesLast %s", async linesLast => {
    const { table: t, seats, troubles } = table({ director: [plan({ speakers: [cue("maud")] })], actor: [says()] }, { linesLast }, sealed())
    const beat = await t.say("I wait.")
    expect(JSON.stringify(beat)).not.toContain("counterfeit")
    expect(seats.calls.filter(c => c.role === "narrator").at(-1)!.user).not.toContain("counterfeit")
    expect(seats.of("chronicler")).toHaveLength(1)
    expect(knows(t.world, HERO, "quay.seal")).toBe(false)
    expect(troubles).toEqual([])
  })
  it.each([
    ["the director has them give it", [{ who: "maud", does: "gives" as const, gives: ["quay.seal"] }], says({ tells: ["quay.seal"] })],
    ["they list it", [cue("maud")], says({ tells: ["quay.seal"] })],
  ])("hands a fact over like a line when %s", async (_, speakers, actor) => {
    const { table: t, seats } = table({ director: [plan({ speakers })], actor: [actor] }, { linesLast: true }, sealed())
    const beat = await t.say("Well?")
    expect(JSON.stringify(beat.blocks)).toContain("counterfeit seal")
    expect(beat.clues).toEqual([])
    expect(["hero", "maud", "corl"].filter(m => knows(t.world, m, "quay.seal"))).toEqual(["hero", "maud", "corl"])
    expect(seats.of("chronicler")).toHaveLength(1)
  })
})

describe("somebody out of earshot who speaks up", () => {
  it("gets the public signs and nothing of an act that nobody saw", async () => {
    const found = "The stranger finds a copper whistle inside the lining."
    const { table: t, seats } = table({ director: [plan({ seen: "The stranger searches a coat.", seenBy: [], happens: [found], speakers: [cue("corl")] })] })
    await t.say("I turn away and search the lining.")
    expect(seats.of("actor", "corl")[0]!.user).not.toContain("copper whistle")
    expect(seats.of("actor", "corl")[0]!.user).not.toContain("searches a coat")
  })
  it("gets the account that code writes, though no answer so far betrays the director's", async () => {
    const apart = "The stranger and the dockhand confer about an amethyst."
    const { table: t, seats } = table({
      director: [plan({ seenBy: ["maud"], apart, speakers: [cue("corl"), cue("maud")] })],
      actor: [line(), line({ says: "An amethyst is what you need." })],
    })
    await t.say('I whisper, "What do I need?"')
    expect(seats.of("actor", "corl")[0]!.user).not.toContain("amethyst")
    expect(seats.of("actor", "corl")[0]!.user).toContain("something passes between")
    expect(t.world.entries.find(e => e.apart)!.text).toContain("something passes between")
  })
})

describe("a memory of a word apart", () => {
  it("uses the names that its reader has", async () => {
    const { table: t, seats } = table({ director: [plan({ seenBy: ["maud"], apart: "Sabine draws the dockhand aside." }), plan({ speakers: [cue("corl")] })] })
    await t.say("I whisper, \"Beware.\"")
    await t.say("Well?")
    const user = seats.of("actor", "corl")[0]!.user
    expect(user).toContain("out of earshot: The stranger draws the dockhand aside.")
    expect(user).not.toContain("Sabine")
    expect(t.world.names["corl"]).not.toContain(HERO)
  })
})

describe("leaving", () => {
  const CELLAR = "The inn cellar floods on the next high tide."
  it.each([["a whisper to one of them", ["maud"]], ["an act that nobody saw", []]])("keeps a new fact from those at the other end after %s", async (_, seenBy) => {
    const { table: t } = table({
      director: [plan({ moves: [{ who: "corl", to: null, follows: true }] }), plan({ seen: "The stranger mutters and goes.", seenBy, travel: { to: "inn", somewhereNew: null, then: null } })],
      chronicler: [{ facts: [], claims: [], told: [], gained: [], lost: [] }, { facts: [{ text: CELLAR, about: ["inn"] }], claims: [], told: [], gained: [], lost: [] }],
    })
    await t.say("Come along.")
    await t.say("I go to the inn.")
    expect(["hero", "corl", "ysolde"].filter(m => knows(t.world, m, "turn2.1"))).toEqual(["hero"])
  })
  it("gives it to whoever heard the whisper and came along", async () => {
    const { table: t } = table({
      director: [plan({ moves: [{ who: "corl", to: null, follows: true }] }), plan({ seen: "The stranger mutters to him and goes.", seenBy: ["corl"], travel: { to: "inn", somewhereNew: null, then: null } })],
      chronicler: [{ facts: [], claims: [], told: [], gained: [], lost: [] }, { facts: [{ text: CELLAR, about: ["inn"] }], claims: [], told: [], gained: [], lost: [] }],
    })
    await t.say("Come along.")
    await t.say("I go to the inn.")
    expect(["hero", "corl", "maud", "ysolde"].filter(m => knows(t.world, m, "turn2.1"))).toEqual(["hero", "corl"])
  })
})

describe("a check left behind", () => {
  const go = (more = {}) => plan({ seen: "The stranger leaves.", travel: { to: "inn", somewhereNew: null, then: null }, ...more })
  it("is gone after a journey", async () => {
    const { table: t } = table({ director: [plan({ check: check() }), go()] })
    await t.say("I lean on him.")
    const beat = await t.say("I go to the inn.")
    expect(beat.pending).toBeNull()
    expect(t.world.pending).toBeNull()
    await expect(t.roll()).rejects.toThrow("no check is open")
  })
  it("stays when the person it is on comes along", async () => {
    const { table: t } = table({ director: [plan({ moves: [{ who: "corl", to: null, follows: true }] }), plan({ check: check() }), go()] })
    await t.say("Come along.")
    await t.say("I lean on him.")
    expect((await t.say("I go to the inn.")).pending).not.toBeNull()
  })
  it("is gone when it was on a thing left behind, and stays on a thing at the new place", async () => {
    for (const [on, kept] of [["quay.crates", false], ["inn.bar", true]] as const) {
      const world = found(quay())
      world.pending = { kind: "check", ...check({ on, wins: [] }), stakes: { won: "Yes.", lost: "No.", cost: "", boon: "" }, seenBy: null } as Pending
      const t = Table.over(world, { seats: script({ director: [go()] }).provider })
      expect((await t.say("I go to the inn.")).pending === null).toBe(!kept)
    }
  })
})

describe("a private roll", () => {
  it("keeps its result from the others, and not the signs that come due", async () => {
    const tried = check({ on: "quay.crates", wins: [], won: "The stranger sees a split in the lid.", lost: "No.", cost: "", boon: "" })
    const { table: t } = table({ director: [plan({ seen: "The stranger whispers to Maud.", seenBy: ["maud"], check: tried, hours: 2 })], faction: [{ move: "advance", rumour: null, place: null }] })
    await t.say("Maud alone can see me check the lid.")
    const sign = t.world.due[0]!.text
    await t.roll()
    expect(t.world.entries.find(e => e.text === sign)!.heard).toEqual([HERO, "maud", "corl"])
    expect(t.world.entries.find(e => e.text === tried.won)!.heard).toEqual([HERO, "maud"])
    expect(t.world.due).toEqual([])
  })
})

describe("what there is room for", () => {
  const entry = (turn: number, text: string, more: Partial<Entry> = {}): Entry => ({ turn, time: 0, place: "quay", kind: "seen", by: null, text, heard: ["corl"], ...more })

  it("takes a faction's newest reports, whichever member they came from", () => {
    const w = found(quay())
    w.factions["tidemen"]!.members.push("maud")
    for (let i = 1; i <= 30; ++i) {
      w.time = i
      applyTo(w, { k: "fact", fact: { id: `turn${i}.1`, text: `Report ${i}. `.repeat(20), tells: [], about: [] }, knownBy: [i > 25 ? "corl" : "maud"], how: "saw" })
    }
    w.time = 100
    const ids = mindView(w, "tidemen").facts.map(f => f.id)
    expect(ids).toContain("turn30.1")
    expect(ids).not.toContain("turn1.1")
  })
  it("begins the recent lines at a turn's first entry", () => {
    const history = [entry(1, "The stranger asks about the ochre door."), entry(1, "Azimuth opens it."), ...Array.from({ length: 11 }, (_, i) => entry(i + 2, "A gull lands."))]
    expect(recall(history, "").map(e => e.text)).toEqual(history.map(e => e.text))
  })
  it("skips a word apart too long for its room, and takes the older ones that fit", () => {
    const w = found(quay())
    const safe = "The stranger speaks low with Maud by the cart."
    w.entries.push(entry(1, safe, { apart: true }), entry(2, "Some text. ".repeat(250), { apart: true }), ...Array.from({ length: 15 }, (_, i) => entry(i + 3, "A gull lands.")))
    w.turn = 18
    expect(mindView(w, "corl").memories.map(e => e.text)).toContain(safe)
  })
})
