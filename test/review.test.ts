// What the review of the scene seat broke, with fake seats.
import { expect, it } from "vitest"
import type { Plan } from "../src/agents/director.js"
import { castJob } from "../src/agents/cast.js"
import { found, HERO, knows } from "../src/world.js"
import { check, line, plan, quay, table } from "./helpers.js"

const cues = (ids: string[]): Plan["speakers"] => ids.map(who => ({ who, does: "answers", gives: [] }))
const prose = (text = "Fog shifts.") => ({ prose: text })
const said = (who: string, says: string, tells?: string[]) => ({ who, says, tells })
const cast = (...blocks: unknown[]) => ({ blocks })
const lamp = "Arno went to the green lamp at dawn."
const seed3 = () => {
  const seed = quay()
  seed.places[0]!.people.push({ id: "hob", name: "Hob Teller", called: "the porter", look: "A porter.", voice: "Low.", wants: "Ale.", fears: "Rain.", stance: "neutral", knows: [], covers: {} })
  return seed
}
const giveLamp: Plan["speakers"] = [{ who: "maud", does: "gives", gives: ["quay.lamp"] }]

it("cannot repeat an undisclosed prior confidence from two other speakers", async () => {
  const confidence = "La clef de cuivre est sous le fauteuil violet."
  const { table: t, seats } = table({
    director: [
      plan({ seenBy: ["maud", "hob"], seen: confidence, speakers: cues(["maud", "hob"]) }),
      plan({ speakers: cues(["maud", "hob", "corl"]) }),
    ],
    cast: [cast(prose(), said("maud", "Très bien.")), cast(prose(), said("corl", confidence), said("maud", "Un instant."))],
  }, {}, { ...seed3(), language: "fr" }, true)
  await t.say(confidence)
  const beat = await t.say("Que sais-tu ?")
  expect(seats.of("cast").at(-1)!.user).toMatch(/<known-by who="maud, hob">[\s\S]*fauteuil violet/)
  expect(beat.blocks.map(b => b.text)).not.toContain(confidence)
})

it("cannot show a speaker's secret in prose when replacing an unknown name", async () => {
  const secret = "Maud stores the forged customs papers inside a flour sack."
  const seed = quay()
  seed.places[0]!.facts.push({ id: "quay.forged", text: secret, tells: ["Maud stores the forged customs papers"], about: ["maud"] })
  seed.places[0]!.people.find(p => p.id === "maud")!.knows.push("quay.forged")
  const { table: t, seats } = table({
    director: [plan({ speakers: cues(["maud", "corl"]) })],
    cast: [cast(prose(secret), said("maud", "Hm."))],
  }, {}, seed, true)
  const beat = await t.say("Good evening.")
  expect(seats.of("cast")[0]!.user).toContain(secret)
  expect(JSON.stringify(beat)).not.toContain("forged customs papers")
})

it("does not narrate a secret before the speaker gives it", async () => {
  const { table: t } = table({
    director: [plan({ speakers: giveLamp })],
    cast: [cast(prose(lamp), said("maud", lamp, ["quay.lamp"]))],
  }, {}, quay(), true)
  const beat = await t.say("Where is the boy?")
  expect(beat.blocks.slice(0, beat.blocks.findIndex(b => b.kind === "line")).map(b => b.text).join(" ")).not.toContain("went to the green lamp at dawn")
})

it("falls back after two empty cast scripts", async () => {
  const { table: t, seats } = table({
    director: [plan({ seen: "The stranger waves.", speakers: cues(["maud", "corl"]) })],
    cast: [cast(), cast()],
    actor: [line({ says: "Evening." }), line({ says: "Move along." })],
  }, {}, quay(), true)
  const beat = await t.say("I wave.")
  expect(seats.of("cast")).toHaveLength(2)
  expect(beat.blocks.filter(b => b.kind === "line").map(b => b.text)).toEqual(["Evening.", "Move along."])
})

it("does not advance an open check or consume a clue on a malformed scene with no usable blocks", async () => {
  const bad = cast({}, { who: "ghost", says: "Yes." }, prose(" "), { who: "maud", says: " " })
  const { table: t, seats } = table({
    director: [plan({ seenBy: ["maud"], clues: ["quay.c-purse"], check: check(), speakers: cues(["maud"]) })],
    cast: [bad, bad],
    actor: [line({ says: "Stay here." })],
  }, {}, quay(), true)
  const beat = await t.say("I look at his purse and lean on him.")
  expect(beat.pending?.kind).toBe("check")
  expect(beat.clues).toHaveLength(1)
  expect(seats.of("cast")).toHaveLength(2)
  expect(beat.blocks.some(b => b.kind === "line" && b.text === "Stay here.")).toBe(true)
})

it("does not let an innkeeper repeat a private event at the quay", async () => {
  const departure = "The dockhand slips a brass token into your sleeve."
  const { table: t, seats } = table({
    director: [plan({ seenBy: ["maud"], seen: "The stranger departs.", happens: [departure], travel: { to: "inn", somewhereNew: null, then: null }, speakers: cues(["ysolde"]) })],
    cast: [cast(prose("The hearth smokes."), said("ysolde", departure))],
  }, {}, quay(), true)
  const beat = await t.say("I whisper to the dockhand and head for the inn.")
  expect(seats.of("cast")[0]!.user).toContain(departure)
  expect(beat.blocks.filter(b => b.kind === "line").map(b => b.text)).not.toContain(departure)
})

it("does not seat someone dead on the cast's scene stage", async () => {
  const { table: t, seats } = table({
    director: [plan({ harmed: [{ who: "corl", state: "dead" }], speakers: cues(["corl", "maud"]) })],
    cast: [cast(prose("The tall watchman lies dead."), said("corl", "Good evening."), said("maud", "Oh."))],
  }, {}, quay(), true)
  const beat = await t.say("I watch him fall.")
  expect(seats.of("cast")[0]!.user).toContain("the tall watchman, dead")
  expect(beat.blocks.some(b => b.kind === "line" && b.by === "corl")).toBe(false)
})

it.each([true, false])("keeps exact player input without a request ID, cast %s", async enabled => {
  const words = "I hang a red ribbon on the door, then tap the latch three times."
  const { table: t } = table({ director: [plan({ seen: "The stranger taps the latch.", speakers: cues(["maud"]) })] }, {}, quay(), enabled)
  await t.say(words)
  expect(JSON.stringify(t.save.events)).toContain(words)
})

it("does not publish an out-of-earshot speaker echo before the protagonist's group in fallback", async () => {
  const offline = () => { throw new Error("cast offline") }
  const { table: t, seats } = table({
    director: [plan({ seen: "The stranger whispers to the dockhand.", seenBy: ["maud"], speakers: cues(["maud", "corl"]) })],
    cast: [offline], actor: [line({ says: "Hurry up." }), line({ says: "What is the rush?" })],
  }, {}, quay(), true)
  const beat = await t.say("I lean in to whisper to the dockhand.")
  expect(seats.of("actor", "corl")[0]!.user).not.toContain("whispers to the dockhand")
  expect(beat.blocks.filter(b => b.kind === "line").map(b => b.by)).toEqual(["maud", "corl"])
})

it("does not give an ignorant speaker the hero's name for another person", () => {
  const w = found(quay())
  w.names[HERO] = ["maud"]
  w.names["corl"] = ["corl"]
  const result = castJob(w, cues(["maud", "corl"]), [], { player: null, happened: [], clues: [], lines: [], stopsAt: null, arrives: false })
  const part = result.sealed.find(p => p.mind === "corl" && p.text.startsWith('<speaker id="corl">'))!.text
  expect(part).not.toContain("Maud")
})

it("learns a fact that a line says and does not list, from the cast and from a lone actor", async () => {
  for (const together of [true, false]) {
    const { table: t } = table({
      director: [plan({ speakers: cues(["maud"]) })],
      cast: [cast(prose(), said("maud", lamp))], actor: [line({ says: lamp })],
    }, {}, quay(), together)
    await t.say("Good evening.")
    expect(knows(t.world, HERO, "quay.lamp")).toBe(true)
  }
})

it("keeps the prose that stands after the line that gives", async () => {
  const { table: t } = table({
    director: [plan({ speakers: giveLamp })],
    cast: [cast(prose(), said("maud", lamp, ["quay.lamp"]), prose(lamp))],
  }, {}, quay(), true)
  const beat = await t.say("Where is the boy?")
  expect(beat.blocks.map(b => b.kind)).toEqual(["prose", "line", "prose"])
})
