import { describe, expect, it } from "vitest"
import type { Solo } from "../src/agents/solo.js"
import { Table } from "../src/table.js"
import { HERO, knows } from "../src/world.js"
import { check, plan, quay, script, table } from "./helpers.js"

const bribe = quay().places[0]!.facts.find(f => f.id === "quay.bribe")!
const lamp = quay().places[0]!.facts.find(f => f.id === "quay.lamp")!
const prose = (text: string) => ({ prose: text })
const said = (who: string, says: string, more: { lying?: boolean; tells?: string[]; stance?: "warm" } = {}) => ({ who, says, ...more })
const turn = (blocks: Solo["blocks"], more: Partial<Solo> = {}) => ({ blocks, seen: "The stranger asks for news.", happens: [], ...more })
const TALK = [prose("The rope stops in Corl's hands."), said("maud", "You again."), said("corl", "Leave it, Maud.")]
const texts = (b: { blocks: { text: string }[] }) => b.blocks.map(x => x.text)
const alone = (replies: Parameters<typeof table>[0], options: Parameters<typeof table>[1] = {}) => table(replies, options, quay(), "solo")
/** The ordinary road, for a turn whose scene could not stand. */
const again = () => ({ cast: [(c: { user: string }) => ({ blocks: [prose("Told again."), ...[...c.user.matchAll(/^<speaker id="([^"]+)">$/gm)].map(m => said(m[1]!, "Hm."))] })] })

describe("a turn that one call decides and writes", () => {
  it("is not asked for without its seat", async () => {
    const { table: t, seats } = table({}, {}, quay(), true)
    await t.say("Evening.")
    expect(seats.of("solo")).toHaveLength(0)
    expect(seats.of("director")).toHaveLength(1)
  })

  it("shows its scene and keeps what it noted, with no director, cast or narrator", async () => {
    const { table: t, seats, troubles } = alone({ solo: [turn([...TALK.slice(0, 2), said("corl", "Leave it, Maud.", { stance: "warm" })], { happens: ["The rope lies loose."], hours: 1 })] })
    const beat = await t.say("What news?")
    // The prose has the names that the hero has by then.
    expect(texts(beat)).toEqual(["The rope stops in the tall watchman's hands.", "You again.", "Leave it, Maud."])
    for (const role of ["director", "cast", "actor", "narrator"] as const) expect(seats.of(role)).toHaveLength(0)
    expect(seats.of("warden")).toHaveLength(1)
    expect(seats.of("chronicler")).toHaveLength(1)
    const w = t.world
    expect(w.entries.map(e => [e.kind, e.by, e.text])).toEqual([
      ["did", HERO, "The stranger asks for news."], ["said", "maud", "You again."], ["said", "corl", "Leave it, Maud."], ["seen", null, "The rope lies loose."],
    ])
    expect(w.time).toBe(1)
    expect(w.names[HERO]).toContain("maud")
    expect(w.people["corl"]!.stance).toBe("neutral")
    expect(troubles).toEqual([])
  })

  it("can be prose alone, and is saved and opened again as it was", async () => {
    const { table: t } = alone({ solo: [turn([prose("Nobody looks up.")]), turn(TALK)] })
    expect(texts(await t.say("I sit down."))).toEqual(["Nobody looks up."])
    await t.say("What news?")
    const back = Table.open(JSON.parse(JSON.stringify(t.save)), { seats: script().alone })
    expect(back.world).toEqual(t.world)
  })

  it("keeps the words of a note from those who only saw it go by, when the record holds them", async () => {
    const note = turn([prose("Maud's fist closes on the scrap, and it goes in the stove.")], { seen: "The stranger pushes a scrap of paper into the dockhand's glove.", shared: [{ who: "maud", what: 'The stranger slipped her a note reading "PLUM BRANDY BEHIND THE LOOSE BRICK".' }] })
    for (const [text, corl] of [["The scrap of paper that told Maud of the plum brandy was burned.", false], ["The scrap of paper was burned.", true]] as const) {
      const { table: t } = alone({ solo: [note], chronicler: [{ facts: [{ text, about: [] }], claims: [], told: [], gained: [], lost: [] }] })
      await t.say("I push a scrap of paper into her glove. It says: PLUM BRANDY BEHIND THE LOOSE BRICK.")
      const kept = Object.values(t.world.facts).find(f => f.text === text)!
      expect(["maud", "corl"].map(m => knows(t.world, m, kept.id))).toEqual([true, corl])
    }
  })

  it("tells what somebody may give, and teaches it", async () => {
    const { table: t } = alone({ solo: [turn([prose("Fog."), said("maud", "Arno went to the green lamp at dawn.", { tells: ["quay.lamp"] })])] })
    await t.say("Where is Arno?")
    expect(knows(t.world, HERO, "quay.lamp")).toBe(true)
  })

  it("answers a question to the Game Master", async () => {
    const { table: t } = alone({ solo: [{ blocks: [], seen: "", happens: [], heard: "question-to-gm", answer: "It is evening." }] })
    expect((await t.say("(what time is it?)")).answer).toBe("It is evening.")
  })

  it("has each mind's part once, with whose it is", async () => {
    const { table: t, seats } = alone({ solo: [turn([prose("Low words."), said("maud", "I will keep it.")], { seenBy: ["maud"], seen: 'The stranger whispers: "I sank the ferry."' }), turn(TALK)] })
    await t.say("I whisper to Maud: I sank the ferry.")
    await t.say("Evening to you both.")
    const { user } = seats.of("solo")[1]!
    expect(user.split("I sank the ferry.")).toHaveLength(2)
    expect(user).toMatch(/\(only maud; in confidence\).*I sank the ferry\./)
    expect(user).toMatch(/quay\.lamp \(the player's character does not know; only maud\)/)
    expect(user.split(lamp.text)).toHaveLength(2)
  })

  it("leaves a confidence out when somebody who lacks it is asked, and has it when its holder is", async () => {
    const { table: t, seats } = alone({ solo: [turn([prose("Low words."), said("maud", "I will keep it.")], { seenBy: ["maud"], seen: 'The stranger whispers: "I sank the ferry."' }), turn(TALK), turn(TALK)] })
    await t.say("I whisper to Maud: I sank the ferry.")
    await t.say("Corl, guess what I told Maud.")
    await t.say("Maud, what did I tell you?")
    const [, corl, maud] = seats.of("solo").map(c => c.user)
    expect(corl).not.toContain("sank the ferry")
    expect(corl).toContain("maud: has something from the player's character in confidence")
    expect(maud).toContain("sank the ferry")
  })

  it("keeps the words of a whisper that its note left out", async () => {
    const { table: t } = alone({ solo: [turn([prose("Low words."), said("maud", "I will keep it.")], { seenBy: ["maud"], seen: "The stranger leans close to Maud." })] })
    await t.say("I whisper to Maud: I sank the ferry.")
    const kept = t.world.entries.find(e => e.by === HERO)!
    expect(kept.text).toContain("I sank the ferry.")
    expect(kept.heard).not.toContain("corl")
  })
})

describe("a scene that can not stand is written again from its plan", () => {
  const fallsBack = async (answer: unknown, more: Parameters<typeof table>[0] = {}) => {
    const { table: t, seats, troubles } = alone({ solo: [answer], ...again(), ...more })
    const beat = await t.say("What news?")
    expect(seats.of("director")).toHaveLength(0)
    expect(seats.of("cast")).toHaveLength(1)
    expect(texts(beat)[0]).toBe("Told again.")
    expect(String(troubles[0])).toContain("solo: the scene is written again")
    return { beat, t, seats, troubles }
  }

  it("when a line gives what its speaker keeps back", async () => {
    const { beat, t } = await fallsBack(turn([prose("Fog."), said("corl", bribe.text, { tells: ["quay.bribe"] })]))
    expect(JSON.stringify(beat)).not.toContain(bribe.text)
    expect(knows(t.world, HERO, "quay.bribe")).toBe(false)
  })
  it("when a line gives it and does not say so", async () => { await fallsBack(turn([prose("Fog."), said("corl", bribe.text)])) })
  it("when the prose gives it", async () => { await fallsBack(turn([prose(bribe.text), said("corl", "Hm.")])) })
  it("when a line gives what only another one has", async () => { await fallsBack(turn([prose("Fog."), said("corl", lamp.text), said("maud", "Hm.")])) })
  it("when somebody speaks who is not there", async () => { await fallsBack(turn([prose("Fog."), said("maud", "Hm."), said("nobody", "Boo.")])) })
  it("when its check is refused", async () => { await fallsBack(turn(TALK, { check: check({ on: "nowhere" }) })) })
  it("when a clue is refused", async () => { await fallsBack(turn(TALK, { clues: ["no.such"] })) })

  it("when the warden stops a line of it, and what is stopped is nowhere", async () => {
    const line = "They paid him well to look the other way."
    const { beat, t, seats } = await fallsBack(turn([prose("Fog."), said("maud", line)]), {
      warden: [(c: { user: string }) => ({ leaks: [{ line: Number(/^(\d+)\. Maud[^\n]*says: "They paid/m.exec(c.user)![1]), fact: "quay.bribe" }] })],
    })
    expect(seats.of("warden")).toHaveLength(1)
    expect(JSON.stringify([beat, t.save.events])).not.toContain(line)
  })

  it("but not when the warden names what the speaker may tell", async () => {
    const { table: t, seats } = alone({
      solo: [turn([prose("Fog."), said("maud", "He took himself off to that green light.", { tells: ["quay.lamp"] })])],
      warden: [(c: { user: string }) => ({ leaks: [{ line: Number(/^(\d+)\. Maud/m.exec(c.user)![1]), fact: "quay.lamp" }] })],
    })
    expect(texts(await t.say("Where is Arno?"))).toHaveLength(2)
    expect(seats.of("cast")).toHaveLength(0)
  })

  it("but not when the prose shows what somebody then says, as they may", async () => {
    const { table: t, seats } = alone({ solo: [turn([prose(lamp.text), said("maud", lamp.text, { tells: ["quay.lamp"] })])] })
    expect(texts(await t.say("Where is Arno?"))).toHaveLength(2)
    expect(seats.of("cast")).toHaveLength(0)
  })

  const whispered = "The stranger whispers to Corl that the red barge sails without her at midnight."
  const whisper = { seen: whispered, seenBy: ["corl"], apart: "The stranger leans close to Corl." }

  it("but not when somebody out of earshot speaks of something else, for all to hear", async () => {
    const { table: t, seats } = alone({ solo: [turn([prose("Fog."), said("corl", "Not here."), said("maud", "Tide is late.")], whisper)] })
    expect(texts(await t.say("I whisper to Corl."))).toHaveLength(3)
    expect(seats.of("cast")).toHaveLength(0)
    const heard = (text: string) => t.world.entries.find(e => e.text === text)?.heard
    expect(heard("Tide is late.")).toEqual(expect.arrayContaining(["maud", "corl"]))
    expect(heard("Not here.")).not.toContain("maud")
  })

  it("when somebody out of earshot has the words of it", async () => {
    await fallsBack(turn([prose("Fog."), said("corl", "Hm."), said("maud", "So the red barge sails without her at midnight, does it.")], whisper))
  })

  it("but not when what comes after says it again, by its words for an id", async () => {
    const { table: t, seats } = alone({
      solo: [turn([prose("Fog."), said("maud", "He took himself off to that green light."), said("corl", "To the light, then.")])],
      warden: [(c: { user: string }) => ({ leaks: ["Maud", "Corl"].map(n => ({ line: Number(new RegExp(`^(\\d+)\\. ${n}[^\\n]*says`, "m").exec(c.user)![1]), fact: lamp.text })) })],
    })
    expect(texts(await t.say("Where is Arno?"))).toHaveLength(3)
    expect(seats.of("cast")).toHaveLength(0)
  })

  it("but not for a stopped line of what happens, which is only not kept", async () => {
    const line = "A purse changes hands."
    const { table: t, seats } = alone({
      solo: [turn(TALK, { happens: [line] })],
      warden: [(c: { user: string }) => ({ leaks: [{ line: Number(/^(\d+)\. A purse/m.exec(c.user)![1]), fact: "quay.bribe" }] })],
    })
    await t.say("What news?")
    expect(seats.of("cast")).toHaveLength(0)
    expect(JSON.stringify(t.save.events)).not.toContain(line)
  })

  it("when somebody shows a confidence that was not theirs", async () => {
    const { table: t, seats } = alone({
      solo: [turn([prose("Low words."), said("maud", "Yes.")], { seenBy: ["maud"], seen: 'The stranger whispers: "I sank the ferry."' }), turn([prose("Fog."), said("corl", "Boats go down, with some folk about.")])],
      ...again(),
      warden: [{ leaks: [], apartGivesAway: false }, (c: { user: string }) => ({ leaks: [{ line: Number(/^(\d+)\. Corl/m.exec(c.user)![1]), fact: "private.1" }] })],
    })
    await t.say("I whisper to Maud: I sank the ferry.")
    await t.say("Evening.")
    expect(seats.of("warden")[1]!.user).toMatch(/private\.1 \(only [^)]*Maud[^)]*\): .*I sank the ferry/)
    expect(seats.of("cast")).toHaveLength(1)
  })

  it("on a journey, which is no trouble", async () => {
    const { table: t, seats } = alone({ solo: [turn([], { travel: { to: null, somewhereNew: null, then: null } })] })
    await t.say("I wait.")
    // A journey to nowhere is refused, so nobody goes and nobody wrote: the narrator tells it.
    expect(seats.of("narrator")).toHaveLength(1)
    expect(t.world.here).toBe("quay")
  })

  it("and with no answer at all, the director is asked", async () => {
    const { table: t, seats, troubles } = alone({ solo: ["nothing", "nothing"], director: [plan({ speakers: [{ who: "maud", does: "answers", gives: [] }] })], ...again() })
    expect(texts(await t.say("What news?"))).toEqual(["Told again.", "Hm."])
    expect(seats.of("director")).toHaveLength(1)
    expect(String(troubles[0])).toContain("solo")
  })
})

describe("a check in the one call", () => {
  it("stops the scene, and is rolled as ever", async () => {
    const { table: t, seats } = alone({ solo: [turn([prose("Corl squares up."), said("corl", "Try me.")], { check: check() })] })
    const beat = await t.say("I lean on Corl.")
    expect(beat.pending?.kind).toBe("check")
    expect(texts(beat)).toEqual(["Corl squares up.", "Try me."])
    await t.roll()
    expect(seats.of("solo")).toHaveLength(1)
  })
})
