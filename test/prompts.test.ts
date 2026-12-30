import { describe, expect, it } from "vitest"
import { ACTOR_SYSTEM } from "../src/agents/actor.js"
import { directorSystem } from "../src/agents/director.js"
import { twoDice } from "../src/rules.js"
import { plan, table } from "./helpers.js"

describe("the rules of the seats", () => {
  it("has the director keep evasions for those with something to hide, and the player's own details standing", () => {
    const system = directorSystem(twoDice)
    expect(system).toContain("only for what that very person keeps back")
    expect(system).toContain("that person puts it right")
    expect(system).toContain("their own past stands")
  })

  it("has the director let the world move and people answer", () => {
    const system = directorSystem(twoDice)
    expect(system).toContain("goes on by itself when time passes")
    expect(system).toContain('A question near it gets "answers"')
    expect(system).toContain("gets its answer in this turn, from the one asked")
  })

  it("has a lone actor drop its tics", () => expect(ACTOR_SYSTEM).toContain("Do not start as you started before"))

  it("has an actor stay with its lies", () => expect(ACTOR_SYSTEM).toContain('"(you lied)"'))

  it.each([false, true])("has the narrator not say the act back (lines last: %s)", async linesLast => {
    const { table: t, seats } = table({ director: [plan({ speakers: [{ who: "maud", does: "answers", gives: [] }] })] }, { linesLast })
    await t.say("I ask.")
    expect(seats.of("narrator")[0]!.system).toContain("Never say the player's act or words back to them")
  })
})
