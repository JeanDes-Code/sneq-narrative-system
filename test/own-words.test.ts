import { describe, expect, it } from "vitest"
import { soloPrompt } from "../src/agents/solo.js"
import { replay } from "../src/table.js"
import { mindView } from "../src/view.js"
import type { Seed } from "../src/world.js"
import { line, plan, quay, table } from "./helpers.js"

const QUOTE = "cook to a bishop once. eleven years"
const ACCOUNT = "The stranger tells Maud that he was cook to a bishop once, for eleven years."
const nothing = { facts: [], claims: [], told: [], gained: [], lost: [] }
const answers = (seen: string) => plan({ seen, speakers: [{ who: "maud", does: "answers", gives: [] }] })

/** The hero tells something of themselves, then enough is said for it to leave what a mind remembers on its own. */
async function long(first = plan({ seen: ACCOUNT }), self: string[] = [QUOTE], seed: Seed = quay()) {
  const filler = Array.from({ length: 80 }, (_, i) => i)
  const made = table({
    director: [first, ...filler.map(i => answers(`The stranger remarks on the tide, number ${i}.`))],
    actor: filler.map(i => line({ says: `The water is high against the stones tonight, as it was on the ${i}th, and the gulls will not leave the ropes alone.` })),
    chronicler: [{ ...nothing, self }],
  }, {}, seed)
  await made.table.say(`I tell them all, I was ${QUOTE}. he only ate soup`)
  for (const i of filler) await made.table.say(`Mind the tide, number ${i}.`)
  return made
}
const has = (t: { world: Parameters<typeof mindView>[0] }, mind: string, cue: string) => mindView(t.world, mind, cue).memories.filter(e => e.text.includes("bishop"))

describe("what the player has said of themselves", () => {
  it("is there for who heard it, however other the words that contradict it", async () => {
    const { table: t } = await long()
    expect(has(t, "maud", "The tide is turning.")).toEqual([])
    expect(has(t, "maud", "You know I've only ever mended pumps, never another job, have I?")).toEqual([expect.objectContaining({ text: QUOTE, turn: 1 })])
    const { seed, events } = t.save
    expect(has({ world: replay(seed, events) }, "maud", "Have I ever held a job but this?")).toHaveLength(1)
  })
  it("stays with those who heard it", async () => {
    const { table: t } = await long(plan({ seen: ACCOUNT, seenBy: ["maud"], apart: "The stranger speaks low with the dockhand." }))
    expect(has(t, "maud", "I never had another job.")).toHaveLength(1)
    expect(has(t, "corl", "I never had another job.")).toEqual([])
  })
  it("is the whole line of the hero when the piece copied out is not in what was heard", async () => {
    const { table: t } = await long(undefined, ["he only ate soup"])
    expect(has(t, "maud", "I never had another job.").map(e => e.text)).toEqual([ACCOUNT])
  })
  it("is looked for on every turn in a language whose words for oneself code does not have", async () => {
    const { table: t } = await long(undefined, [QUOTE], { ...quay(), language: "German" })
    expect(has(t, "maud", "Die Flut kommt.")).toHaveLength(1)
  })
  it("is in the prompt of the one call too, once, with whose it is", async () => {
    const { table: t } = await long(plan({ seen: ACCOUNT, seenBy: ["maud", "corl"] }))
    const line = (w: typeof t.world, cue: string) => soloPrompt(w, cue).split("\n").filter(l => l.includes("bishop"))
    expect(line(t.world, "I never had another job.")).toEqual([expect.stringMatching(/: "cook to a bishop once\. eleven years"$/)])
    // Somebody who came later has no part of it.
    const w = t.world
    w.people["corl"] = { ...w.people["corl"]!, id: "new", name: "Osric", place: w.here }
    expect(line({ ...w, people: { maud: w.people["maud"]!, new: w.people["corl"]! } }, "I never had another job.")).toEqual([expect.stringContaining("(only maud)")])
  })
  it("does not stand beside its own line in that prompt", async () => {
    const { table: t } = await long(plan({ seen: ACCOUNT, seenBy: ["maud"], apart: "The stranger speaks low with the dockhand." }))
    const line = (cue: string) => soloPrompt(t.world, cue).split("\n").filter(l => l.includes("bishop"))
    expect(line("Maud, I never had another job.")).toHaveLength(1)
    expect(line("Corl, I never had another job.")).toEqual([])
  })
  it("asks nothing of a save that never noted it", async () => {
    const { table: t } = await long(undefined, [])
    expect(has(t, "maud", "I never had another job.")).toEqual([])
  })
})
