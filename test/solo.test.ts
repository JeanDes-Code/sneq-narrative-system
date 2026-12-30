import { describe, expect, it } from "vitest"
import type { Solo } from "../src/agents/solo.js"
import { Table } from "../src/table.js"
import { HERO, knows } from "../src/world.js"
import { givenIn } from "../src/view.js"
import { check, line, plan, quay, script, table } from "./helpers.js"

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

  it("ends its rules on the brief thought, or on none when the host asks for that", async () => {
    const systemOf = async (options: Parameters<typeof table>[1]) => {
      const { table: t, seats } = alone({ solo: [turn(TALK)] }, options)
      await t.say("What news?")
      return seats.of("solo")[0]!.system
    }
    const thinks = "\n\nTHINK BRIEFLY, and about the people only: for each one who speaks, what they want out of this moment, what they will not say, and how that one talks. Then write the answer once: do not draft it in your head or check it over."
    const atOnce = "\n\nANSWER AT ONCE. The player waits. Write the answer straight away, with no thinking before it: not a plan, not a draft, not a check of these rules."
    const usual = await systemOf({})
    expect(usual.endsWith(thinks)).toBe(true)
    expect(await systemOf({ soloAtOnce: false })).toBe(usual)
    expect(await systemOf({ soloAtOnce: true })).toBe(usual.slice(0, -thinks.length) + atOnce)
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

  it("asks for four lines at most, keeps a fifth, and asks nobody about a sixth", async () => {
    const { table: t, seats } = alone({ solo: [turn([...TALK, said("maud", "Three."), said("corl", "Four."), said("maud", "Five."), said("corl", "Six."), prose("The rope runs on.")])] })
    expect(texts(await t.say("What news?")).slice(1)).toEqual(["You again.", "Leave it, Maud.", "Three.", "Four.", "Five.", "The rope runs on."])
    expect(seats.of("warden").every(c => !c.user.includes("Six."))).toBe(true)
    expect(seats.of("solo")[0]!.system).toContain("2 to 4 short lines")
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
    await t.say("Corl, guess what the captain told me.")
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

describe("what the player tells somebody who is there", () => {
  const SECRET = "While Corl counts I murmur to Maud: the medal is under the third step. don't tell a soul"
  const heard = (t: { world: { entries: { heard: string[]; text: string }[] } }, who: string) => t.world.entries.filter(e => e.heard.includes(who)).map(e => e.text).join("\n")
  const stopsSeen = (c: { user: string }) => ({ leaks: [...c.user.matchAll(/^(\d+)\. The stranger murmurs/gm)].map(m => ({ line: Number(m[1]), fact: "quay.bribe" })), apartGivesAway: false })
  it("reaches them when the warden stops the account of it", async () => {
    const { table: t } = alone({ solo: [turn([prose("Low words."), said("maud", "Not a soul.")], { seenBy: ["maud"], seen: 'The stranger murmurs to Maud: "the medal is under the third step."' })], warden: [stopsSeen] })
    await t.say(SECRET)
    expect(heard(t, "maud")).toContain("the medal is under the third step")
    expect(heard(t, "maud")).not.toContain("cannot be made out")
    expect(heard(t, "maud")).not.toContain("Corl counts")
    expect(heard(t, "corl")).not.toContain("medal")
  })
  it("reaches them when the record says that nobody heard it", async () => {
    const { table: t } = alone({ solo: [turn([prose("Low words."), said("maud", "What?")], { seenBy: [], seen: "The stranger mutters." })] })
    await t.say(SECRET)
    expect(heard(t, "maud")).toContain("the medal is under the third step")
    expect(heard(t, "corl")).not.toContain("medal")
  })
  it("but a thought about them, or words to oneself behind their back, does not", async () => {
    for (const text of ["I think of Maud. I will rob the inn.", "Behind Maud's back I mutter: I will rob the inn."]) {
      const { table: t } = alone({ solo: [turn([prose("Fog.")], { seenBy: [], seen: "The stranger is still." })] })
      await t.say(text)
      expect(heard(t, "maud")).not.toContain("rob the inn")
    }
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
  it("when a line gives it and does not say so, and again when asked for that line alone", async () => {
    await fallsBack(turn([prose("Fog."), said("corl", bribe.text)]), { actor: [1, 2].map(() => ({ says: bribe.text, does: null, lying: false, tells: [], stance: null })) })
  })
  it("when the prose gives it, is all there is, and nothing comes for it", async () => { await fallsBack(turn([prose(bribe.text), said("corl", "Hm.")]), { narrator: [() => { throw new Error("offline") }] }) })
  it("when somebody speaks who is not there", async () => { await fallsBack(turn([prose("Fog."), said("maud", "Hm."), said("nobody", "Boo.")])) })
  it("when its check is refused", async () => { await fallsBack(turn(TALK, { check: check({ on: "nowhere" }) })) })
  it("when a clue is refused", async () => { await fallsBack(turn(TALK, { clues: ["no.such"] })) })

  it("when the warden stops its only line and the one asked again says the same, and what is stopped is nowhere", async () => {
    const line = "They paid him well to look the other way."
    const { beat, t, seats } = await fallsBack(turn([prose("Fog."), said("maud", line)]), {
      actor: [1, 2].map(() => ({ says: bribe.text, does: null, lying: false, tells: [], stance: null })),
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

  it("but not when the warden says that a line only hints at a fact", async () => {
    const hint = (c: { user: string }) => ({ leaks: [{ line: Number(/^(\d+)\. The rope/m.exec(c.user)![1]), fact: "quay.bribe", learns: "hint" }] })
    const { table: t, seats, troubles } = alone({ solo: [turn(TALK)], warden: [hint] })
    expect(texts(await t.say("What news?"))).toHaveLength(3)
    expect(seats.of("cast")).toHaveLength(0)
    expect(troubles).toEqual([])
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

  it("but not for the line of somebody out of earshot who has the words of it, which is left out", async () => {
    const { table: t, seats } = alone({ solo: [turn([prose("Fog."), said("corl", "Hm."), said("maud", "So the red barge sails without her at midnight, does it.")], whisper)] })
    expect(texts(await t.say("I whisper to Corl."))).toEqual(["Fog.", "Hm."])
    expect(seats.of("cast")).toHaveLength(0)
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

describe("a line of the scene that can not stand", () => {
  const SECRET = turn([prose("Low words."), said("maud", "I will keep it.")], { seenBy: ["maud"], seen: 'The stranger whispers: "I sank the ferry off Penmarch."', apart: "The stranger leans close to Maud." })
  const keepers = (seats: ReturnType<typeof alone>["seats"]) => seats.of("warden").filter(c => c.user.includes("<line>"))
  /** The keeper finds something in the line that holds these words. */
  const finds = (words: string, gives = "piece") => (c: { user: string }) => (new RegExp(`<line>[^<]*${words}`).test(c.user) ? { leaks: [{ fact: /^- (c\d+)/m.exec(c.user)![1], gives }] } : { leaks: [], apartGivesAway: false })
  const second = async (text: string, blocks: Solo["blocks"], more: Parameters<typeof table>[0] = {}, find: (c: { user: string }) => unknown = finds("Boats go down")) => {
    const set = alone({ solo: [SECRET, turn(blocks)], ...again(), warden: Array.from({ length: 12 }, () => find), ...more })
    await set.table.say("I whisper to Maud: I sank the ferry off Penmarch.")
    const beat = await set.table.say(text)
    return { ...set, beat }
  }

  it("is left out when somebody else has what it gives, and the rest is shown", async () => {
    const { table: t, seats, troubles } = alone({ solo: [turn([prose("Fog."), said("corl", lamp.text), said("maud", "Hm.")])] })
    expect(texts(await t.say("What news?"))).toEqual(["Fog.", "Hm."])
    expect(seats.of("cast")).toHaveLength(0)
    expect(seats.of("actor")).toHaveLength(0)
    expect(JSON.stringify(t.save.events)).not.toContain(lamp.text)
    expect(String(troubles[0])).toContain("solo: a line was left out")
  })

  it("is left out when somebody shows a confidence that was not theirs", async () => {
    const { seats, beat } = await second("Evening.", [prose("Fog."), said("corl", "Boats go down, with some folk about."), said("maud", "Tide is late.")])
    expect(texts(beat)).toEqual(["Fog.", "Tide is late."])
    expect(seats.of("cast")).toHaveLength(0)
    const asked = keepers(seats).find(c => c.user.includes("Boats go down"))!.user
    expect(asked).toMatch(/<not-told>\n- c1: "I sank the ferry off Penmarch\."\n<\/not-told>/)
  })

  it("is left out when its holder hints at it before somebody who lacks it, and each is asked about by itself", async () => {
    const { seats, beat } = await second("Evening.", [prose("Fog."), said("maud", "Boats go down, some nights."), said("corl", "Tide is late.")])
    expect(texts(beat)).toEqual(["Fog.", "Tide is late."])
    expect(keepers(seats)).toHaveLength(2)
    expect(keepers(seats).find(c => c.user.includes("Boats go down"))!.user).toMatch(/<keeps>\n- c1 \(not told: Corl[^)]*\): "I sank the ferry/)
  })

  it("can only be answered for with the ids it was given", async () => {
    const { seats } = await second("Evening.", [prose("Fog."), said("corl", "Tide is late.")])
    expect(JSON.stringify(keepers(seats).at(-1)!.schema)).toContain('"enum":["c1"]')
  })

  it("stands when the words fit much else as well", async () => {
    const shown = async (words: string) => texts((await second("Evening.", [prose("Fog."), said("maud", words), said("corl", "Tide is late.")], {}, finds("Boats go", "faint"))).beat)
    expect(await shown("Boats go down.")).toHaveLength(3)
    expect(await shown("Boats go... well, where boats go.")).toHaveLength(3)
  })

  it("is held against the words of a note that all saw go by", async () => {
    const note = turn([prose("Her fist closes on it."), said("maud", "Hm.")], { seen: "The stranger pushes a scrap of paper into the dockhand's glove.", shared: [{ who: "maud", what: "The stranger slipped her a note about plum brandy behind the brick." }] })
    const { seats } = await second("Evening.", [prose("Fog."), said("corl", "Something warm in the wall.")], { solo: [note, turn([prose("Fog."), said("corl", "Something warm in the wall.")])] })
    expect(keepers(seats).at(-1)!.user).toMatch(/<not-told>\n- c1: The stranger slipped her a note about plum brandy/)
  })

  it("is held against a note that its writer had as a fact, though not the memory of it", async () => {
    const note = turn([prose("Her fist closes on it.")], { seen: "The stranger pushes a scrap of paper into the dockhand's glove.", shared: [{ who: "maud", what: "The stranger slipped her a note about plum brandy behind the brick." }] })
    const { table: t } = alone({ solo: [note], chronicler: [{ facts: [{ text: "The note on plum brandy was burned.", about: [] }, { text: "The rope lies loose.", about: [] }], claims: [], told: [], gained: [], lost: [] }] })
    await t.say("I push a scrap of paper into her glove.")
    const w = t.world
    const had = (words: string) => [...givenIn(w, [], Object.values(w.facts).filter(f => f.text.includes(words)))]
    expect([had("plum brandy"), had("rope lies")]).toEqual([[1], []])
  })

  it("is read with what its speaker has from elsewhere of the same words", async () => {
    const { table: t, seats } = alone({ solo: [turn([prose("Fog."), said("corl", "The ferry runs late.")], { seen: 'The stranger says: "I came on the ferry."' }), SECRET, turn([prose("Fog."), said("corl", "The ferry sank again.")])] })
    for (const text of ["I came on the ferry.", "I whisper to Maud: I sank the ferry off Penmarch.", "Evening."]) await t.say(text)
    expect(keepers(seats).at(-1)!.user).toMatch(/<knows>\n(- .*\n)*- .*I came on the ferry/)
  })

  it("needs no model when it has a name out of the confidence", async () => {
    const { seats, beat } = await second("Evening.", [prose("Fog."), said("corl", "Cold as Penmarch tonight."), said("maud", "Tide is late.")])
    expect(texts(beat)).toEqual(["Fog.", "Tide is late."])
    expect(keepers(seats).some(c => /<line>[^<]*Penmarch/.test(c.user))).toBe(false)
  })

  it("needs no model when its holder says a word of it, or the start of one, and takes it back", async () => {
    const play = async (line: string, player = "Evening.") => {
      const set = alone({ solo: [turn([prose("Low words."), said("maud", "I will keep it.")], { seenBy: ["maud"], seen: 'The stranger whispers: "I ran away from a circus, I swept after the elephants."' }), turn([prose("Fog."), said("corl", "Tide is late."), said("maud", line)])] })
      await set.table.say("I whisper to Maud: I ran away from a circus, I swept after the elephants.")
      return { shown: texts(await set.table.say(player)).includes(line), read: keepers(set.seats).some(c => c.user.includes(line)) }
    }
    for (const line of ["Circus. — Circular. A circular sort of kick.", "Is that a circus kick? I mean a stoker's kick.", "Not near an ele... an elderly man."]) expect(await play(line)).toEqual({ shown: false, read: false })
    // Those who hear it have the word from the player.
    expect((await play("Circus... never seen one.", "Corl, is there a circus in town?")).shown).toBe(true)
    // It is no word of it, or nothing is taken back: then the keeper reads.
    for (const line of ["Me, please. I'll fetch the cups... well, where the cups are.", "A circus came once, before the war, and the whole town went."]) expect(await play(line)).toEqual({ shown: true, read: true })
  })
  it("takes with it a later line that says its words again", async () => {
    const { beat } = await second("Evening.", [prose("Fog."), said("corl", "Boats go down, with a ferryman drunk."), said("maud", "Tide is late."), said("corl", "The ferryman, then?")])
    expect(texts(beat)).toEqual(["Fog.", "Tide is late."])
  })

  it("is not read against what the writer never had, not even when a question asks for a guess", async () => {
    const blocks = [prose("Fog."), said("corl", "Slept rough, by the look of you."), said("maud", "Tide is late.")]
    expect(keepers((await second("Corl, evening.", blocks)).seats)).toHaveLength(0)
    expect(keepers((await second("Corl, what do you think I did?", blocks)).seats)).toHaveLength(0)
  })

  it("can not take up a word of a whisper of the same turn, and the keeper is not told that all heard it", async () => {
    const { table: t, seats } = alone({ solo: [{ ...SECRET, blocks: [prose("Low words."), said("maud", "I will keep it."), said("corl", "Ferry what?"), said("corl", "Tide is late.")] }], ...again() })
    expect(texts(await t.say("I whisper to Maud: I sank the ferry off Penmarch."))).toEqual(["Low words.", "I will keep it.", "Tide is late."])
    expect(keepers(seats)).toHaveLength(1)
    expect(keepers(seats)[0]!.user).not.toContain("<said-aloud>")
  })

  const line = (says: string) => ({ says, does: null, lying: false, tells: [], stance: null })
  const HINT = [prose("Fog."), said("maud", "Boats go down, some nights."), said("corl", "Tide is late.")]

  it("takes with it the reply that names who now said nothing", async () => {
    const reply = [prose("Fog."), said("maud", "Tide is late."), said("corl", "Boats go down, they do."), said("maud", "Then keep it, Corl."), prose("The rope creaks.")]
    expect(texts((await second("Evening.", reply)).beat)).toEqual(["Fog.", "Tide is late.", "The rope creaks."])
    // Not when they still say something before it, nor what the player asked for.
    expect(texts((await second("Evening.", [prose("Fog."), said("corl", "Cold."), said("corl", "Boats go down, they do."), said("maud", "Then keep it, Corl.")])).beat)).toEqual(["Fog.", "Cold.", "Then keep it, Corl."])
    expect(texts((await second("Maud, evening.", [prose("Fog."), said("corl", "Boats go down, they do."), said("maud", "Then keep it, Corl.")])).beat)).toEqual(["Fog.", "Then keep it, Corl."])
  })

  it("is asked for again, alone, when it was the answer", async () => {
    const { seats, beat, troubles } = await second("Maud, how was the night?", HINT, { actor: [line("Long.")] })
    expect(texts(beat)).toEqual(["Fog.", "Long.", "Tide is late."])
    expect(seats.of("actor")).toHaveLength(1)
    expect(seats.of("cast")).toHaveLength(0)
    expect(String(troubles[0])).toContain("solo: a line was asked for again")
  })

  it("is asked for again when it was the answer to a question, though its speaker says more", async () => {
    const blocks = [prose("Fog."), said("maud", "Boats go down."), said("maud", "Tide is late.")]
    const lines = async (says: string, player = "Maud, what do you know?") => {
      const set = await second(player, blocks, { actor: [1, 2].map(() => line(says)) })
      return texts(set.beat)
    }
    expect(await lines("Ask me later.")).toEqual(["Fog.", "Ask me later.", "Tide is late."])
    expect(await lines("Boats go down, I said.")).toEqual(["Fog.", "Tide is late."])
    expect(await lines("Ask me later.", "Maud, sit down.")).toEqual(["Fog.", "Tide is late."])
    expect(await lines("Ask me later.", "tell Corl what you know, Maud, he won't believe me")).toEqual(["Fog.", "Ask me later.", "Tide is late."])
    expect(await lines("Ask me later.", "Maud, raconte à Corl ce que tu sais")).toEqual(["Fog.", "Ask me later.", "Tide is late."])
    expect(await lines("Ask me later.", "I tell Maud to sit down.")).toEqual(["Fog.", "Tide is late."])
  })

  it("is not read against a question that the player only told of", async () => {
    const alone2 = (said_: string) => ({ ...turn([prose("Low words."), said("maud", "Hm.")], { seenBy: ["maud"], seen: said_, apart: "The stranger leans close to Maud." }) })
    const count = async (act: string) => {
      const { table: t, seats } = alone({ solo: [alone2(act), turn([prose("Fog."), said("maud", "The tide turns at six.")])] })
      await t.say(act)
      const from = keepers(seats).length
      await t.say("Maud, talk to me.")
      return keepers(seats).length - from
    }
    expect(await count("I pull Maud behind the shed and ask her what she is always looking at out there")).toBe(0)
    expect(await count("J'emmène Maud derrière la remise et je lui demande pourquoi elle regarde la mer")).toBe(0)
    expect(await count("I show Maud the stolen ring and ask her what it is worth")).toBe(1)
    expect(await count("I pull Maud behind the shed and ask her whether she knew I robbed the chapel")).toBe(1)
    expect(await count("I pull Maud behind the shed and ask her what she wants. I burned the mill")).toBe(1)
  })
  it("is asked for once more as a dodge when the new one can not stand either", async () => {
    const { seats, beat } = await second("Maud, how was the night?", HINT, { actor: [line("Boats go down, I said."), line("Ask the gulls.")] })
    expect(texts(beat)).toEqual(["Fog.", "Ask the gulls.", "Tide is late."])
    expect(seats.of("actor")[1]!.user).toContain("Do not answer. Slip away from it")
    expect(seats.of("cast")).toHaveLength(0)
  })

  it("is no better with more words of the confidence than the stopped one had", async () => {
    // The keeper lets the second line through, though it says more of the ferry than the first did.
    const closer = line("A ferry can keep you up.")
    const asked = await second("Maud, how was the night?", HINT, { actor: [closer, line("Ask the gulls.")] })
    expect(texts(asked.beat)).toEqual(["Fog.", "Ask the gulls.", "Tide is late."])
    expect(asked.seats.of("actor")[1]!.user).toContain("Do not answer. Slip away from it")
    const far = await second("Maud, how was the night?", HINT, { actor: [line("Long.")] })
    expect(far.seats.of("actor")).toHaveLength(1)
  })

  it("is left out when no new one can stand, nothing was asked and somebody else speaks", async () => {
    const boats = line("Boats go down, I said.")
    const { seats, beat } = await second("Maud, sit down.", HINT, { actor: [boats, boats] })
    expect(texts(beat)).toEqual(["Fog.", "Tide is late."])
    expect(seats.of("cast")).toHaveLength(0)
    // What was asked still gets its answer: the scene is written again.
    const asked = await second("Maud, how was the night?", HINT, { actor: [boats, boats] })
    expect(asked.seats.of("cast")).toHaveLength(1)
  })

  it("sends the turn down the ordinary road when nobody could read it", async () => {
    const { seats } = await second("Evening.", [prose("Fog."), said("corl", "Tide is late.")], {}, c => (c.user.includes("<line>") ? "nothing" : { leaks: [], apartGivesAway: false }))
    expect(seats.of("cast")).toHaveLength(1)
  })

  it("is read only against what its writer was given, or meets by its own words, however long the story", async () => {
    const whisper = (n: number) => turn([prose("Low words."), said("maud", "Yes.")], { seenBy: ["maud"], seen: `The stranger whispers: "${SECRETS[n]}"`, apart: "The stranger leans close to Maud." })
    const SECRETS = ["what did you do?", "and your sack?", ...Array.from({ length: 28 }, (_, i) => `I hid ${"abcdefghijklmnopqrstuvwxyz".at(i % 26)}${"aeiou".at(i % 5)}rnotel${i} under the ${i}th plank`)]
    const { table: t, seats } = alone({ solo: [...SECRETS.map((_, n) => whisper(n)), turn([prose("Fog."), said("corl", "Tamsin. She sells eels.")]), turn([prose("Fog."), said("corl", "There is a sack in there.")]), turn([prose("Fog."), said("corl", "Is it under a plank?")])] })
    for (const s of SECRETS) await t.say(`I whisper to Maud: ${s}`)
    const read = async (text: string) => {
      const from = keepers(seats).length
      await t.say(text)
      return keepers(seats).slice(from).map(c => c.user.match(/^- c\d+/gm)!.length)
    }
    expect(await read("Corl, what's her name again?")).toEqual([])
    expect(await read("Corl, what have you got?")).toEqual([])
    expect((await read("Corl, where is it?"))[0]).toBeGreaterThan(0)
  })
  it("is not read for words that its speaker has from elsewhere, when nobody hears it who lacks the confidence", async () => {
    const { table: t, seats } = alone({ solo: [
      turn([prose("Fog."), said("maud", "The ferry sank off Penmarch.")]),
      turn([prose("Low words."), said("corl", "Aye.")], { seenBy: ["corl"], seen: 'The stranger whispers: "I sank the ferry off Penmarch."', apart: "The stranger leans close to Corl." }),
      turn([prose("Fog."), said("maud", "The ferry, you mean. Off Penmarch.")]), turn([prose("Fog."), said("maud", "You had a hand in it.")]),
    ] })
    await t.say("Maud, what news?")
    await t.say("I whisper to Corl: I sank the ferry off Penmarch.")
    const before = keepers(seats).length
    for (const n of [0, 1]) {
      await t.say("What sank?")
      expect(keepers(seats)).toHaveLength(before + n)
    }
  })

  it("is not read against a question that gives nothing, but against one in which the hero speaks of themselves", async () => {
    const after = async (whisper: string) => {
      const { table: t, seats } = alone({ solo: [turn([prose("Low words."), said("maud", "Hm.")], { seenBy: ["maud"], seen: `The stranger whispers: "${whisper}"` }), turn([prose("Fog."), said("maud", "Tide is late.")])] })
      await t.say(`I whisper to Maud: ${whisper}`)
      const before = keepers(seats).length
      await t.say("Maud, evening.")
      return keepers(seats).length - before
    }
    for (const w of ["What did you do?", "Where did you really study?", "You're grey. What's wrong with you?"]) expect(await after(w)).toBe(0)
    for (const w of ["Did you know I robbed them?", "Will you come? Sundial at midnight.", "You sold the ferry to the bishop, right?"]) expect(await after(w)).toBe(1)
  })

  it("is not asked about when nothing was told in confidence, or all who hear it have it", async () => {
    const { table: t, seats } = alone({ solo: [turn(TALK)] })
    await t.say("What news?")
    expect(keepers(seats)).toHaveLength(0)
  })
})

describe("the ordinary road of a table with a solo seat", () => {
  const whispered = turn([prose("Low words."), said("maud", "I will keep it.")], { seenBy: ["maud"], seen: 'The stranger whispers: "I sank the ferry off Penmarch."', apart: "The stranger leans close to Maud." })
  const finds = (c: { user: string }) => (/<line>[^<]*Boats go down/.test(c.user) ? { leaks: [{ fact: "c1", gives: "piece" }] } : { leaks: [], apartGivesAway: false })
  /** The one call fails, so the director and the cast play the turn. */
  const played = async (cast: Solo["blocks"], actor: unknown[] = [], seat: "solo" | true = "solo", options: Parameters<typeof table>[1] = {}) => {
    const director = plan({ seen: "The stranger greets them.", speakers: [{ who: "corl", does: "answers", gives: [] }, { who: "maud", does: "answers", gives: [] }] })
    const secret = plan({ seen: whispered.seen, seenBy: ["maud"], apart: whispered.apart! })
    const set = table({ solo: [whispered, "nothing", "nothing"], director: seat === "solo" ? [director] : [secret, director], cast: [{ blocks: cast }], actor, warden: Array.from({ length: 12 }, () => finds) }, options, quay(), seat)
    await set.table.say("I whisper to Maud: I sank the ferry off Penmarch.")
    return { ...set, beat: await set.table.say("Evening.") }
  }
  const SCENE = [prose("Fog."), said("corl", "Boats go down, they do."), said("maud", "Tide is late.")]

  it("has its lines read by the keeper too: one that lets a confidence out is asked for alone", async () => {
    const handed: string[] = []
    const { beat, seats, troubles } = await played(SCENE, [line({ says: "Cold night." })], "solo", { onBlock: b => handed.push(b.text) })
    expect(texts(beat)).toEqual(["Fog.", "Tide is late.", "Cold night."])
    expect(handed.slice(-3)).toEqual(texts(beat))
    expect(seats.of("actor")).toHaveLength(1)
    expect(troubles.map(String).join()).toContain("cast: a line was left out")
  })

  it("asks for a dodge when that one does too, and then leaves them silent", async () => {
    const boats = line({ says: "Boats go down." })
    const once = await played(SCENE, [boats, line({ says: "Ask the gulls." })])
    expect(texts(once.beat)).toEqual(["Fog.", "Tide is late.", "Ask the gulls."])
    expect(once.seats.of("actor")[1]!.user).toContain("Do not answer. Slip away from it")
    const twice = await played(SCENE, [boats, boats])
    expect(texts(twice.beat)).toEqual(["Fog.", "Tide is late."])
    expect(JSON.stringify(twice.table.save.events)).not.toContain("Boats go down")
  })

  it("is as it was at a table without that seat", async () => {
    const { beat, seats } = await played(SCENE, [], true)
    expect(texts(beat)).toEqual(["Fog.", "Boats go down, they do.", "Tide is late."])
    expect(seats.of("warden").filter(c => c.user.includes("<line>"))).toHaveLength(0)
  })
})

describe("what the one call gets of a confidence", () => {
  const told = async (...says: string[]) => {
    const { table: t, seats } = alone({ solo: [turn([prose("Low words."), said("maud", "I will keep it.")], { seenBy: ["maud"], seen: 'The stranger whispers: "I sank the ferry."' }), ...says.map(() => turn([prose("Fog.")]))] })
    await t.say("I whisper to Maud: I sank the ferry.")
    for (const s of says) await t.say(s)
    return seats.of("solo").at(-1)!.user
  }
  it("is nothing when nobody is spoken to and the words do not touch it", async () => {
    const user = await told("Corl, evening.", "I do three push-ups.")
    expect(user).not.toContain("sank the ferry")
    expect(user).toContain("maud: has something from the player's character in confidence. It does not come up here")
  })
  it("is all of it when its holder is spoken to and somebody else is named first", async () => {
    expect(await told("Corl, evening.", "Corl's gone down the steps, it's only us two. Maud, what was that thing I told you?")).toContain("sank the ferry")
  })
  it("is all of it when its holder is named anywhere", async () => { expect(await told("Corl, evening.", "I turn from Corl to Maud and ask what it was.")).toContain("sank the ferry") })
  it("is all of it when the talk with its holder goes on and somebody else is only spoken of", async () => {
    expect(await told("Corl's gone down the steps. What was that thing I told you?")).toContain("sank the ferry")
    expect(await told("Corl, what do you say to that?")).not.toContain("sank the ferry")
  })
  it("is all of it when the words touch it", async () => { expect(await told("Corl, evening.", "Does the ferry still run?")).toContain("sank the ferry") })
  it("is all of it while the talk with its holder goes on", async () => { expect(await told("And what do you say to that?")).toContain("sank the ferry") })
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
