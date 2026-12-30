import { describe, expect, it } from "vitest"
import type { Provider, Role } from "../src/seat.js"
import { Table, type TableOptions } from "../src/table.js"
import { found, type Beat, type Pending, type Seed } from "../src/world.js"
import { check, line, plan, quay, script } from "./helpers.js"

const wait = (ms: number) => new Promise(done => setTimeout(done, ms))
const prose = (...p: string[]) => ({ blocks: p.map(text => ({ prose: text, line: null })) })
const asks = (...who: string[]) => plan({ speakers: who.map(w => ({ who: w, does: "answers" as const, gives: [] })) })

/** Seats that take their time, and write down when each call began and ended. */
function slow(replies: Parameters<typeof script>[0] = {}, ms: Partial<Record<Role, number>> = { actor: 30, narrator: 30 }) {
  const seats = script(replies)
  const log: string[] = []
  const provider: Provider = async call => {
    log.push(`${call.role} in`)
    await wait(ms[call.role] ?? 0)
    log.push(`${call.role} out`)
    return seats.provider(call)
  }
  return { seats, log, provider }
}
function beside(replies: Parameters<typeof script>[0] = {}, options: Partial<TableOptions> = {}, ms?: Partial<Record<Role, number>>, seed: Seed = quay()) {
  const s = slow(replies, ms)
  const troubles: unknown[] = []
  const table = Table.create(seed, { seats: s.provider, random: () => 0.99, linesLast: true, onTrouble: e => troubles.push(e), ...options })
  return { ...s, table, troubles }
}
/** Whether the narrator was asked while an actor was still at work. */
const overlaps = (log: string[]) => log.indexOf("narrator in") >= 0 && log.indexOf("narrator in") < log.indexOf("actor out")
const texts = (b: Beat) => b.blocks.map(x => x.text)

describe("with the lines last, the narrator works beside the actors", () => {
  it("starts before they have answered", async () => {
    const { table: t, log } = beside({ director: [asks("maud", "corl")] })
    await t.say("Well?")
    expect(overlaps(log)).toBe(true)
  })

  it("waits for them as before without linesLast", async () => {
    const { table: t, log, seats } = beside({ director: [asks("maud")] }, { linesLast: false })
    await t.say("Well?")
    expect(overlaps(log)).toBe(false)
    expect(seats.of("narrator")[0]!.user).toContain('"Hm."')
    expect(seats.of("actor")[0]!.user).not.toContain("right after your name")
  })

  it("is told who is about to speak, and no words", async () => {
    const { table: t, seats } = beside({ director: [asks("maud", "corl")] })
    await t.say("Well?")
    const [narrator] = seats.of("narrator")
    expect(narrator!.user).not.toContain("<lines>")
    expect(narrator!.user).not.toContain("Hm.")
    expect(narrator!.user).toMatch(/<about-to-speak>\n- [^\n]+\n- the tall watchman\n<\/about-to-speak>/)
    expect(narrator!.system).not.toContain("<lines>")
    expect(narrator!.system).toContain("Never say that anybody stays silent")
    expect(seats.of("actor")[0]!.user).toContain("right after your name")
  })

  it("shows what an actor does in a block of its own, before their line", async () => {
    const { table: t } = beside({
      director: [asks("corl", "maud")], narrator: [prose("Fog.")],
      actor: [line({ says: "No.", does: "Spits over the rail." }), line({ says: null, does: "wipes the same glass again" })],
    })
    const beat = await t.say("Well?")
    expect(texts(beat).slice(0, 3)).toEqual(["Fog.", "The tall watchman spits over the rail.", "No."])
    expect(texts(beat)[3]).toMatch(/^\p{Lu}.* wipes the same glass again\.$/u)
    expect(beat.blocks.map(b => b.kind)).toEqual(["prose", "prose", "line", "prose"])
  })

  it("does the same in French", async () => {
    const seed = quay()
    seed.language = "French"
    seed.places[0]!.people.find(p => p.id === "corl")!.called = "le grand guetteur"
    const { table: t } = beside({ director: [asks("corl")], narrator: [prose("Brume.")], actor: [line({ says: "Non.", does: "Essuie ses lunettes…" })] }, {}, {}, seed)
    expect(texts(await t.say("Alors ?"))).toEqual(["Brume.", "Le grand guetteur essuie ses lunettes…", "Non."])
  })

  it("starts over on the clean lines when the warden stops one, and pays for what it drops", async () => {
    const gull = "The watchman pats the silver he got for looking away."
    const billed: string[] = []
    const { table: t, seats, log } = beside({
      director: [plan({ happens: [gull], speakers: asks("maud").speakers })], warden: [{ leaks: [{ line: 1, fact: "quay.bribe" }] }],
      narrator: [prose("He counts his silver."), prose("Fog.")],
    }, { onCall: c => billed.push(c.role) }, { actor: 20, narrator: 40 })
    const beat = await t.say("I wait.")
    expect(seats.of("narrator")).toHaveLength(2)
    expect(seats.of("narrator")[1]!.user).not.toContain("silver he got")
    expect(billed.filter(r => r === "narrator")).toHaveLength(2)
    expect(JSON.stringify([beat, t.world.beats])).not.toContain("counts his silver")
    expect(log.lastIndexOf("narrator in")).toBeLessThan(log.lastIndexOf("actor out"))
  })

  it("keeps its answer when the warden stops a line it never had", async () => {
    const { table: t, seats } = beside({
      director: [plan({ check: check({ boon: "Corl shows the silver he got." }) })], warden: [{ leaks: [{ line: 7, fact: "quay.bribe" }] }],
    })
    await t.say("I lean on him.")
    expect(seats.of("narrator")).toHaveLength(1)
  })

  it("takes a bet the seal refuses for a line that was stopped", async () => {
    const seed = quay()
    const secret = seed.places.flatMap(p => p.facts).find(f => f.id === "quay.bribe")!.text
    const { table: t, seats, troubles } = beside({ director: [plan({ items: { gained: [secret], lost: [] } })] })
    await t.say("I take it.")
    expect(seats.of("narrator")).toHaveLength(1)
    expect(seats.of("narrator")[0]!.user).not.toContain(secret)
    expect(t.world.hero.items).not.toContain(secret)
    expect(t.world.turn).toBe(1)
    expect(troubles).toEqual([])
  })

  it("keeps the turn when the narrator fails, with what was done and said", async () => {
    const { table: t, troubles } = beside({
      director: [plan({ happens: ["A gull lands."], speakers: asks("corl").speakers })],
      narrator: [() => { throw new Error("offline") }], actor: [line({ says: "No.", does: "shrugs" })],
    })
    expect(texts(await t.say("Well?"))).toEqual(["A gull lands.", "The tall watchman shrugs.", "No."])
    expect(troubles).toMatchObject([{ role: "narrator" }])
  })

  it("keeps the turn when an actor fails", async () => {
    const { table: t, troubles } = beside({ director: [asks("corl")], actor: [() => { throw new Error("offline") }], narrator: [prose("Fog.")] })
    expect(texts(await t.say("Well?"))).toEqual(["Fog."])
    expect(troubles).toMatchObject([{ role: "actor" }])
  })

  it("waits for the narrator of a turn that is thrown away", async () => {
    const billed: string[] = []
    const { table: t } = beside({ director: [asks("maud")] }, { onCall: c => { billed.push(c.role); if (c.role === "warden" || c.role === "actor") throw new Error("the host failed") } }, { actor: 0, narrator: 20 })
    await expect(t.say("I wait.")).rejects.toThrow("the host failed")
    expect(billed).toContain("narrator")
  })

  it("works beside them on a roll", async () => {
    const world = found(quay())
    world.pending = { kind: "check", ...check(), stakes: { won: "He gives.", lost: "He shuts.", cost: "", boon: "" }, seenBy: null } as Pending
    const s = slow()
    const beat = await Table.over(world, { seats: s.provider, random: () => 0.99, linesLast: true }).roll()
    expect(overlaps(s.log)).toBe(true)
    expect(beat.clues.length).toBeGreaterThan(0)
  })

  it("works beside those met on arrival, after the new place is there", async () => {
    const { table: t, log, seats } = beside({ director: [plan({ travel: { to: "inn", somewhereNew: null, then: null }, speakers: asks("ysolde").speakers })] })
    await t.say("I go to the inn.")
    expect(overlaps(log)).toBe(true)
    expect(seats.of("narrator")[0]!.user).toContain("<arrival>")
  })
})
