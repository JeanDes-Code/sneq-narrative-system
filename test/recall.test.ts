import { describe, expect, it } from "vitest"
import { actorPrompt } from "../src/agents/actor.js"
import { directorPrompt } from "../src/agents/director.js"
import { playerView, recall } from "../src/view.js"
import { apply, applyTo, found, HERO, type Entry, type Event } from "../src/world.js"
import { quay } from "./helpers.js"

/** An old turn for each list of texts, then thirty turns of small talk, so that none of the old ones is recent. */
function history(...turns: string[][]): Entry[] {
  const chatter = Array.from({ length: 30 }, (_, i) => [`The tide is slow today, and so are we (${i}).`])
  return [...turns, ...chatter].flatMap((texts, turn) => texts.map(text => ({ turn, time: turn, place: "quay", kind: "said" as const, by: "maud", text, heard: [HERO] })))
}
const old = (entries: Entry[], cue: string | string[], room?: number): string[] =>
  recall(entries, cue, 12, room).slice(0, -12).map(e => e.text)

describe("recall", () => {
  it("weighs a rare word more than a common one, and brings the whole turn", () => {
    const entries = history(["The boat is old.", "A boat is a boat."], ["Where is your brother?", "He signed on with a whaler."], ["The boat needs tar."])
    expect(old(entries, "Did the boat of the whaler come in?", 60)).toEqual(["Where is your brother?", "He signed on with a whaler."])
  })
  it("folds case, accents and plurals in French and in English", () => {
    const entries = history(["Les CLÉS du grenier sont chez la voisine."], ["She keeps two ferrets in the loft."])
    expect(old(entries, "et la cle ?")).toEqual(["Les CLÉS du grenier sont chez la voisine."])
    expect(old(entries, "how is your ferret")).toEqual(["She keeps two ferrets in the loft."])
  })
  it("counts short names and numbers, and not function words", () => {
    const entries = history(["Ebb sold the mule."], ["It cost 85 to mend."], ["What did you do with it, and why?"])
    expect(old(entries, "what about Ebb?")).toEqual(["Ebb sold the mule."])
    expect(old(entries, "was it 85?")).toEqual(["It cost 85 to mend."])
    expect(old(entries, "what did you do with it?")).toEqual([])
  })
  it("searches the rare words of the best hits too", () => {
    const entries = history(["The otter is hiding in the shed."], ["Otter or not, I named him Barnaby."], ["Rain again."])
    expect(old(entries, "is it still in the shed?")).toEqual(["The otter is hiding in the shed.", "Otter or not, I named him Barnaby."])
  })
  it("takes the newest of equal hits first, and gives them back in the order they happened", () => {
    const entries = history(["A lantern, red."], ["A lantern, green."], ["A lantern, blue."])
    expect(old(entries, "the lantern", 40)).toEqual(["A lantern, green.", "A lantern, blue."])
  })
  it("lets whoever is here win a tie", () => {
    const entries = history(["A lantern, red."], ["A lantern, blue."]).map((e, i) => (i === 0 ? { ...e, heard: [HERO, "corl"] } : e))
    expect(recall(entries, "the lantern", 12, 20, ["corl"])[0]!.text).toBe("A lantern, red.")
  })
  it("trusts the player's words over what goes on around", () => {
    const entries = history(["My sister lives in Ostwick."], ["Fog, gulls, ropes and barrels on the wet stones."])
    expect(old(entries, ["where does your sister live?", "Fog rolls over the barrels, the ropes, the gulls and the wet stones."], 60)).toEqual(["My sister lives in Ostwick."])
  })
})

describe("a whisper and the search", () => {
  it("does not come back for somebody who was not there, however well it fits", () => {
    const entry = (turn: number, heard: string[], text: string): Event => ({ k: "entry", entry: { turn, time: 0, place: "quay", kind: "said", by: "maud", text, heard } })
    const events = [entry(1, [HERO, "maud"], "The silver key is under the third barrel."), entry(2, [HERO, "corl"], "Barrels are not my business."),
      ...Array.from({ length: 20 }, (_, i) => entry(3 + i, [HERO, "maud", "corl"], `Nothing doing (${i}).`))]
    const w = apply(found(quay()), events)
    w.turn = 40
    const ask = "Where is the silver key, under which barrel?"
    const theirs = (who: string): string => actorPrompt(w, { who, does: "answers", gives: [] }, [ask])
    expect(theirs("maud")).toContain("third barrel")
    expect(theirs("corl")).not.toContain("third barrel")
    expect(theirs("corl")).toContain("not my business")
    expect(directorPrompt(w, ask)).toContain("third barrel")
  })
})

describe("search words of a turn", () => {
  const keyed = (entries: Entry[], cue: string, keys: Record<number, string[]>, room?: number): string[] =>
    recall(entries, cue, 12, room, [], undefined, keys).slice(0, -12).map(e => e.text)

  it("bring a turn that does not say the word asked for, in English and in French", () => {
    const entries = history(["Take these mittens, I knitted them for you."], ["Voici une galette, mangez-la tant qu'elle est chaude."])
    expect(old(entries, "the gloves")).toEqual([])
    expect(keyed(entries, "the gloves", { 0: ["gloves", "present"], 1: ["gâteau", "cadeau"] })).toEqual(["Take these mittens, I knitted them for you."])
    expect(keyed(entries, "et ce gateau ?", { 0: ["gloves"], 1: ["gâteaux", "cadeau"] })).toEqual(["Voici une galette, mangez-la tant qu'elle est chaude."])
  })
  it("do not push out a turn that says the word itself", () => {
    const entries = history(["My gloves are on the sill."], ["Take these mittens, I knitted them for you."], ["Nothing at all."])
    expect(keyed(entries, "where are my gloves", { 1: ["gloves"] }, 30)).toEqual(["My gloves are on the sill."])
  })
  it("answer the player's words, and not what goes on around", () => {
    const entries = history(["Take these mittens, I knitted them for you."])
    expect(keyed(entries, "what about it?", { 0: ["gloves"] })).toEqual([])
    expect(recall(entries, ["what about it?", "Her gloves steam by the stove."], 12, 6000, [], undefined, { 0: ["gloves"] }).slice(0, -12)).toEqual([])
  })
  it("count once, and not at all for a word that the turn says", () => {
    const entries = history(["A red kite over the sluice."], ["A red kite, a kite of paper."])
    expect(old(entries, "kite", 40)).toEqual(["A red kite over the sluice."])
    expect(keyed(entries, "kite", { 1: ["kite", "kite", "kites"] }, 40)).toEqual(["A red kite over the sluice."])
  })
})

describe("the keys of a whisper", () => {
  const said = (turn: number, heard: string[], text: string): Event => ({ k: "entry", entry: { turn, time: 0, place: "quay", kind: "said", by: "maud", text, heard } })
  it("are in no prompt, and bring nothing to somebody who did not hear it", () => {
    const events = [said(1, [HERO, "maud"], "Take these mittens, I knitted them for you."), said(1, [HERO, "maud", "corl"], "Cold night."),
      ...Array.from({ length: 20 }, (_, i) => said(2 + i, [HERO, "maud", "corl"], `Nothing doing (${i}).`))]
    const w = apply(found(quay()), events)
    w.turn = 1
    applyTo(w, { k: "keys", words: ["gloves", "heirloom"] })
    w.turn = 40
    const theirs = (who: string): string => actorPrompt(w, { who, does: "answers", gives: [] }, ["What about the gloves?"])
    expect(theirs("maud")).toContain("mittens")
    // Corl heard something of that turn, so the turn is found for him, with what he heard of it and no more.
    expect(theirs("corl")).toContain("Cold night")
    expect(theirs("corl")).not.toContain("mittens")
    for (const prompt of [theirs("maud"), theirs("corl"), directorPrompt(w, "What about the gloves?")]) expect(prompt).not.toContain("heirloom")
    expect(JSON.stringify(playerView(w))).not.toContain("heirloom")
  })
})
