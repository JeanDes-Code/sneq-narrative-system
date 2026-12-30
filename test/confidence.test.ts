import { describe, expect, it } from "vitest"
import { ACTOR_SYSTEM } from "../src/agents/actor.js"
import { directorPrompt } from "../src/agents/director.js"
import { replay } from "../src/table.js"
import { memoryLine } from "../src/view.js"
import { HERO, type Seed, type World } from "../src/world.js"
import { check, line, plan, quay, table } from "./helpers.js"

const MARK = "[in confidence, out of the others' hearing] "
const whisper = (more: Parameters<typeof plan>[0] = {}) => plan({
  seen: 'The stranger whispers to Maud: "I have the ledger."', seenBy: ["maud"], apart: "The stranger speaks low with the dockhand.",
  speakers: [{ who: "maud", does: "answers", gives: [] }], ...more,
})
const marked = (w: World, mind: string) => w.entries.filter(e => e.heard.includes(mind)).map(e => memoryLine(w, mind, e)).filter(l => l.startsWith(MARK))

describe("what was said in confidence", () => {
  it("is marked for the one taken aside and the hero, and for nobody else", async () => {
    const { table: t, seats } = table({
      director: [whisper(), plan({ seen: "The stranger asks them all.", speakers: [{ who: "maud", does: "answers", gives: [] }, { who: "corl", does: "answers", gives: [] }] })],
      actor: [line({ says: "Sewn in your coat?" })],
      chronicler: [{ facts: [{ text: "A ledger is in the coat.", about: [] }], claims: [], told: [], gained: [], lost: [] }],
    })
    await t.say("I whisper.")
    expect(seats.of("actor", "maud")[0]!.user).toContain("The others present do not hear this.")
    await t.say("So, what is new?")
    expect(marked(t.world, "maud")).toEqual([expect.stringContaining("I have the ledger"), expect.stringContaining("Sewn in your coat")])
    expect(marked(t.world, HERO)).toHaveLength(2)
    expect(marked(t.world, "corl")).toEqual([])
    const maud = seats.of("actor", "maud")[1]!.user
    expect(maud).toContain(`${MARK}You said: "Sewn in your coat?"`)
    expect(maud).toContain(`turn1.1: ${MARK}A ledger is in the coat.`)
    expect(seats.of("actor", "corl")[0]!.user).not.toContain(MARK)
    expect(directorPrompt(t.world, "Well?")).toContain(`${MARK}maud: "Sewn in your coat?"`)
    expect(seats.of("actor", "maud")[1]!.user).not.toContain("The others present do not hear this.")
    expect(ACTOR_SYSTEM).toContain("in confidence")
  })
  it("is not marked when all heard, or when an old save kept no line for those who stood by", async () => {
    const { table: t } = table({ director: [plan({ seen: "The stranger greets all.", speakers: [{ who: "maud", does: "answers", gives: [] }] }), whisper()] })
    await t.say("Hello.")
    expect(marked(t.world, "maud")).toEqual([])
    await t.say("I whisper.")
    const { seed, events } = t.save
    expect(marked(replay(seed, events), "maud")).toHaveLength(2)
    expect(marked(replay(seed, events.filter(e => !(e.k === "entry" && e.entry.apart))), "maud")).toEqual([])
  })
  it("covers what a private roll drew out", async () => {
    const { table: t, seats } = table({
      director: [plan({ seenBy: ["corl"], apart: "The stranger leans on the watchman.", check: check({ on: "corl" }) })],
    })
    await t.say("Quietly, I lean on him.")
    await t.roll()
    expect(seats.of("actor", "corl")[0]!.user).toContain("The others present do not hear this.")
    expect(marked(t.world, "corl")).toContainEqual(expect.stringContaining("You said:"))
    expect(t.world.entries.filter(e => e.apart && e.turn === 2)).toEqual([expect.objectContaining({ heard: ["maud"] })])
  })
  it("is marked in a French story", async () => {
    const seed: Seed = { ...quay(), language: "French" }
    const { table: t, seats } = table({
      director: [whisper({ seen: "L'inconnu souffle à Maud : « J'ai le registre. »", apart: "L'inconnu parle bas avec la docker." }), plan({ speakers: [{ who: "maud", does: "answers", gives: [] }] })],
      actor: [line({ says: "Dans ton manteau ?" })],
    }, {}, seed)
    await t.say("Je lui souffle : « J'ai le registre. »")
    await t.say("Alors ?")
    expect(seats.of("actor", "maud")[1]!.user).toContain(`${MARK}You said: "Dans ton manteau ?"`)
  })
})
