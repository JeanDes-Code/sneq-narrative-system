import { describe, expect, it } from "vitest"
import type { Plan } from "../src/agents/director.js"
import { castJob } from "../src/agents/cast.js"
import { found, HERO, knows } from "../src/world.js"
import { line, plan, quay, table } from "./helpers.js"

const bribe = quay().places[0]!.facts.find(f => f.id === "quay.bribe")!
const lamp = quay().places[0]!.facts.find(f => f.id === "quay.lamp")!
const both: Plan["speakers"] = [{ who: "maud", does: "answers", gives: [] }, { who: "corl", does: "dodges", gives: [] }]
const said = (who: string, says: string, more: Parameters<typeof line>[0] = {}) => ({ who, ...line({ says, ...more }) })

/** The quay with a third one, who has nothing of their own. */
function three() {
  const seed = quay()
  seed.places[0]!.people.push({ id: "hob", name: "Hob", called: "the porter", look: "A porter.", voice: "Loud.", wants: "Ale.", fears: "Rain.", stance: "neutral", knows: [], covers: {} })
  return seed
}
const part = (user: string, id: string) => new RegExp(`<speaker id="${id}">\\n[\\s\\S]*?\\n</speaker>`).exec(user)![0]

describe("those who speak together", () => {
  it("have their lines from one call, in the order it gives them, and each hears them", async () => {
    const { table: t, seats } = table({
      director: [plan({ speakers: both })],
      cast: [{ lines: [said("maud", "You again.", { stance: "warm" }), said("corl", "Leave it, Maud."), said("maud", "I will not.")] }],
    }, {}, quay(), true)
    const beat = await t.say("Evening to you both.")
    expect(seats.of("cast")).toHaveLength(1)
    expect(seats.of("actor")).toHaveLength(0)
    expect(beat.blocks.flatMap(b => (b.kind === "line" ? [b.text] : []))).toEqual(["You again.", "Leave it, Maud.", "I will not."])
    expect(t.world.entries.filter(e => e.kind === "said").map(e => e.by)).toEqual(["maud", "corl", "maud"])
    expect(t.world.names[HERO]).toContain("maud")
    expect(t.world.people["maud"]!.stance).toBe("warm")
  })

  it("write once what all have, and in a part what only one has, without the secret that one keeps", () => {
    const w = found(quay())
    w.entries.push({ turn: 0, time: 0, place: "quay", kind: "seen", by: null, text: "A gull drops a fish.", heard: [HERO, "maud", "corl"] })
    w.entries.push({ turn: 0, time: 0, place: "quay", kind: "said", by: HERO, text: "Keep this from him.", heard: [HERO, "maud"] })
    w.turn = 1
    const { job } = castJob(w, both, ["The stranger waits."])
    expect(job.user.split("A gull drops a fish.")).toHaveLength(2)
    expect(part(job.user, "maud")).toContain(lamp.text)
    expect(part(job.user, "maud")).toContain("Keep this from him.")
    expect(part(job.user, "corl")).not.toMatch(/Keep this from him|went to the green lamp/)
    expect(part(job.user, "corl")).toContain("Yawns and looks at the water")
    for (const tell of [bribe.text, ...bribe.tells]) expect(job.user).not.toContain(tell)
  })

  it("write once what two of three have, and say who", () => {
    const seed = three()
    seed.places[0]!.people.find(p => p.id === "corl")!.knows.push("quay.lamp")
    const { job } = castJob(found(seed), [...both, { who: "hob", does: "reacts", gives: [] }], ["The stranger waits."])
    expect(job.user.split(lamp.text)).toHaveLength(2)
    expect(job.user).toMatch(/<known-by who="maud, corl">\n- quay\.lamp: /)
  })

  it("lose a line that gives what only another one has, unless it was said by then", async () => {
    const stolen = "So the boy went to the green lamp at dawn, did he."
    const run = async (lines: ReturnType<typeof said>[]) => {
      const { table: t } = table({ director: [plan({ speakers: both })], cast: [{ lines }] }, {}, quay(), true)
      await t.say("What news?")
      return t.world.entries.filter(e => e.kind === "said").map(e => e.text)
    }
    expect(await run([said("corl", stolen), said("maud", "Hm.")])).toEqual(["Hm."])
    const told = said("maud", "Arno went to the green lamp at dawn.", { tells: ["quay.lamp"] })
    expect(await run([told, said("corl", stolen)])).toEqual([told.says, stolen])
  })

  it("give what the director had them give", async () => {
    const { table: t } = table({
      director: [plan({ speakers: [{ who: "maud", does: "gives", gives: ["quay.lamp"] }, both[1]!] })],
      cast: [{ lines: [said("maud", "Arno went to the green lamp at dawn.", { tells: ["quay.lamp"] }), said("corl", "Boys wander.")] }],
    }, {}, quay(), true)
    await t.say("Where is he?")
    expect(knows(t.world, HERO, "quay.lamp")).toBe(true)
    expect(knows(t.world, "corl", "quay.lamp")).toBe(true)
  })

  it("leave out somebody out of earshot, and a lone speaker, who get their own call", async () => {
    const whisper = plan({ seen: "The stranger whispers.", seenBy: ["maud", "hob"], speakers: [...both, { who: "hob", does: "reacts", gives: [] }] })
    const { table: t, seats } = table({ director: [whisper, plan({ speakers: [both[0]!] })] }, {}, three(), true)
    await t.say("I whisper: listen.")
    expect(seats.of("cast")).toHaveLength(1)
    expect(seats.of("cast")[0]!.user).not.toContain('<speaker id="corl">')
    expect(seats.of("actor").map(c => c.as)).toEqual(["corl"])
    await t.say("And you?")
    expect(seats.of("cast")).toHaveLength(1)
    expect(seats.of("actor").map(c => c.as)).toEqual(["corl", "maud"])
  })

  it("are asked one by one when the call fails for good", async () => {
    const down = () => { throw new Error("down") }
    const { table: t, seats, troubles } = table({ director: [plan({ speakers: both })], cast: [down] }, {}, quay(), true)
    await t.say("Hello.")
    expect(seats.of("actor").map(c => c.as)).toEqual(["maud", "corl"])
    expect(troubles).toHaveLength(1)
  })

  it("are four at most with their seat, and two without it", async () => {
    const speakers: Plan["speakers"] = [...both, { who: "hob", does: "reacts", gives: [] }]
    const without = table({ director: [plan({ speakers }), plan({ speakers: both })] }, {}, three())
    await without.table.say("Hello.")
    expect(without.seats.of("director")[0]!.system).toContain("2 at most")
    expect(without.seats.of("director")[1]!.user).toContain("2 speakers at most")
    expect(without.seats.of("cast")).toHaveLength(0)

    const withit = table({ director: [plan({ speakers })] }, {}, three(), true)
    await withit.table.say("Hello.")
    expect(withit.seats.of("director")[0]!.system).toContain("4 at most")
    expect(withit.seats.of("director")).toHaveLength(1)
    expect(withit.seats.of("cast")[0]!.user).toContain('<speaker id="hob">')
  })
})
