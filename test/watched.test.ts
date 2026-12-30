import { describe, expect, it } from "vitest"
import { plan, quay, table } from "./helpers.js"
import type { Seed } from "../src/world.js"

const PLAIN = /something passes between|il se passe entre/
const STOP = { leaks: [], apartGivesAway: true }
const PASS = { leaks: [], apartGivesAway: false }
const TOLD = "The stranger tells the dockhand of the boat and nods at the north door."
const SEEN = "The stranger leans to the dockhand's ear by the crates."
const whisper = (more: Parameters<typeof plan>[0] = {}) => plan({
  seen: 'The stranger whispers to Maud: "the boat leaves at dusk."', seenBy: ["maud"], apart: TOLD, speakers: [{ who: "maud", does: "answers", gives: [] }], ...more,
})
const apart = (t: { world: { entries: { apart?: boolean; text: string }[] } }) => t.world.entries.filter(e => e.apart).map(e => e.text)
const SAY = 'I whisper to her: "the boat leaves at dusk."'

describe("a line for those who watched, refused", () => {
  it("is written again after the scene, from what eyes could tell, and read like the first", async () => {
    let atBeat: string[] = []
    const { table: t, seats } = table({ director: [whisper()], warden: [STOP, { line: SEEN }, PASS] }, { onBeat: () => { atBeat = apart(t) } })
    await t.say(SAY)
    expect(atBeat).toEqual([])
    expect(apart(t)).toEqual([SEEN])
    const [, writer, reader] = seats.of("warden")
    expect(writer!.user).toContain(TOLD)
    expect(writer!.user).toContain(SAY)
    expect(reader!.user).toContain(`<watched-line>\n${SEEN}\n</watched-line>`)
  })
  it.each([
    ["the writer gives none", [STOP, { line: null }]],
    ["the warden stops it too", [STOP, { line: SEEN }, STOP]],
    ["it quotes speech", [STOP, { line: 'The stranger says "now" by the crates.' }]],
    ["it holds a word of the whisper", [STOP, { line: "The stranger mimes a boat for the dockhand." }]],
    ["it says that something was only put on", [STOP, { line: "The stranger pretends to tie a lace." }]],
    ["the writer fails", [STOP, () => { throw new Error("no") }]],
  ])("stays the plain line when %s", async (_, warden) => {
    const { table: t } = table({ director: [whisper()], warden }, { onTrouble: () => undefined })
    await t.say(SAY)
    expect(apart(t)).toHaveLength(1)
    expect(apart(t)[0]).toMatch(PLAIN)
  })
  it("is asked for once more, with the line that was refused", async () => {
    const { table: t, seats } = table({ director: [whisper()], warden: [STOP, { line: "The stranger mimes a boat." }, { line: SEEN }, PASS] })
    await t.say(SAY)
    expect(seats.of("warden")[2]!.user).toContain("mimes a boat")
    expect(apart(t)).toEqual([SEEN])
  })
  it("is written when the plan had none", async () => {
    const { table: t } = table({ director: [whisper({ apart: null })], warden: [PASS, { line: SEEN }, PASS] })
    await t.say(SAY)
    expect(apart(t)).toEqual([SEEN])
  })
  it("is not asked for when the first line stands", async () => {
    const { table: t, seats } = table({ director: [whisper({ apart: SEEN })] })
    await t.say(SAY)
    expect(seats.of("warden")).toHaveLength(1)
  })
})

describe("words of the act", () => {
  it("do not stop a line: what `seen` tells outside its quotes is what was done", async () => {
    const seen = 'The stranger shows Maud the satchel and whispers: "that satchel is not mine."'
    const line = "The stranger shows the dockhand a satchel and leans close."
    const { table: t } = table({ director: [whisper({ seen, apart: line })] })
    await t.say('I show her the satchel: "that satchel is not mine."')
    expect(apart(t)).toEqual([line])
  })
  it("nor do the plain words of any act", async () => {
    const seed: Seed = { ...quay(), language: "French" }
    const line = "L'inconnu parle tout bas à la docker."
    const { table: t } = table({ director: [whisper({ seen: "L'inconnu souffle à Maud : « tout est prêt. »", apart: line })] }, {}, seed)
    await t.say("Je lui souffle : « tout est prêt. »")
    expect(apart(t)).toEqual([line])
  })
})

describe("false refusals", () => {
  it("\"out of sight\" is how things are seen, also when the whisper has the word", async () => {
    const line = "The stranger stands close to the dockhand, out of sight."
    const seen = 'The stranger whispers to Maud: "I lost sight of the boat."'
    const { table: t } = table({ director: [whisper({ seen, apart: line })] })
    await t.say('I whisper to her: "I lost sight of the boat."')
    expect(apart(t)).toEqual([line])
  })
  it("the warden is told that a thing passed openly is seen for what it is", async () => {
    const { table: t, seats } = table({ director: [whisper({ apart: SEEN })] })
    await t.say(SAY)
    expect(seats.of("warden")[0]!.user).toContain("is seen for what it looks like")
  })
})
