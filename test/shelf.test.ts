import { describe, expect, it } from "vitest"
import { z } from "zod"
import type Anthropic from "@anthropic-ai/sdk"
import { soloParts } from "../src/agents/solo.js"
import { twoDice } from "../src/rules.js"
import type { Call, Provider } from "../src/seat.js"
import { anthropic } from "../src/providers/anthropic.js"
import { emptyShelf, shelve, type Shelf } from "../src/shelf.js"
import { Table } from "../src/table.js"
import { HERO, type Entry, type World } from "../src/world.js"
import { quay, script, table } from "./helpers.js"

const FOOT = "The people."
/** Puts these ids on a shelf, each with its own text. */
const put = (shelf: Shelf, ids: string[], { head = "H", foot = FOOT, sure = true, now = (id: string): string | null => `line ${id}` } = {}) =>
  shelve(shelf, head, foot, ids.map(id => ({ id, text: now(id)!, sure })), now, lines => lines.map(l => l.text).join("\n"))
const texts = (shelf: Shelf): string => shelf.parts.map(p => p.text).join("\n")

describe("the shelf", () => {
  it("leaves a line that is still wanted where it is, and puts new ones after it", () => {
    const shelf = emptyShelf()
    put(shelf, ["a", "c"])
    put(shelf, ["a", "b", "c"], { foot: "Somebody came." })
    expect(texts(shelf)).toBe("line a\nline c\nline b")
  })
  it("keeps a line nobody asks for, until there are too many of them", () => {
    const shelf = emptyShelf()
    const now = (id: string): string => id.repeat(5000)
    put(shelf, ["a", "b", "c"], { now })
    expect(put(shelf, ["c"], { now })).toEqual(new Set(["a", "b", "c"]))
    put(shelf, ["c", "d"], { now, foot: "x" })
    expect(put(shelf, ["d"], { now, foot: "y" })).toEqual(new Set(["d"]))
  })
  it("drops at once a line that is not true any more, wanted or not, and keeps what stands before it", () => {
    const shelf = emptyShelf()
    put(shelf, ["a"])
    put(shelf, ["a", "b"], { foot: "1" })
    put(shelf, ["a", "b", "c"], { foot: "2" })
    expect(put(shelf, ["a", "c"], { now: id => (id === "b" ? null : `line ${id}`) })).toEqual(new Set(["a", "c"]))
    expect(shelf.parts.map(p => p.text)).toEqual(["line a", "line c"])
    put(shelf, ["a", "c"], { now: id => `new ${id}` })
    expect(texts(shelf)).toBe("new a\nnew c")
  })
  it("gives no place to a line that comes up once", () => {
    const shelf = emptyShelf()
    put(shelf, ["a"])
    expect(put(shelf, ["a", "b"], { sure: false, foot: "1" }).has("b")).toBe(false)
    expect(put(shelf, ["a", "b"], { sure: false, foot: "2" }).has("b")).toBe(true)
  })
  it("lets new lines wait while the foot would have to be written again for little", () => {
    const shelf = emptyShelf()
    const foot = "x".repeat(20)
    put(shelf, ["a"], { foot })
    expect(["b", "bc", "bcd", "bcde"].map(ids => put(shelf, ["a", ...ids], { foot }).size)).toEqual([1, 1, 1, 5])
  })
  it("puts last what may soon read otherwise, so that the rest stays when it does", () => {
    const shelf = emptyShelf()
    const add = (ids: string[], b: string) => shelve(shelf, "H", FOOT, ids.map(id => ({ id, text: id === "b" ? b : `line ${id}`, sure: true, shifts: id === "b" })), id => (id === "b" ? b : `line ${id}`), lines => lines.map(l => l.text).join("\n"))
    add(["b", "a", "c"], "b, told to one")
    expect(shelf.parts.map(p => p.text)).toEqual(["line a\nline c", "b, told to one"])
    add(["b", "a", "c"], "b, told to all")
    expect(shelf.parts.map(p => p.text)).toEqual(["line a\nline c", "b, told to all"])
  })
  it("holds each line once", () => {
    const shelf = emptyShelf()
    put(shelf, ["first", "second"])
    put(shelf, ["first", "second", "third"], { foot: "1" })
    for (const id of ["first", "second", "third"]) expect(JSON.stringify(shelf).split(`line ${id}`)).toHaveLength(2)
  })
  it("starts over from one that an older build wrote", () => {
    const old = { ...emptyShelf(), head: "H", foot: FOOT, wanted: ["a"], parts: [{ text: "line a\nline z", lines: [{ id: "a", text: "line a" }, { id: "z", text: "line z" }] }] } as unknown as Shelf
    expect(put(old, ["a", "b"])).toEqual(new Set(["a", "b"]))
    const fresh = emptyShelf()
    put(fresh, ["a", "b"])
    expect(old).toEqual(fresh)
  })
  it("starts over in another place", () => {
    const shelf = emptyShelf()
    put(shelf, ["a", "b"])
    put(shelf, ["b"], { head: "elsewhere" })
    expect(texts(shelf)).toBe("line b")
  })
})

/** A long talk, with the prompt of each turn as the seat got it. */
async function talk(turns = 30, options: Parameters<typeof table>[1] = {}) {
  const made = table({ solo: Array.from({ length: turns }, (_, i) => ({ blocks: [{ prose: `The fog moves, ${i}.` }, { who: "maud", says: `Rope number ${i} is wet, and the ${i}th gull sits on it.` }], seen: `The stranger asks after rope number ${i}.` })) }, options, quay(), "solo")
  for (let i = 0; i < turns; i++) await made.table.say(`Maud, what of rope number ${i}?`)
  return { ...made, calls: made.seats.of("solo") }
}
const memories = (user: string): string[] => [...user.matchAll(/<memory>\n([\s\S]*?)\n<\/memory>/g)].flatMap(m => m[1]!.split("\n")).filter(l => !l.startsWith("["))

describe("the prompt of the one call", () => {
  it("starts with the stable part of the turn before, most of the time", async () => {
    const { calls } = await talk()
    const kept = calls.slice(1).filter((c, i) => { const last = calls[i]!; return c.user.startsWith(last.user.slice(0, last.stable!.at(-2))) })
    expect(kept.length).toBeGreaterThan(calls.length * 0.8)
    for (const c of calls) expect(c.user.slice(c.stable!.at(-1))).toMatch(/^\n\n<now>[\s\S]*<just-before>[\s\S]*<player>|^\n\n<now>[\s\S]*<player>/)
  })
  it("gives the same lines with a shelf as without, each once, and at most some more", async () => {
    const { table: t } = await talk()
    const shelf = emptyShelf()
    const { seed, events } = t.save
    let more = 0
    for (let n = 2; n <= events.length; n++) {
      if (events[n]?.k !== "turn") continue
      const w = Table.open({ v: 1, seed, events: events.slice(0, n) }, { seats: script().alone }).world
      w.turn++
      for (const text of ["Maud, what of rope number 3?", "Corl, and you?"]) {
        const [bare, full] = [soloParts(w, text), soloParts(w, text, "", shelf)].map(p => p.user) as [string, string]
        const given = memories(full)
        expect(memories(bare).filter(l => !given.includes(l))).toEqual([])
        expect(new Set(given).size).toBe(given.length)
        for (const fact of bare.match(/^- [\w.]+(?: \([^)]*\))?: .*$/gm) ?? []) expect(full).toContain(fact)
        more += given.length - memories(bare).length
      }
    }
    expect(more).toBeGreaterThanOrEqual(0)
  })
  it("never leaves a confidence lying for a turn that is not about it", () => {
    const { table: t } = table({}, {}, quay(), "solo")
    const w: World = t.world
    const entry = (turn: number, text: string, heard: string[]): Entry => ({ turn, time: 0, place: w.here, kind: "did", by: HERO, text, heard: [HERO, ...heard] })
    w.entries.push(entry(1, "The stranger waves to everybody on the quay.", ["maud", "corl"]), { ...entry(2, "The stranger whispers that the ruby is in the barrel.", ["maud"]) },
      { turn: 2, time: 0, place: w.here, kind: "seen", by: null, text: "The stranger whispers to Maud.", heard: ["corl"], apart: true }, entry(3, "The stranger looks at the fog.", ["maud", "corl"]))
    w.turn = 5
    const shelf = emptyShelf()
    const first = soloParts(w, "Maud, about that.", "", shelf)
    expect(first.user).toContain("ruby")
    expect(first.user.slice(0, first.stable.at(-1))).not.toContain("ruby")
    expect(soloParts(w, "Corl, how is the fog?", "", shelf).user).not.toContain("ruby")
  })
  it("stays the same up to the facts that not everybody here knows, when one more of them hears of it", () => {
    const { table: t } = table({}, {}, quay(), "solo")
    const w: World = t.world
    w.entries.push({ turn: 1, time: 0, place: w.here, kind: "did", by: HERO, text: "The stranger asks about the green lamp.", heard: [HERO, "maud", "corl"] }, { turn: 4, time: 0, place: w.here, kind: "did", by: HERO, text: "The stranger looks at the fog.", heard: [HERO, "maud", "corl"] })
    w.turn = 5
    const lamp = "quay.lamp"
    const hears = (mind: string): void => { (w.knows[mind] ??= {})[lamp] ??= { how: "told", from: null, time: 0 } }
    hears(HERO)
    const shelf = emptyShelf()
    const say = "Corl, the green lamp?"
    const one = soloParts(w, say, "", shelf)
    const first = shelf.parts[0]!.text
    expect(first).not.toContain(lamp)
    expect(shelf.parts[1]!.text).toContain(lamp)
    hears("maud")
    hears("corl")
    const two = soloParts(w, say, "", shelf)
    expect(two.user).not.toBe(one.user)
    expect(shelf.parts[0]!.text).toBe(first)
  })
  it("goes on from a shelf that a host kept as JSON, at a new table", async () => {
    const shelf = emptyShelf()
    const { table: t, calls } = await talk(8, { shelf })
    const again = script()
    await Table.over(t.world, { seats: again.alone, shelf: JSON.parse(JSON.stringify(shelf)) as Shelf }).say("Maud, what of rope number 9?")
    const last = calls.at(-1)!
    expect(again.of("solo")[0]!.user.startsWith(last.user.slice(0, last.stable!.at(-2)))).toBe(true)
  })
  it("asks again with the same beginning", async () => {
    const { table: t, seats } = table({ solo: [{ nonsense: 1 }] }, {}, quay(), "solo")
    await t.say("Hello?")
    const [one, two] = seats.of("solo")
    expect(two!.user.startsWith(one!.user)).toBe(true)
    expect(two!.stable).toEqual(one!.stable)
  })
})

describe("the shelf of a table", () => {
  /** Plays a few turns, then one whose call is written bit by bit. `look` is called at each bit. */
  async function streamed(look: () => void, shelf: Shelf, fails = false): Promise<Call[]> {
    const { alone } = script()
    const calls: Call[] = []
    const answer = { heard: "story", seenBy: null, travel: null, blocks: [{ prose: "Fog on the steps." }, { who: "maud", says: "Tide is late." }], seen: "The stranger greets them.", host: {} }
    const solo: Provider = async call => {
      calls.push(call)
      if (calls.length === 7) {
        const whole = JSON.stringify(answer)
        for (let i = 5; i < whole.length + 5; i += 5) {
          call.onText!(whole.slice(0, i))
          await new Promise(setImmediate)
          look()
        }
      }
      return { value: answer }
    }
    // What the host throws when it looks at a plan ends the turn.
    let broken = false
    const t = Table.create(quay(), { seats: { ...alone, solo }, shelf, onBlock: () => undefined, onTrouble: () => undefined, rules: { ...twoDice, host: { fields: z.object({}), rules: "", problems: () => { if (broken) throw new Error("the host broke"); return [] } } as never } })
    for (let i = 0; i < 6; i++) await t.say(`Maud, what of rope number ${i}?`)
    broken = fails
    const turn = t.say("Maud, and rope number 6?")
    if (fails) { await expect(turn).rejects.toThrow("the host broke"); broken = false; await t.say("Maud, and rope number 6?") }
    else await turn
    return calls
  }
  it("does not change while the answer is written and read, and does when the turn is kept", async () => {
    const shelf = emptyShelf()
    const seen = new Set<string>()
    await streamed(() => seen.add(JSON.stringify(shelf)), shelf)
    expect(seen.size).toBe(1)
    expect([...seen][0]).not.toBe(JSON.stringify(shelf))
    expect([...seen][0]).toBe(await before())
  })
  /** The shelf after the six turns before it. */
  async function before(): Promise<string> {
    const shelf = emptyShelf()
    let first = ""
    await streamed(() => { first ||= JSON.stringify(shelf) }, shelf, true)
    return first
  }
  it("is as if a turn that is thrown away had not been", async () => {
    const shelf = emptyShelf()
    const calls = await streamed(() => undefined, shelf, true)
    const [thrown, again] = calls.slice(-2)
    expect(calls).toHaveLength(8)
    expect(again!.user).toBe(thrown!.user)
    expect(again!.stable).toEqual(thrown!.stable)
    const other = emptyShelf()
    await streamed(() => undefined, other)
    expect(shelf).toEqual(other)
  })
})

describe("the API provider", () => {
  it("cuts the prompt where its stable parts end, with three breakpoints at most, and changes no letter", async () => {
    const sent: Anthropic.Beta.MessageCreateParams[] = []
    const client = { beta: { messages: { create: async (p: Anthropic.Beta.MessageCreateParams) => { sent.push(p); return { model: "m", stop_reason: "end_turn", content: [{ type: "text", text: "{}" }], usage: { input_tokens: 1, output_tokens: 1 } } } } } } as unknown as Anthropic
    const call = { role: "solo" as const, as: null, system: "s", user: "aabbccddee", schema: { type: "object", properties: {} }, signal: new AbortController().signal }
    await anthropic({ client })({ ...call, stable: [2, 4, 6, 8] })
    await anthropic({ client })(call)
    const [parts, whole] = sent.map(p => p.messages[0]!.content as Anthropic.Beta.BetaTextBlockParam[])
    expect(parts!.map(b => [b.text, b.cache_control !== undefined])).toEqual([["aa", true], ["bb", false], ["cc", true], ["dd", true], ["ee", false]])
    expect(whole).toEqual([{ type: "text", text: "aabbccddee" }])
  })
})
