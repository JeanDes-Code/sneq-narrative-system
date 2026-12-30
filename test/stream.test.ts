import { describe, expect, it } from "vitest"
import type { Plan } from "../src/agents/director.js"
import type { Provider } from "../src/seat.js"
import { Table, type TableOptions } from "../src/table.js"
import type { Beat } from "../src/world.js"
import { plan, quay, script } from "./helpers.js"

const lamp = quay().places[0]!.facts.find(f => f.id === "quay.lamp")!
const both: Plan["speakers"] = [{ who: "maud", does: "answers", gives: [] }, { who: "corl", does: "answers", gives: [] }]
const prose = (text: string) => ({ prose: text })
const said = (who: string, says: string) => ({ who, says })
const SCENE = { blocks: [prose("The rope stops."), said("maud", "You again."), said("corl", "Leave it."), prose("A rope end drops."), said("maud", "No.")] }
const TEXTS = SCENE.blocks.map(b => ("prose" in b ? b.prose : b.says))

/** A cast seat that writes its answer a few characters at a time. `stop`: it dies when this text has been written. */
function streaming(replies: Parameters<typeof script>[0], { stop, hold }: { stop?: string; hold?: () => boolean } = {}, options: Partial<TableOptions> = {}) {
  const seats = script(replies)
  const handed: Beat["blocks"] = []
  const troubles: unknown[] = []
  const log: string[] = []
  const cast: Provider = async call => {
    const answer = await seats.provider(call)
    if (call.role !== "cast" || call.onText === undefined) return answer
    const text = JSON.stringify(answer.value)
    for (let i = 7; i < text.length + 7; i += 7) {
      const soFar = text.slice(0, i)
      call.onText(soFar)
      if (stop !== undefined && soFar.includes(stop)) throw new Error("the line dropped")
      await new Promise(setImmediate)
      // Waits for the table to hand over, while the answer is half written.
      if (hold !== undefined && soFar.includes("Leave it.")) for (let n = 0; n < 200 && !hold(); n++) await new Promise(setImmediate)
    }
    log.push("answered")
    return answer
  }
  const t = Table.create(quay(), { seats: { default: cast, cast }, random: () => 0.99, onTrouble: e => troubles.push(e), onBlock: b => { handed.push(b); log.push(b.text) }, ...options })
  return { t, seats, handed, troubles, log }
}
const texts = (blocks: Beat["blocks"]) => blocks.map(b => b.text)

describe("the blocks of a turn as they are written", () => {
  it("are handed over before the call has answered, and are the beat, in order", async () => {
    let handed: Beat["blocks"] = []
    const run = streaming({ director: [plan({ speakers: both })], cast: [SCENE] }, { hold: () => handed.length >= 3 })
    handed = run.handed
    const beat = await run.t.say("Evening.")
    expect(run.log.indexOf("Leave it.")).toBeLessThan(run.log.indexOf("answered"))
    expect(run.handed).toEqual(beat.blocks)
    expect(texts(beat.blocks)).toEqual(TEXTS)
    expect(run.t.world.entries.filter(e => e.kind === "said")).toHaveLength(3)
  })

  it("never hold what a wall stops", async () => {
    const run = streaming({ director: [plan({ speakers: both })], cast: [{ blocks: [prose("The rope stops."), prose(lamp.text), said("maud", "Hm."), said("corl", "Aye.")] }] })
    const beat = await run.t.say("Evening.")
    expect(texts(run.handed)).toEqual(["The rope stops.", "Hm.", "Aye."])
    expect(run.handed).toEqual(beat.blocks)
  })

  it("wait for the warden, and come from the run that is kept", async () => {
    const run = streaming({
      director: [plan({ speakers: both, happens: ["A crate falls."] })],
      cast: [{ blocks: [prose("Early."), said("maud", "Early line."), said("corl", "Aye.")] }, { blocks: [prose("Late."), said("maud", "Late line."), said("corl", "Aye.")] }],
      warden: [(c: { user: string }) => ({ leaks: [{ line: Number(/(\d+)\. A crate falls\./.exec(c.user)![1]), fact: "quay.lamp" }] })],
    })
    const beat = await run.t.say("Evening.")
    expect(run.seats.of("cast")).toHaveLength(2)
    expect(texts(run.handed)).toEqual(["Late.", "Late line.", "Aye."])
    expect(run.handed).toEqual(beat.blocks)
  })

  it("stand when the call dies midway, and what happened follows", async () => {
    const run = streaming({ director: [plan({ speakers: both, happens: ["A crate falls."] })], cast: [SCENE] }, { stop: "Leave it.\"}" })
    const beat = await run.t.say("Evening.")
    expect(texts(run.handed)).toEqual(["The rope stops.", "You again.", "Leave it.", "A crate falls."])
    expect(run.handed).toEqual(beat.blocks)
    expect(run.troubles).toHaveLength(1)
    expect(run.seats.of("cast")).toHaveLength(1)
    expect(run.seats.of("actor")).toHaveLength(0)
  })

  it("are not asked for again once one was shown", async () => {
    const run = streaming({ director: [plan({ speakers: both })], cast: [{ blocks: [prose("The rope stops."), said("nobody", "Hm."), said("maud", "No."), said("corl", "Aye.")] }] })
    const beat = await run.t.say("Evening.")
    expect(run.seats.of("cast")).toHaveLength(1)
    expect(texts(beat.blocks)).toEqual(["The rope stops.", "No.", "Aye."])
  })

  it("are all handed over at the end by a seat that does not stream", async () => {
    const seats = script({ director: [plan({ speakers: both })], cast: [SCENE] })
    const handed: Beat["blocks"] = []
    const t = Table.create(quay(), { seats: seats.together, random: () => 0.99, onBlock: b => handed.push(b) })
    const beat = await t.say("Evening.")
    expect(handed).toEqual(beat.blocks)
    expect(texts(handed)).toEqual(TEXTS)
  })

  it("change nothing when nobody asks for them", async () => {
    const seats = script({ director: [plan({ speakers: both })], cast: [SCENE] })
    const t = Table.create(quay(), { seats: seats.together, random: () => 0.99 })
    expect(texts((await t.say("Evening.")).blocks)).toEqual(TEXTS)
    expect(seats.of("cast")[0]!.onText).toBeUndefined()
  })
})
