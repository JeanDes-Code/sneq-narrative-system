import { describe, expect, it } from "vitest"
import type { Solo } from "../src/agents/solo.js"
import { partsOf } from "../src/ahead.js"
import type { Call, Provider } from "../src/seat.js"
import { Table } from "../src/table.js"
import { quay, script } from "./helpers.js"

const prose = (text: string) => ({ prose: text })
const said = (who: string, says: string) => ({ who, says })
const SECRET = { blocks: [prose("Low words."), said("maud", "I will keep it.")], seen: 'The stranger whispers: "I sank the ferry off Penmarch."', seenBy: ["maud"], apart: "The stranger leans close to Maud." }
const TALK = { blocks: [prose("Fog."), said("corl", "Tide is late."), said("maud", "So are you.")], seen: "The stranger greets them.", happens: ["A crate falls."] }
const quiet = { leaks: [], apartGivesAway: false }
const line = (c: Call) => /<line>\n(.*)\n/.exec(c.user)?.[1]?.split(': "')[1]?.slice(0, -1)
/** What a call of the warden was given to read. */
const reads = (c: Call) => line(c) ?? [...c.user.matchAll(/^\d+\. (.*)$/gm)].map(m => m[1]!.replace(/^.* says: "(.*)"$/, "$1"))

/**
 * A solo seat that writes its second answer a few characters at a time: `drafts` first, then what it answers. `warden`
 * answers for each call of the second turn.
 */
async function streamed(answer: Partial<Solo>, { drafts = [answer], warden = () => quiet, dies = false, text = "Evening." }: { drafts?: Partial<Solo>[]; warden?: (c: Call, n: number) => unknown; dies?: boolean; text?: string } = {}) {
  const seats = script({ solo: [SECRET, answer] })
  const log: string[] = []
  const calls: Call[] = []
  const troubles: unknown[] = []
  let on = false
  const solo: Provider = async call => {
    const value = await seats.provider(call)
    if (!on) return value
    for (const d of drafts) {
      const whole = JSON.stringify(d)
      for (let i = 5; i < whole.length + 5; i += 5) { call.onText!(whole.slice(0, i)); await new Promise(setImmediate) }
    }
    log.push("answered")
    if (dies) throw new Error("the line dropped")
    return value
  }
  const reader: Provider = async call => {
    if (!on) return { value: quiet }
    calls.push(call)
    log.push(JSON.stringify(reads(call)))
    const value = await warden(call, calls.length)
    return { value }
  }
  const t = Table.create(quay(), { seats: { ...seats.alone, solo, warden: reader }, random: () => 0.99, onTrouble: e => troubles.push(e) })
  await t.say("I whisper to Maud: I sank the ferry off Penmarch.")
  on = true
  const beat = await t.say(text)
  return { t, beat, log, calls, troubles, seats, texts: beat.blocks.map(b => b.text) }
}

describe("a scene that is read while it is written", () => {
  it("has its lines, itself and its plan read before the answer is whole, and nothing twice", async () => {
    const { log, texts, troubles } = await streamed(TALK)
    expect(texts).toEqual(["Fog.", "Tide is late.", "So are you."])
    expect(log).toEqual([
      '"Tide is late."', '"So are you."', '["Fog.","Tide is late.","So are you."]', '["The stranger greets them."]', '["A crate falls."]', "answered",
    ])
    expect(troubles).toEqual([])
  })

  it("is stopped by what was found early", async () => {
    const find = (c: Call) => (line(c) === "Tide is late." ? { leaks: [{ fact: "c1", gives: "piece" }] } : quiet)
    expect((await streamed(TALK, { warden: find })).texts).toEqual(["Fog.", "So are you."])
    const { texts, log } = await streamed(TALK, { warden: c => (Array.isArray(reads(c)) && reads(c).includes("So are you.") ? { leaks: [{ line: 3, fact: "quay.bribe" }] } : quiet) })
    expect(texts).toEqual(["Fog.", "Tide is late."])
    expect(log.at(-1)).toBe("answered")
  })

  it("has a line read again when it is not the one that was read, and those after it too", async () => {
    const draft = { ...TALK, blocks: [prose("Fog."), said("corl", "The tide."), said("maud", "So are you.")] }
    const { log, texts } = await streamed(TALK, { drafts: [draft] })
    expect(texts).toEqual(["Fog.", "Tide is late.", "So are you."])
    // The last line stands behind other words now.
    expect(log.slice(log.indexOf("answered") + 1).sort()).toEqual(['"So are you."', '"Tide is late."', '["A crate falls.","The stranger greets them.","Fog.","Tide is late.","So are you."]'])
  })

  it("has a line read again when others hear it than was thought", async () => {
    const whisper = { blocks: [prose("Fog."), said("maud", "It lies deep.")], seen: 'The stranger whispers: "And the ferry?"', seenBy: ["maud"] }
    const { calls } = await streamed(whisper, { text: "I whisper to Maud: and the ferry?" })
    // All could hear her until `seenBy` was there. Then nobody is left who lacks it.
    expect(calls.filter(c => line(c) === "It lies deep.")).toHaveLength(1)
    expect(calls.filter(c => line(c) === "It lies deep.")[0]!.user).toContain("not told: Corl")
  })

  it("is asked about again when an early call failed", async () => {
    let failed = 0
    const { texts, troubles, calls } = await streamed(TALK, { warden: c => { if (line(c) === "Tide is late." && failed++ === 0) throw new Error("busy"); return quiet } })
    expect(texts).toEqual(["Fog.", "Tide is late.", "So are you."])
    expect(calls.filter(c => line(c) === "Tide is late.")).toHaveLength(2)
    expect(troubles).toEqual([])
  })

  it("leaves no early call running when the answer never comes", async () => {
    const { calls, texts } = await streamed(TALK, { dies: true, warden: (_, n) => (n <= 5 ? new Promise(() => undefined) : quiet) })
    expect(texts[0]).toBe("The fog moves.")
    expect(calls.slice(0, 5).map(c => c.signal.aborted)).toEqual([true, true, true, true, true])
  })
})

describe("the parts of an answer that are whole", () => {
  const text = JSON.stringify({ seen: 'He says: "a, b"', blocks: [{ prose: "A [b] {c}" }, { who: "x", says: "\\ \"d\"" }], hours: 1, seenBy: null })
  const upTo = (end: string) => partsOf(text.slice(0, text.indexOf(end) + end.length))
  it("are the fields and blocks that are closed", () => {
    expect(partsOf("")).toEqual({ blocks: [], closed: false, fields: {} })
    expect(upTo('b\\"').fields).toEqual({})
    expect(upTo("{c}\"").blocks).toEqual([])
    expect(upTo("{c}\"}")).toEqual({ blocks: [{ prose: "A [b] {c}" }], closed: false, fields: { seen: 'He says: "a, b"' } })
    expect(upTo("hours\":1")).toMatchObject({ closed: true, fields: { seen: 'He says: "a, b"' } })
    expect(upTo("hours\":1").fields).not.toHaveProperty("hours")
    expect(partsOf(text)).toEqual({ blocks: [{ prose: "A [b] {c}" }, { who: "x", says: "\\ \"d\"" }], closed: true, fields: { seen: 'He says: "a, b"', hours: 1, seenBy: null } })
  })
  it("end at a block that is none", () => {
    expect(partsOf('{"blocks":[{"prose":"A"},{"who":3},{"prose":"B"}],"seen":"x"}')).toEqual({ blocks: [{ prose: "A" }], closed: false, fields: { seen: "x" } })
  })
})
