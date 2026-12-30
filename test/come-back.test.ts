import { describe, expect, it } from "vitest"
import { plan, quay, table } from "./helpers.js"

const cue = (who: string) => ({ who, does: "answers" as const, gives: [] })
const move = (who: string, to: string | null) => ({ who, to, follows: false })
const SIGN = "I give Maud our sign: get out."
const LEAVES = plan({ happens: ["Maud slips away into the fog."], moves: [move("maud", null)] })

describe("somebody who left", () => {
  it("is shown to the director with how long ago, on what, and that they can come back", async () => {
    const t = table({ director: [LEAVES, plan(), plan()] })
    await t.table.say(SIGN)
    await t.table.say("I wait.")
    await t.table.say("Maud?")
    const [first, , third] = t.seats.of("director").map(c => c.user)
    expect(first).not.toContain("<left>")
    const left = /<left>\n([\s\S]*?)\n<\/left>/.exec(third!)![1]!.split("\n")
    expect(left).toHaveLength(2)
    expect(left[0]).toMatch(/come back|bring one back/i)
    expect(left[1]).toMatch(/^maud: 2 turns ago, for nowhere known, on: .*get out.*slips away into the fog/)
  })

  it("comes in by a move, speaks in that turn, hears it and nothing said while away", async () => {
    const t = table({ director: [LEAVES, plan({ seen: "The stranger says: \"Corl, the herring is under the cart.\"", speakers: [cue("corl")] }), plan({ seen: "The stranger says: \"Maud, come back.\"", moves: [move("maud", "quay")], speakers: [cue("maud")] }), plan()] }, {}, quay(), true)
    await t.table.say(SIGN)
    await t.table.say("Corl, the herring is under the cart.")
    const before = t.seats.of("cast").length
    await t.table.say("Maud, come back.")
    const scene = t.seats.of("cast")[before]!.user
    expect(t.troubles).toHaveLength(0)
    expect(t.table.world.people["maud"]!.place).toBe("quay")
    expect(t.table.world.people["maud"]!.left).toBeUndefined()
    expect(scene).toContain('<speaker id="maud">')
    expect(scene).toContain("come back")
    expect(scene).not.toContain("herring")
    expect(t.table.world.entries.filter(e => e.text.includes("come back")).at(-1)!.heard).toContain("maud")
    await t.table.say("Well.")
    expect(t.seats.of("director").at(-1)!.user).not.toContain("<left>")
  })

  it("is not moved in when they never left", async () => {
    const t = table({ director: [plan({ moves: [move("arno", "quay")] })] })
    await t.table.say("Arno!")
    expect(t.table.world.people["arno"]!.place).not.toBe("quay")
  })
})
