import { describe, expect, it } from "vitest"
import { directorPrompt } from "../src/agents/director.js"
import { plan, quay, table } from "./helpers.js"

const TIDE = "The tide is over the third step."
const HIGHER = "The tide is over the fourth step."

describe("what presses does not nag", () => {
  it("tells a further step only after three turns, or once time has passed", async () => {
    const { table: t, seats } = table({ director: [plan({ pressing: TIDE }), plan({ pressing: HIGHER }), plan({ pressing: HIGHER }), plan({ pressing: HIGHER })] })
    await t.say("I hum.")
    await t.say("I hum.")
    expect(t.world.places["quay"]!.pressing).toBe(TIDE)
    expect(seats.of("narrator")[1]!.user).not.toContain(HIGHER)
    await t.say("I hum.")
    await t.say("I hum.")
    expect(t.world.places["quay"]!.pressing).toBe(HIGHER)

    const later = table({ director: [plan({ pressing: TIDE }), plan({ pressing: HIGHER, hours: 2 })] })
    await later.table.say("I hum.")
    await later.table.say("I sleep.")
    expect(later.table.world.places["quay"]!.pressing).toBe(HIGHER)
  })

  it("has the director settle what was passed over", async () => {
    const { table: t, seats } = table({ director: [plan({ pressing: TIDE }), plan(), plan(), plan()] })
    for (let i = 0; i < 4; i++) await t.say("I hum.")
    expect(seats.of("director").map(c => c.user.includes("Passed over"))).toEqual([false, false, false, true])
  })

  it("asks for nothing new right after one is over", async () => {
    const { table: t } = table({ director: [plan({ pressing: TIDE }), plan(), plan({ pressing: "over" })] })
    for (let i = 0; i < 3; i++) await t.say("I hum.")
    expect(directorPrompt(t.world, "I hum.")).not.toContain("<pressing>")
    for (let i = 0; i < 4; i++) await t.say("I hum.")
    expect(directorPrompt(t.world, "I hum.")).toContain("Nothing yet.")
  })

  it("tells the scene not to ask it again, from the turn after it was told", async () => {
    const { table: t, seats } = table({ director: [plan({ pressing: TIDE, speakers: [{ who: "maud", does: "answers", gives: [] }] }), plan({ speakers: [{ who: "maud", does: "answers", gives: [] }] })] }, {}, quay(), true)
    await t.say("I hum.")
    await t.say("I hum.")
    expect(seats.of("cast").map(c => c.user.includes(`<passed-over>${TIDE}`))).toEqual([false, true])
  })
})
