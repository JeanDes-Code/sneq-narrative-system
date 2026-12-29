import { describe, expect, it } from "vitest"
import type { Plan } from "../src/agents/director.js"
import { castJob } from "../src/agents/cast.js"
import { found, HERO, knows } from "../src/world.js"
import { check, line, plan, quay, table } from "./helpers.js"

const bribe = quay().places[0]!.facts.find(f => f.id === "quay.bribe")!
const lamp = quay().places[0]!.facts.find(f => f.id === "quay.lamp")!
const both: Plan["speakers"] = [{ who: "maud", does: "answers", gives: [] }, { who: "corl", does: "dodges", gives: [] }]
const said = (who: string, says: string, more: { lying?: boolean; tells?: string[]; stance?: "warm" } = {}) => ({ who, says, ...more })
const prose = (text: string) => ({ prose: text })
const scene = { player: null, happened: [], clues: [], lines: [], stopsAt: null, arrives: false }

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
      cast: [{ blocks: [prose("The rope stops."), said("maud", "You again.", { stance: "warm" }), said("corl", "Leave it, Maud."), prose("A rope end drops."), said("maud", "I will not.")] }],
    }, {}, quay(), true)
    const beat = await t.say("Evening to you both.")
    expect(seats.of("cast")).toHaveLength(1)
    expect(seats.of("actor")).toHaveLength(0)
    expect(beat.blocks.map(b => b.text)).toEqual(["The rope stops.", "You again.", "Leave it, Maud.", "A rope end drops.", "I will not."])
    expect(seats.of("narrator")).toHaveLength(0)
    expect(t.world.entries.filter(e => e.kind === "said").map(e => e.by)).toEqual(["maud", "corl", "maud"])
    expect(t.world.names[HERO]).toContain("maud")
    expect(t.world.people["maud"]!.stance).toBe("warm")
  })

  it("are asked again when one with an order gets no line, and that one alone should the answer still leave them out", async () => {
    const half = { blocks: [prose("The rope stops."), said("maud", "You again.")] }
    const full = { blocks: [...half.blocks, said("corl", "Leave it, Maud.")] }
    const again = table({ director: [plan({ speakers: both })], cast: [half, full] }, {}, quay(), true)
    expect((await again.table.say("Evening.")).blocks.map(b => b.text)).toEqual(["The rope stops.", "You again.", "Leave it, Maud."])
    expect(again.seats.of("cast")).toHaveLength(2)
    expect(again.seats.of("actor")).toHaveLength(0)

    const alone = table({ director: [plan({ speakers: both })], cast: [half, half], actor: [line({ says: "Not my watch." })] }, {}, quay(), true)
    const beat = await alone.table.say("Evening.")
    expect(beat.blocks.map(b => b.text)).toEqual(["The rope stops.", "You again.", "Not my watch."])
    expect(alone.seats.of("actor").map(c => c.as)).toEqual(["corl"])
    expect(alone.seats.of("actor")[0]!.user).toContain("You again.")
  })

  it("write once what all have, and in a part what only one has, without the secret that one keeps", () => {
    const w = found(quay())
    w.entries.push({ turn: 0, time: 0, place: "quay", kind: "seen", by: null, text: "A gull drops a fish.", heard: [HERO, "maud", "corl"] })
    w.entries.push({ turn: 0, time: 0, place: "quay", kind: "said", by: HERO, text: "Keep this from him.", heard: [HERO, "maud"] })
    w.turn = 1
    const { job } = castJob(w, both, ["The stranger waits."], scene)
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
    const { job } = castJob(found(seed), [...both, { who: "hob", does: "reacts", gives: [] }], ["The stranger waits."], scene)
    expect(job.user.split(lamp.text)).toHaveLength(2)
    expect(job.user).toMatch(/<known-by who="maud, corl">\n- quay\.lamp: /)
  })

  it("lose a line that gives what only another one has, unless it was said by then", async () => {
    const stolen = "So the boy went to the green lamp at dawn, did he."
    const run = async (lines: ReturnType<typeof said>[]) => {
      const { table: t } = table({ director: [plan({ speakers: both })], cast: [{ blocks: [prose("Fog."), ...lines] }] }, {}, quay(), true)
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
      cast: [{ blocks: [prose("Fog."), said("maud", "Arno went to the green lamp at dawn.", { tells: ["quay.lamp"] }), said("corl", "Boys wander.")] }],
    }, {}, quay(), true)
    await t.say("Where is he?")
    expect(knows(t.world, HERO, "quay.lamp")).toBe(true)
    expect(knows(t.world, "corl", "quay.lamp")).toBe(true)
  })

  it("write a lone speaker's scene too, and leave somebody out of earshot their own call", async () => {
    const whisper = plan({ seen: "The stranger whispers.", seenBy: ["maud"], speakers: both })
    const { table: t, seats } = table({ director: [whisper, plan({ speakers: [both[0]!] }), plan()] }, {}, quay(), true)
    const beat = await t.say("I whisper: listen.")
    expect(seats.of("cast")[0]!.user).not.toContain('<speaker id="corl">')
    expect(seats.of("actor").map(c => c.as)).toEqual(["corl"])
    expect(beat.blocks.map(b => (b.kind === "line" ? `${b.by}: ${b.text}` : b.text))).toEqual(["The fog moves.", "maud: Hm.", "corl: Hm."])
    await t.say("And you?")
    expect(seats.of("cast")).toHaveLength(2)
    expect(seats.of("narrator")).toHaveLength(0)
    await t.say("I wait.")
    expect(seats.of("cast")).toHaveLength(2)
    expect(seats.of("narrator")).toHaveLength(1)
  })

  it("keep out of the prose what only a part holds, and the names that the hero lacks", async () => {
    const { table: t } = table({
      director: [plan({ speakers: both })],
      cast: [{ blocks: [prose("Maud coils the rope."), prose("She thinks how Arno went to the green lamp at dawn."), said("corl", "Hm."), said("maud", "Aye.")] }],
    }, {}, quay(), true)
    const beat = await t.say("Well?")
    expect(beat.blocks.filter(b => b.kind === "prose").map(b => b.text)).toEqual(["The dockhand coils the rope."])
  })

  it("still tell what happened when no prose is left", async () => {
    const { table: t } = table({
      director: [plan({ happens: ["A gull lands."], speakers: both })],
      cast: [{ blocks: [said("corl", "Hm."), said("maud", "Aye.")] }, { blocks: [said("corl", "Hm."), said("maud", "Aye.")] }],
    }, {}, quay(), true)
    const beat = await t.say("Well?")
    expect(beat.blocks.map(b => b.text)).toEqual(["A gull lands.", "Hm.", "Aye."])
  })

  it("ask again for the scene when the warden stops something that it was given", async () => {
    const stopped = "The watchman pats the silver he got for looking away."
    const { table: t, seats } = table({
      director: [plan({ happens: [stopped, "A gull lands."], speakers: both })],
      warden: [{ leaks: [{ line: 1, fact: "quay.bribe" }] }],
    }, {}, quay(), true)
    await t.say("I wait.")
    expect(seats.of("cast")).toHaveLength(2)
    expect(seats.of("cast")[1]!.user).not.toContain(stopped)
    expect(t.world.entries.filter(e => e.kind === "said")).toHaveLength(2)
  })

  it("have their scene after a roll", async () => {
    const tried = plan({ check: check({ wins: [] }) })
    const { table: t, seats } = table({ director: [tried] }, {}, quay(), true)
    await t.say("I lean on him.")
    await t.roll()
    expect(seats.of("cast")).toHaveLength(1)
    expect(seats.of("cast")[0]!.user).toContain("<happened>")
  })

  it("are asked one by one when the call fails for good", async () => {
    const down = () => { throw new Error("down") }
    const { table: t, seats, troubles } = table({ director: [plan({ speakers: both })], cast: [down] }, {}, quay(), true)
    await t.say("Hello.")
    expect(seats.of("actor").map(c => c.as)).toEqual(["maud", "corl"])
    expect(seats.of("narrator")).toHaveLength(1)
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
