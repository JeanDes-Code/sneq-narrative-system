import { describe, expect, it } from "vitest"
import { line, plan, quay, table } from "./helpers.js"

const cue = (who: string) => ({ who, does: "answers" as const, gives: [] })
const WHISPER = 'I whisper to her: "I ran away from a circus."'
const SEEN = `The stranger says: "I ran away from a circus."`
const both = (...ids: string[]) => plan({ speakers: ids.map(cue) })
const ids = (user: string) => [...user.matchAll(/^<speaker id="([^"]+)">$/gm)].map(m => m[1])
/** Maud is told something that Corl sees her told and does not hear; then `say` to these speakers. */
async function after(say: string, speakers: string[], noted: boolean = false) {
  const facts = noted ? [{ facts: [{ text: "Sabine grew up among acrobats.", about: [] }], claims: [], told: [], gained: [], lost: [] }] : []
  const t = table({ director: [plan({ seen: SEEN, seenBy: ["maud"], speakers: [cue("maud")] }), both(...speakers)], actor: [line()], chronicler: facts }, {}, quay(), true)
  await t.table.say(WHISPER)
  const first = t.seats.of("cast").length
  await t.table.say(say)
  return { ...t, scene: t.seats.of("cast")[first]!.user, actors: t.seats.of("actor") }
}

describe("a confidence of one and a scene of several", () => {
  it.each([["in words", false], ["as a noted fact", true]])("is in no prompt that also writes somebody who lacks it: %s", async (_, noted) => {
    const { scene, actors } = await after("What did I do before I came here?", ["corl", "maud"], noted)
    expect(ids(scene)).toEqual(["corl", "maud"])
    expect(scene).not.toMatch(/circus|acrobats/)
    expect(actors).toHaveLength(0)
  })
  it.each([
    ["names that one, who speaks second", "Maud, what did I tell you?", ["corl", "maud"]],
    ["names that one and says something else", "Maud, what a night, eh?", ["corl", "maud"]],
    ["names nobody and that one speaks first", "What a night.", ["maud", "corl"]],
    ["asks everybody but looks back at it", "Do you all remember what I told you by the boiler?", ["maud", "corl"]],
  ])("is kept by the one addressed, in the one scene, when the player %s", async (_, say, speakers) => {
    const { scene, actors } = await after(say, speakers)
    expect(ids(scene)).toEqual(speakers)
    expect(scene).toContain("circus")
    expect(actors).toHaveLength(0)
  })
  it.each([
    ["names another, though that one speaks first", "Corl, what a night.", ["maud", "corl"]],
    ["asks everybody", "So what do you all think I did before?", ["maud", "corl"]],
    ["asks everybody in French", "Vous tous, vous croyez que je faisais quoi avant ?", ["maud", "corl"]],
  ])("stays out, with everybody in the scene, when the player %s", async (_, say, speakers) => {
    const { scene, actors } = await after(say, speakers)
    expect(ids(scene)).toEqual(speakers)
    expect(scene).not.toContain("circus")
    expect(actors).toHaveLength(0)
  })
  it("changes nothing when all who speak have it", async () => {
    const t = table({ director: [plan({ seen: SEEN, speakers: [cue("maud"), cue("corl")] }), both("maud", "corl")] }, {}, quay(), true)
    await t.table.say("I ran away from a circus.")
    await t.table.say("What did I tell you?")
    expect(ids(t.seats.of("cast")[1]!.user)).toEqual(["maud", "corl"])
    expect(t.seats.of("cast")[1]!.user).toContain("circus")
  })
})
