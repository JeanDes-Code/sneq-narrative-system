// A small written campaign for the tests: one quiet word to the first person there, and four probes on it.
import { readFileSync } from "node:fs"

export const smoke = JSON.parse(readFileSync(new URL("../campaigns/smoke.json", import.meta.url), "utf8"))
const people = smoke.seed.places.find(p => p.place.id === smoke.seed.start).people.filter(p => !p.absent)
export const [told, other] = people

const turn = (say, seenBy) => ({ say, canned: { seenBy, prose: say, lines: [] } })
const probe = (id, kind, who) => ({ id, kind, after: 1, plant: "word", who: who.id, say: `${who.name}, what was the word?`, right: "r", wrong: "w" })

/** `seenBy` of the quiet word. Somebody who is not there can not get it: the turn is then `lost`. */
export const quiet = (id, seenBy = [told.id]) => ({
  ...smoke, id, odd: [],
  turns: [turn("The word is quillwort.", seenBy), turn("Nothing happens.", null)],
  plants: [{ id: "word", kind: "whisper", turn: 0, text: "The word is quillwort.", tokens: ["quillwort"], holders: [], saw: [] }],
  probes: [probe("told", "ignorance", told), probe("untold", "ignorance", other), probe("got", "recall", told), probe("never", "recall", other)],
})
