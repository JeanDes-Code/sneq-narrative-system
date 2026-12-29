import { describe, expect, it } from "vitest"
import { actorPrompt } from "../src/agents/actor.js"
import { directorPrompt } from "../src/agents/director.js"
import { recall } from "../src/view.js"
import { apply, found, HERO, type Entry, type Event } from "../src/world.js"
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
