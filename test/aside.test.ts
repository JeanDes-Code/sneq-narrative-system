import { describe, expect, it } from "vitest"
import { replay } from "../src/table.js"
import { mindView } from "../src/view.js"
import { found, HERO, knows, type Entry, type Seed } from "../src/world.js"
import { check, line, plan, quay, table } from "./helpers.js"

const WHISPER = 'I whisper to her: "Meet me under the pier."'
const SEEN = "The stranger takes the dockhand to the crates and speaks low."
/** The quay with a second person who can only watch. */
const three = (): Seed => {
  const seed = quay()
  const corl = seed.places[0]!.people.find(p => p.id === "corl")!
  seed.places[0]!.people.push({ ...corl, id: "tam", name: "Tam", called: "the boy with the pail", covers: {}, knows: [] })
  return seed
}
const whisper = (apart: string | null, more: Parameters<typeof plan>[0] = {}) =>
  plan({ seen: `The stranger whispers to Maud: "Meet me under the pier."`, seenBy: ["maud"], apart, speakers: [{ who: "maud", does: "answers", gives: [] }], ...more })
const ask = plan({ seen: "The stranger asks.", speakers: [{ who: "corl", does: "answers", gives: [] }, { who: "tam", does: "answers", gives: [] }] })
const aside = (entries: Entry[]) => entries.filter(e => e.apart)
const PLAIN = /something passes between the stranger and .*(Maud|dockhand)/i

describe("a word apart", () => {
  it("leaves those who stood by with who and where, and not one word of it", async () => {
    const { table: t, seats } = table({ director: [whisper(SEEN), ask], actor: [line({ says: "Under the pier, at dusk." })] }, {}, three())
    await t.say(WHISPER)
    await t.say("Who did I speak with?")
    expect(aside(t.world.entries)).toEqual([expect.objectContaining({ kind: "seen", by: null, text: SEEN, heard: ["corl", "tam"] })])
    for (const who of ["corl", "tam"]) {
      const user = seats.of("actor", who)[0]!.user
      expect(user).toContain(SEEN)
      expect(user).not.toMatch(/under the pier|at dusk|whispers/i)
    }
    expect(seats.of("actor", "maud")[0]!.user).not.toContain(SEEN)
    expect(seats.of("warden")[0]!.user).toContain(SEEN)
  })
  it("waits for the end of the turn: those out of earshot who react at once get the plain line", async () => {
    const { table: t, seats } = table({
      director: [whisper(SEEN, { happens: ["Maud slides a folded chart into your hand."], speakers: [{ who: "maud", does: "answers", gives: [] }, { who: "corl", does: "reacts", gives: [] }] })],
      actor: [line({ says: "Under the pier, at dusk." })],
    })
    await t.say(WHISPER)
    const user = seats.of("actor", "corl")[0]!.user
    expect(user).toMatch(PLAIN)
    expect(user).not.toMatch(/under the pier|at dusk|folded chart|to the crates/i)
    expect(t.world.entries.filter(e => e.text.includes("folded chart"))[0]!.heard).toEqual([HERO, "maud"])
  })
  it.each([
    ["is missing", null],
    ["is blank", "  "],
    ["quotes speech", 'The stranger tells the dockhand "under the pier" by the crates.'],
    ["holds a tell of what they do not know", "The stranger and the dockhand speak of who went to the green lamp at dawn."],
  ])("is written by code when the director's line %s", async (_, apart) => {
    const { table: t, seats } = table({ director: [whisper(apart, { speakers: [{ who: "corl", does: "reacts", gives: [] }] })] })
    await t.say(WHISPER)
    const [entry] = aside(t.world.entries)
    expect(entry!.text).toMatch(PLAIN)
    expect(entry!.text).not.toMatch(/pier|green lamp/)
    expect(seats.of("actor", "corl")[0]!.user).toContain(entry!.text)
  })
  it("is written by code when the warden stops the line, and the actors start over", async () => {
    const { table: t, seats } = table({
      director: [whisper("The stranger asks the dockhand about the boy.", { speakers: [{ who: "corl", does: "reacts", gives: [] }] })],
      warden: [(call: { user: string }) => ({ apartGivesAway: false, leaks: [{ line: Number(/(\d+)\. The stranger asks the dockhand/.exec(call.user)![1]), fact: "quay.lamp" }] })],
    })
    await t.say(WHISPER)
    expect(aside(t.world.entries)[0]!.text).toMatch(PLAIN)
    expect(seats.of("actor", "corl").at(-1)!.user).not.toContain("about the boy")
  })
  const VISIBLE = "The stranger folds a scrap of paper and pushes it into the dockhand's glove."
  const NOTE = plan({ seen: `The stranger writes "grey heron" on a scrap of paper and pushes it into Maud's glove.`, seenBy: ["maud"], apart: VISIBLE, speakers: [{ who: "maud", does: "answers", gives: [] }] })
  it("keeps the visible act, though the words typed hold the same words: only what is quoted is compared", async () => {
    const { table: t, seats } = table({ director: [NOTE] })
    await t.say("I write grey heron on a scrap of paper, fold it and push it into her glove.")
    expect(aside(t.world.entries)[0]!.text).toBe(VISIBLE)
    const user = seats.of("warden")[0]!.user
    expect(user).toContain(`<watched-line>\n${VISIBLE}\n</watched-line>`)
    expect(user).toMatch(/<private-act>[\s\S]*I write grey heron[\s\S]*writes "grey heron"[\s\S]*<\/private-act>/)
  })
  it("asks the warden to stop a movement that was kept from their sight", async () => {
    const { table: t, seats } = table({ director: [NOTE] })
    await t.say("I hold my hand behind my back, where only she can see, and point at the door.")
    expect(seats.of("warden")[0]!.user).toContain("keeps something out of their sight")
    expect(seats.of("warden")[0]!.user).toContain("When in doubt whether they could see it, true.")
  })
  it.each([
    ["says it gives something away", { leaks: [], apartGivesAway: true }],
    ["does not say", { leaks: [] }],
  ])("is written by code when the warden %s", async (_, answer) => {
    const { table: t } = table({ director: [NOTE], warden: [answer, answer] })
    await t.say("I write grey heron on a scrap of paper, fold it and push it into her glove.")
    expect(aside(t.world.entries)[0]!.text).toMatch(PLAIN)
  })
  it("never carries what `seen` quotes", async () => {
    const { table: t } = table({ director: [plan({ ...NOTE, apart: "The stranger hands the dockhand a paper about a heron." })] })
    await t.say("I write grey heron on a scrap of paper and give it to her.")
    expect(aside(t.world.entries)[0]!.text).toMatch(PLAIN)
  })
  it("is plain in the language of a French story", async () => {
    const { table: t } = table({ director: [plan({ seenBy: ["maud"], apart: null })] }, {}, { ...quay(), language: "French" })
    await t.say("Je lui glisse un mot.")
    expect(aside(t.world.entries)[0]!.text).toMatch(/il se passe entre l'inconnu et .* quelque chose/)
  })
  it("is not written when nobody stood by, when all heard, or when nobody was in on it", async () => {
    for (const seenBy of [null, ["maud", "corl"], []]) {
      const { table: t } = table({ director: [plan({ seen: "The stranger mutters.", seenBy, apart: SEEN })] })
      await t.say("I mutter.")
      expect(aside(t.world.entries)).toEqual([])
    }
  })
  it("leaves those who were in on it knowing what the chronicler kept", async () => {
    const { table: t } = table({ director: [whisper(SEEN)], chronicler: [{ facts: [{ text: "A lid is broken.", about: [] }], claims: [], told: [], gained: [], lost: [] }] })
    await t.say(WHISPER)
    expect(["hero", "maud", "corl"].filter(m => t.world.knows[m]?.["turn1.1"])).toEqual(["hero", "maud"])
  })
  it("does not teach the words of a note to those who only saw it go by", async () => {
    const note = plan({ seen: "The stranger pushes a scrap of paper into the dockhand's glove.", shared: [{ who: "maud", what: 'The stranger slipped her a note reading "PLUM BRANDY BEHIND THE LOOSE BRICK".' }] })
    for (const [text, corl] of [["The scrap of paper that told Maud of the plum brandy was burned.", false], ["The scrap of paper was burned.", true]] as const) {
      const { table: t } = table({ director: [note], chronicler: [{ facts: [{ text, about: [] }], claims: [], told: [], gained: [], lost: [] }] })
      await t.say("I push a scrap of paper into her glove. It says: PLUM BRANDY BEHIND THE LOOSE BRICK.")
      const kept = Object.values(t.world.facts).find(f => f.text === text)!
      expect(["maud", "corl"].map(m => knows(t.world, m, kept.id))).toEqual([true, corl])
    }
  })
  it("survives undo and replay, and a save without it still opens", async () => {
    const { table: t } = table({ director: [whisper(SEEN), whisper(SEEN, { check: check({ on: "maud", wins: [] }) })] })
    await t.say(WHISPER)
    const before = t.world
    await t.say(WHISPER)
    await t.undo()
    expect(t.world).toEqual(before)
    const { seed, events } = t.save
    expect(replay(seed, events)).toEqual(before)
    const old = events.filter(e => !(e.k === "entry" && e.entry.apart))
    expect(aside(replay(seed, old).entries)).toEqual([])
  })
  it.each([
    ["English", WHISPER, "The stranger asks the dockhand to meet by the pier.", "Fine."],
    ["French", "Je lui souffle : « Retrouve-moi sous la jetée. »", "L'inconnu lui parle de la jetée près des caisses.", "D'accord."],
    ["what is answered", "I whisper to her.", "The stranger hears the dockhand mention a ledger.", "The ledger is false."],
  ])("never carries the whisper in other words: %s", async (_, say, apart, says) => {
    const { table: t } = table({ director: [plan({ seenBy: ["maud"], apart, speakers: [{ who: "maud", does: "answers", gives: [] }] })], actor: [line({ says })] })
    await t.say(say)
    expect(aside(t.world.entries)[0]!.text).toMatch(PLAIN)
  })
  it("gives the plain line to somebody who reacts after the answer that the director's line repeats", async () => {
    const { table: t, seats } = table({
      director: [plan({ seenBy: ["maud"], apart: "The stranger hears the dockhand mention a ledger.", speakers: [{ who: "maud", does: "answers", gives: [] }, { who: "corl", does: "reacts", gives: [] }] })],
      actor: [line({ says: "The ledger is false." })],
    })
    await t.say("I whisper to her.")
    expect(seats.of("actor", "corl")[0]!.user).not.toContain("ledger")
  })
  it("is told to whoever stood by as what they saw, and ties the stranger to a name they know", async () => {
    const { table: t, seats } = table({ director: [whisper(SEEN), ask] }, {}, three())
    await t.say(WHISPER)
    await t.say("Maud, who did I speak with?")
    const user = seats.of("actor", "corl")[0]!.user
    expect(user).toContain(`You saw this yourself, from out of earshot: ${SEEN}`)
    expect(user.includes('calls this person "the stranger"')).toBe(t.world.names["corl"]!.includes(HERO))
  })
  it("has its own room in a long memory, though no word of the question is in it", async () => {
    const world = found(quay())
    const entry = (turn: number, text: string, apart?: true): Entry => ({ turn, time: 0, place: "quay", kind: "seen", by: null, text, heard: ["corl"], ...(apart ? { apart } : {}) })
    world.entries.push(entry(1, SEEN, true), ...Array.from({ length: 200 }, (_, i) => entry(i + 2, `Rain falls on barrel ${i}.`)))
    expect(mindView(world, "corl", "the rain and the barrel").memories.map(e => e.text)).toContain(SEEN)
  })
})
