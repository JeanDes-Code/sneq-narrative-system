import { describe, expect, it } from "vitest"
import { directorPrompt } from "../src/agents/director.js"
import { plan, quay, table } from "./helpers.js"

const TIDE = "The tide is over the third step."
const lamp = quay().places[0]!.facts.find(f => f.id === "quay.lamp")!

describe("what presses", () => {
  it("is shown when it moves, kept for the place, and given back to the director", async () => {
    const { table: t, seats } = table({ director: [plan({ pressing: TIDE }), plan(), plan({ pressing: TIDE })] })
    await t.say("I wait.")
    expect(t.world.places["quay"]!.pressing).toBe(TIDE)
    expect(seats.of("narrator")[0]!.user).toContain(TIDE)
    expect(directorPrompt(t.world, "I wait.")).toContain(`<pressing>\n${TIDE}\n</pressing>`)
    await t.say("I wait.")
    await t.say("I wait.")
    expect(t.world.places["quay"]!.pressing).toBe(TIDE)
    expect(seats.of("narrator")[2]!.user).not.toContain(`<happened>\n- ${TIDE}`)
  })

  it("is asked for only once a scene has gone on with nothing that presses", async () => {
    const { table: t, seats } = table({ director: [plan(), plan(), plan({ pressing: TIDE }), plan()] })
    for (let i = 0; i < 4; i++) await t.say("I wait.")
    const asked = seats.of("director").map(c => c.user.includes("Nothing yet."))
    expect(asked).toEqual([false, false, true, false])
  })

  it("ends when the director says it is over", async () => {
    const { table: t } = table({ director: [plan({ pressing: TIDE }), plan({ pressing: "over", happens: ["The water is at the door."] })] })
    await t.say("I wait.")
    await t.say("I wait.")
    expect(t.world.places["quay"]!.pressing).toBeUndefined()
  })

  it("passes the walls of what happens", async () => {
    const { table: t, seats } = table({ director: [plan({ pressing: lamp.text }), plan({ pressing: lamp.text })] })
    await t.say("I wait.")
    expect(t.world.places["quay"]!.pressing).toBeUndefined()
    expect(seats.of("narrator")[0]!.user).not.toContain(lamp.text)
  })
})
