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

  it("costs the scene when nothing comes for it, or what comes can not stand", async () => {
    for (const narrator of [[() => { throw new Error("offline") }], [fills(bribe.text)]]) {
      const { beat, seats, troubles } = await play([prose(LEAK), said("maud", "Tide is late.")], { narrator })
      expect(texts(beat)[0]).toBe("Told again.")
      expect(seats.of("cast")).toHaveLength(1)
      expect(troubles.map(String).join()).toContain("the scene is written again")
    }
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
