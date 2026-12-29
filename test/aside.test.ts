import { describe, expect, it } from "vitest"
import { replay } from "../src/table.js"
import { HERO, type Entry, type Seed } from "../src/world.js"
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
const PLAIN = /apart with .*Maud|apart with .*dockhand/i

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
  it("is what those out of earshot get when they react at once", async () => {
    const { table: t, seats } = table({
      director: [whisper(SEEN, { happens: ["Maud slides a folded chart into your hand."], speakers: [{ who: "maud", does: "answers", gives: [] }, { who: "corl", does: "reacts", gives: [] }] })],
      actor: [line({ says: "Under the pier, at dusk." })],
    })
    await t.say(WHISPER)
    const user = seats.of("actor", "corl")[0]!.user
    expect(user).toContain(SEEN)
    expect(user).not.toMatch(/under the pier|at dusk|folded chart/i)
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
      warden: [(call: { user: string }) => ({ leaks: [{ line: Number(/(\d+)\. The stranger asks the dockhand/.exec(call.user)![1]), fact: "quay.lamp" }] })],
    })
    await t.say(WHISPER)
    expect(aside(t.world.entries)[0]!.text).toMatch(PLAIN)
    expect(seats.of("actor", "corl").at(-1)!.user).not.toContain("about the boy")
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
})
