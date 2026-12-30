import { describe, expect, it } from "vitest"
import { plan, quay, table } from "./helpers.js"

const lamp = quay().places[0]!.facts.find(f => f.id === "quay.lamp")!
const SIGN = "The stranger and Corl agreed this morning that two taps mean trouble."
const tap = (what = SIGN, more: Parameters<typeof plan>[0] = {}) =>
  plan({ seen: "The stranger taps twice on a post.", shared: [{ who: "corl", what }], speakers: [{ who: "corl", does: "reacts", gives: [] }], ...more })

describe("what the player says they share with somebody", () => {
  it.each([false, true])("reaches that person in this turn, and nobody else (cast %s)", async cast => {
    const { table: t, seats } = table({ director: [tap()] }, {}, quay(), cast)
    await t.say("I tap twice. We agreed on that sign this morning.")
    expect(seats.of(cast ? "cast" : "actor")[0]!.user).toContain("from before: ")
    expect(seats.of(cast ? "cast" : "actor")[0]!.user).toContain("two taps mean trouble")
    const entry = t.world.entries.find(e => e.before)!
    expect(entry.heard).toEqual(["hero", "corl"])
    expect(t.world.people["corl"]!.stance).toBe(quay().places[0]!.people.find(p => p.id === "corl")!.stance)
  })

  it("is dropped when it says what that person can not know", async () => {
    const { table: t } = table({ director: [tap(lamp.text), tap(lamp.text)] })
    await t.say("We spoke of it.")
    expect(t.world.entries.some(e => e.before)).toBe(false)
  })

  it("is dropped when the warden stops it, and the person is asked without it", async () => {
    const { table: t, seats } = table({ director: [tap()], warden: [(c: { user: string }) => ({ leaks: [{ line: Number(new RegExp(`(\\d+)\\. ${SIGN.slice(0, 20)}`).exec(c.user)![1]), fact: "quay.lamp" }] })] })
    await t.say("I tap twice.")
    expect(t.world.entries.some(e => e.before)).toBe(false)
    expect(seats.of("actor").at(-1)!.user).not.toContain("two taps")
  })

  it("is not written twice", async () => {
    const { table: t } = table({ director: [tap(), tap()] })
    await t.say("I tap twice.")
    await t.say("I tap twice again.")
    expect(t.world.entries.filter(e => e.before)).toHaveLength(1)
  })
})
