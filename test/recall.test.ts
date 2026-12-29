import { describe, expect, it } from "vitest"
import { actorPrompt } from "../src/agents/actor.js"
import { directorPrompt } from "../src/agents/director.js"
import { mindView, recall, seal } from "../src/view.js"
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

describe("the facts a prompt has room for", () => {
  const noted = (turn: number, text: string): Event => ({ k: "fact", how: "saw", knownBy: [HERO, "maud"], fact: { id: `turn${turn}.1`, text, tells: [], about: [] } })
  const past = [noted(1, "The stranger left a brass sextant under the third stair."),
    ...Array.from({ length: 300 }, (_, i) => noted(i + 2, `The pail by the door was moved to the left once more, for the ${i} time.`))]
  const w = apply(found(quay()), past)
  w.turn = 400
  const ask = "Where did I leave my sextant?"
  const written = Object.keys(w.knows["maud"]!).filter(id => !id.startsWith("turn"))

  it("keeps what was written, the newest, and what the words bring back, and stops there", () => {
    const ids = mindView(w, "maud", ask).facts.map(f => f.id)
    expect(written.length).toBeGreaterThan(0)
    expect(ids).toEqual(expect.arrayContaining([...written, "turn1.1", "turn301.1"]))
    expect(ids.length).toBeLessThan(60)
    expect(actorPrompt(w, { who: "maud", does: "answers", gives: [] }, [ask])).toContain("brass sextant")
  })
  it("leaves the mind knowing all of them", () => {
    expect(mindView(w, "maud", ask).facts.map(f => f.id)).not.toContain("turn100.1")
    expect(() => seal(w, "maud", w.facts["turn100.1"]!.text)).not.toThrow()
  })
  it("gives the director the ones asked about too, and lists a person's ids only for those", () => {
    const prompt = directorPrompt(w, ask)
    expect(prompt).toContain("brass sextant")
    expect(prompt).not.toContain("turn100.1")
    for (const id of written) expect(prompt).toContain(id)
  })
  it("does not pay for a fact whose turn is recalled while another one fits", () => {
    const said: Event = { k: "entry", entry: { turn: 5, time: 0, place: "quay", kind: "said", by: "maud", text: "My sextant? Ask me no sextants.", heard: [HERO, "maud"] } }
    const long = (turn: number): Event => noted(turn, `A sextant lies here, ${"and it stays where it is, ".repeat(36)}turn ${turn}.`)
    const chatter = Array.from({ length: 20 }, (_, i): Event => ({ k: "entry", entry: { turn: 50 + i, time: 0, place: "quay", kind: "said", by: "maud", text: "Rain.", heard: [HERO, "maud"] } }))
    const two = apply(found(quay()), [said, ...chatter, long(6), long(7), long(5), ...[8, 9, 10, 11].map(t => noted(t, "Nothing."))])
    const ids = mindView(two, "maud", "sextant").facts.map(f => f.id)
    expect(ids).toContain("turn7.1")
    expect(ids).not.toContain("turn5.1")
  })
})
