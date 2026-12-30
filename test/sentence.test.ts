import { describe, expect, it } from "vitest"
import type { Solo } from "../src/agents/solo.js"
import { hangs, sentencesOf } from "../src/sentences.js"
import { quay, table } from "./helpers.js"

const bribe = quay().places[0]!.facts.find(f => f.id === "quay.bribe")!
const prose = (text: string) => ({ prose: text })
const said = (who: string, says: string) => ({ who, says })
const texts = (b: { blocks: { text: string }[] }) => b.blocks.map(x => x.text)
type Call = { user: string }

describe("a text cut into its sentences", () => {
  it("loses nothing of it", () => {
    for (const t of ["Fog. A gull lands!  \"Hm?\" He waits… The rope\ncreaks.", "", "No stop at the end", "« Bon. » Elle rit. Puis rien."]) expect(sentencesOf(t).join("")).toBe(t)
  })
  it("ends one at its stop, with the quote that closes there", () => {
    const cut = (t: string) => sentencesOf(t).map(s => s.trim())
    expect(cut("Fog. A gull lands! \"Stay.\" He waits… Then rain.")).toEqual(["Fog.", "A gull lands!", "\"Stay.\"", "He waits…", "Then rain."])
    expect(cut("Elle rit. « Bon. » Élodie sort.")).toEqual(["Elle rit.", "« Bon. »", "Élodie sort."])
    expect(cut("The rope... slips. It is 4.5 long.")).toEqual(["The rope... slips.", "It is 4.5 long."])
  })
  it("does not end one at a title or an initial", () => {
    expect(sentencesOf("Dr. Hale nods to Mrs. Pike and J. Orme. Rain.")).toEqual(["Dr. Hale nods to Mrs. Pike and J. Orme. ", "Rain."])
  })
})

describe("a sentence after one that was left out", () => {
  const names = (t: string) => ["Maud", "Corl"].filter(n => t.includes(n))
  it("hangs when it speaks of what only that one named", () => {
    expect(hangs("He puts it down.", "Corl lifts the lamp.", "Maud coils a rope.", names)).toBe(true)
    expect(hangs("It rolls away.", "A coin drops.", "Maud coils a rope.", names)).toBe(true)
    expect(hangs("Elle s'éteint.", "La lampe oscille.", "Maud lève la tête.", names)).toBe(true)
    expect(hangs("But nobody looks.", "A coin drops.", "Maud coils a rope.", names)).toBe(true)
  })
  it("hangs too when the word comes a little later in it", () => {
    expect(hangs("Under it, paper crackles.", "Her hand goes flat on her pocket.", "Maud coils a rope.", names)).toBe(true)
    expect(hangs("Halfway up with it, he changes hands.", "Corl lifts the lamp.", "Maud coils a rope.", names)).toBe(true)
    expect(hangs("Du menton, elle montre la porte.", "Maud ne répond pas.", "", names)).toBe(true)
    expect(hangs("She leaves the hand there a while.", "Halfway through, her palm goes to her pocket.", "Maud bends her head.", names)).toBe(true)
    expect(hangs("Elle reste là, sans bouger.", "Du pied, elle cale la porte.", "Maud ne répond pas.", names)).toBe(true)
    expect(hangs("Now there is a smell of tar.", "A gull lands.", "Maud coils a rope.", names)).toBe(false)
    expect(hangs("Puis elle te répond.", "La lampe oscille.", "Maud lève la tête.", names)).toBe(false)
    expect(hangs("The rope creaks when the wind takes it.", "A gull lands.", "", names)).toBe(false)
  })
  it("stands when somebody before it is still meant, or when it names its own", () => {
    expect(hangs("She sets it by.", "The lid rattles.", "Maud lifts the pot.", names)).toBe(false)
    expect(hangs("He looks up.", "He frowns.", "Corl counts.", names)).toBe(false)
    expect(hangs("A gull lands.", "A coin drops.", "", names)).toBe(false)
    expect(hangs("She waits.", "A coin drops.", "", names)).toBe(true)
  })
})

describe("a sentence of the prose that can not stand", () => {
  const LEAK = "A purse from the ship is on his belt."
  /** The warden stops the numbered line that begins with these words. */
  const stops = (words: string, learns?: string) => (c: Call) => ({ leaks: [...c.user.matchAll(/^(\d+)\. (.*)$/gm)].filter(m => m[2]!.startsWith(words)).map(m => ({ line: Number(m[1]), fact: "quay.bribe", ...(learns === undefined ? {} : { learns }) })), apartGivesAway: false })
  const play = async (blocks: Solo["blocks"], more: Parameters<typeof table>[0] = {}, turn: Partial<Solo> = {}, player = "What news?") => {
    const set = table({
      solo: [{ blocks, seen: "The stranger asks for news.", happens: [], ...turn }], warden: Array.from({ length: 4 }, () => stops("A purse")),
      cast: [(c: Call) => ({ blocks: [prose("Told again."), ...[...c.user.matchAll(/^<speaker id="([^"]+)">$/gm)].map(m => said(m[1]!, "Hm."))] })], ...more,
    }, {}, quay(), "solo")
    return { ...set, beat: await set.table.say(player) }
  }

  it("is a line of its own for the warden, and a spoken line stays whole", async () => {
    const { seats } = await play([prose("Fog. A gull lands."), said("maud", "Hm. Late.")])
    expect(seats.of("warden")[0]!.user).toMatch(/\d\. Fog\.\n\d\. A gull lands\.\n\d\. Maud[^\n]* says: "Hm\. Late\."/)
  })

  it("is left out, and the rest of the scene stands with no other call", async () => {
    const { beat, seats, table: t, troubles } = await play([prose(`Fog on the steps. ${LEAK} A gull lands.`), said("maud", "Tide is late.")])
    expect(texts(beat)).toEqual(["Fog on the steps. A gull lands.", "Tide is late."])
    for (const role of ["cast", "narrator", "actor"] as const) expect(seats.of(role)).toHaveLength(0)
    expect(seats.of("warden")).toHaveLength(1)
    expect(JSON.stringify([beat, t.save.events])).not.toContain("purse")
    expect(String(troubles[0])).toContain("solo: a sentence was left out")
  })

  it("is left out when a wall stops it", async () => {
    const { beat, seats } = await play([prose(`Fog on the steps. ${bribe.text} A gull lands.`), said("maud", "Tide is late.")])
    expect(texts(beat)).toEqual(["Fog on the steps. A gull lands.", "Tide is late."])
    expect(seats.of("cast")).toHaveLength(0)
  })

  it("takes a later block of prose with it when nothing is left of that one", async () => {
    const { beat, seats } = await play([prose("Fog on the steps."), said("maud", "Tide is late."), prose(LEAK)])
    expect(texts(beat)).toEqual(["Fog on the steps.", "Tide is late."])
    expect(seats.of("narrator")).toHaveLength(0)
  })

  it("stands when the warden calls it a hint, or finds nothing in it", async () => {
    for (const learns of ["hint", "nothing"]) {
      const { beat, troubles } = await play([prose(`Fog on the steps. ${LEAK}`), said("maud", "Tide is late.")], { warden: [stops("A purse", learns)] })
      expect(texts(beat)[0]).toContain("A purse")
      expect(troubles).toEqual([])
    }
    expect(texts((await play([prose(`Fog on the steps. ${LEAK}`), said("maud", "Tide is late.")], { warden: [stops("A purse", "most")] })).beat)[0]).toBe("Fog on the steps.")
  })

  const fills = (text: string) => ({ blocks: [{ prose: text, line: null }] })

  it("is written again alone when it opened the scene, by one who has the hero's eyes", async () => {
    const { beat, seats, troubles } = await play([prose(`${LEAK} A gull lands.`), said("maud", "Tide is late.")], { narrator: [fills("Heads turn.")] })
    expect(texts(beat)).toEqual(["Heads turn. A gull lands.", "Tide is late."])
    expect(seats.of("cast")).toHaveLength(0)
    expect(seats.of("narrator")).toHaveLength(1)
    const { user } = seats.of("narrator")[0]!
    expect(user).toContain("[...] A gull lands.")
    expect(user).toContain("Tide is late.")
    expect(user).not.toContain("purse")
    expect(user).not.toContain(bribe.text)
    expect(String(troubles[0])).toContain("solo: a sentence was written again")
  })

  it("is only left out when what follows it takes up the player's act", async () => {
    const { beat, seats } = await play([prose(`${LEAK} The lantern you raised swings.`), said("maud", "Tide is late.")], {}, {}, "I raise my lantern.")
    expect(texts(beat)[0]).toBe("The lantern you raised swings.")
    expect(seats.of("narrator")).toHaveLength(0)
  })

  it("is written again when something answers to it", async () => {
    const cases: [Solo["blocks"], Partial<Solo>][] = [
      [[prose(`Fog on the steps. ${LEAK}`), said("maud", "Whose purse is that?")], {}],
      [[prose(`Fog on the steps. ${LEAK} It swings.`), said("maud", "Tide is late.")], {}],
      [[prose(`Fog on the steps. ${LEAK}`), said("maud", "Tide is late.")], { happens: ["The purse is in plain sight."] }],
    ]
    for (const [blocks, turn] of cases) {
      const { beat, seats } = await play(blocks, { narrator: [fills("Something swings at his belt.")] }, turn)
      expect(texts(beat)[0]).toContain("Fog on the steps. Something swings at his belt.")
      expect([seats.of("narrator").length, seats.of("cast").length]).toEqual([1, 0])
    }
  })

  it("costs only itself when nothing comes for it, or what comes can not stand", async () => {
    for (const narrator of [[() => { throw new Error("offline") }], [fills(bribe.text)]]) {
      const { beat, seats, troubles } = await play([prose(`${LEAK} It swings. A gull lands.`), said("maud", "Tide is late.")], { narrator })
      // What only that one made plain goes with it.
      expect(texts(beat)).toEqual(["A gull lands.", "Tide is late."])
      expect(seats.of("cast")).toHaveLength(0)
      expect(troubles.map(String).join()).toContain("the scene stays short")
    }
    const { beat, seats } = await play([prose(LEAK), said("maud", "Tide is late.")], { narrator: [fills(bribe.text)] })
    expect(texts(beat)).toEqual(["Tide is late."])
    expect(seats.of("cast")).toHaveLength(0)
  })

  it("costs no more when two are missed", async () => {
    const { beat, seats } = await play([prose(`Fog on the steps. ${LEAK} It swings. A bell rings. A purse hangs there. It sways.`), said("maud", "Tide is late.")])
    expect(texts(beat)).toEqual(["Fog on the steps. A bell rings.", "Tide is late."])
    expect([seats.of("narrator").length, seats.of("cast").length]).toEqual([0, 0])
  })

  it("costs the scene when nothing clean is left", async () => {
    const { beat, troubles } = await play([prose(LEAK)], { narrator: [fills(bribe.text)] })
    expect(JSON.stringify(beat)).not.toContain("purse")
    expect(troubles.map(String).join()).toContain("the scene is written again")
  })

  it("costs its whole block when a wall sees the fact only over two sentences", async () => {
    const seed = quay()
    seed.places[0]!.facts.find(f => f.id === "quay.bribe")!.tells.push("the ship pays. the watch sleeps")
    const { table: t, seats } = table({ solo: [{ blocks: [prose("Fog on the steps."), said("maud", "Tide is late."), prose("The ship pays. The watch sleeps.")], seen: "The stranger asks for news.", happens: [] }] }, {}, seed, "solo")
    expect(texts(await t.say("What news?"))).toEqual(["Fog on the steps.", "Tide is late."])
    expect(seats.of("cast")).toHaveLength(0)
  })

  it("goes together with a spoken line that can not stand either", async () => {
    const both = (c: Call) => ({ leaks: [...stops("A purse")(c).leaks, ...[...c.user.matchAll(/^(\d+)\. The tall[^\n]*says|^(\d+)\. Corl[^\n]*says/gm)].map(m => ({ line: Number(m[1] ?? m[2]), fact: "quay.lamp" }))], apartGivesAway: false })
    const { beat, seats } = await play([prose(`Fog on the steps. ${LEAK} A gull lands.`), said("corl", "To the green one."), said("maud", "Tide is late.")], { warden: [both] })
    expect(texts(beat)).toEqual(["Fog on the steps. A gull lands.", "Tide is late."])
    expect(seats.of("cast")).toHaveLength(0)
  })
})

describe("prose that shows what somebody tells in the same scene", () => {
  const DOG = "A red dog without a collar has slept by the ladder for three nights."
  const world = () => {
    const seed = quay()
    seed.places[0]!.facts.push({ id: "quay.dog", text: DOG, tells: ["red dog", "without a collar"], about: ["maud"] } as never)
    ;seed.places[0]!.people.find(p => p.id === "maud")!.knows.push("quay.dog")
    return seed
  }
  const SHOWN = "Behind you a red dog without a collar puts its nose in, thinks better of it and lies down again, wet."
  const blocks = [prose(`Tar and warm rope. ${SHOWN} The lantern ticks.`), said("maud", "Him there, that is the news: three nights he has slept at the ladder. No collar, no name."), said("corl", "He keeps better hours than you.")]
  const words = blocks.map(b => ("prose" in b ? b.prose : b.says))
  /** The warden names the fact of the dog in each numbered line that has one of these. */
  const finds = (...words: string[]) => (c: Call) => ({ leaks: [...c.user.slice(c.user.indexOf("<lines>")).matchAll(/^(\d+)\. (.*)$/gm)].filter(m => words.some(x => m[2]!.includes(x))).map(m => ({ line: Number(m[1]), fact: "quay.dog", learns: "most" })), apartGivesAway: false })
  const play = async (warden: (c: Call) => unknown, more: Parameters<typeof table>[0] = {}) => {
    const set = table({
      solo: [{ blocks, seen: "The stranger asks for news.", happens: [] }], warden: [warden, warden, warden, warden],
      narrator: [{ blocks: [{ prose: "A dog without a collar shakes itself at the ladder.", line: null }] }], ...more,
    }, {}, world(), "solo")
    return { ...set, beat: await set.table.say("So what is new on the quay?") }
  }

  it("stands when the warden finds the fact in the words of one who may tell it", async () => {
    const { beat, seats, troubles } = await play(finds("red dog", "three nights"))
    expect(texts(beat)).toEqual(words)
    expect([seats.of("narrator").length, seats.of("cast").length]).toEqual([0, 0])
    expect(troubles).toEqual([])
  })

  it("goes when nobody tells it, and takes no spoken line with it", async () => {
    const { beat, seats } = await play(finds("red dog"))
    expect(texts(beat)).toEqual(["Tar and warm rope. The lantern ticks.", words[1], words[2]])
    expect(seats.of("cast")).toHaveLength(0)
  })

  it("goes with the line that told it, when that one can not stand", async () => {
    const { beat } = await play(c => ({ ...finds("red dog", "three nights")(c), leaks: [...finds("red dog", "three nights")(c).leaks, ...finds("three nights")(c).leaks.map(l => ({ ...l, fact: "quay.bribe" }))] }), { actor: [{ says: "Hm. Nothing.", does: null, lying: false, tells: [], stance: null }] })
    expect(JSON.stringify(beat.blocks)).not.toMatch(/red dog|three nights/)
  })

  it("goes with that line too when its words were all that let it pass, and the others stay", async () => {
    const own = [prose("Tar and warm rope."), prose(SHOWN), said("maud", "A red dog without a collar, that is new."), said("corl", "He keeps better hours than you.")]
    const { beat, seats } = await play(c => ({ apartGivesAway: false, leaks: finds("that is new")(c).leaks.map(l => ({ ...l, fact: "quay.bribe" })) }), {
      solo: [{ blocks: own, seen: "The stranger looks around.", happens: [] }], actor: [{ says: "Tide is late.", does: null, lying: false, tells: [], stance: null }] })
    expect(texts(beat)).toContain("He keeps better hours than you.")
    expect(texts(beat)[0]).toBe("Tar and warm rope.")
    expect(JSON.stringify(beat.blocks)).not.toContain("red dog")
    expect(seats.of("cast")).toHaveLength(0)
  })
})
