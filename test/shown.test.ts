import { describe, expect, it } from "vitest"
import { z } from "zod"
import type { Solo } from "../src/agents/solo.js"
import { twoDice } from "../src/rules.js"
import type { Call, Provider } from "../src/seat.js"
import { Table, type TableOptions } from "../src/table.js"
import type { Beat } from "../src/world.js"
import { check, line, quay, script } from "./helpers.js"

const prose = (text: string) => ({ prose: text })
const said = (who: string, says: string, more = {}) => ({ who, says, ...more })
const quiet = { leaks: [], apartGivesAway: false }
const LEAD = { heard: "story", seenBy: null, travel: null } as const
const TALK = { ...LEAD, blocks: [prose("Fog on the steps."), said("corl", "Tide is late."), said("maud", "So are you.")], seen: "The stranger greets them.", happens: ["A crate falls."] }
const LEAK = "A purse from the ship is on his belt."
/** The warden stops each numbered line that begins with one of these. */
const stops = (...words: string[]) => (c: Call) => ({ apartGivesAway: false, leaks: [...c.user.matchAll(/^(\d+)\. (?:[^\n"]* says: ")?(.*)$/gm)].filter(m => words.some(x => m[2]!.startsWith(x))).map(m => ({ line: Number(m[1]), fact: "quay.bribe" })) })

interface How { warden?: (c: Call, n: number) => unknown; options?: Partial<TableOptions>; text?: string; /** Dies once this text is written. */ stop?: string; /** What the seat answers in the end, when that is not what it wrote. */ after?: unknown; drafts?: unknown[]; shows?: boolean; replies?: Parameters<typeof script>[0] }

/** A turn whose one call writes a few characters at a time, and waits for the table after each. `log`: what was given and what came, in order. */
async function played(answer: Partial<Solo> & { host?: unknown }, { warden = () => quiet, options = {}, text = "Evening.", stop, after = answer, drafts = [answer], shows = true, replies = {} }: How = {}) {
  const seats = script({ ...replies, solo: [after] })
  const given: Beat["blocks"] = []
  const troubles: string[] = []
  const log: string[] = []
  let n = 0
  const solo: Provider = async call => {
    const value = await seats.provider(call)
    for (const d of drafts) {
      const whole = JSON.stringify(d)
      for (let i = 5; i < whole.length + 5; i += 5) {
        call.onText!(whole.slice(0, i))
        for (let k = 0; k < 6; k++) await new Promise(setImmediate)
        if (stop !== undefined && whole.slice(0, i).includes(stop)) throw new Error("the line dropped")
      }
    }
    log.push("answered")
    return value
  }
  const reader: Provider = async call => ({ value: await warden(call, ++n) })
  const t = Table.create(quay(), {
    seats: { ...seats.alone, solo, warden: reader }, random: () => 0.99, onTrouble: e => troubles.push(String(e)),
    ...(shows ? { onBlock: b => { given.push(b); log.push(b.text) } } : {}), ...options,
  })
  const beat = await t.say(text)
  return { t, beat, given, troubles, log, seats, texts: beat.blocks.map(b => b.text), early: log.slice(0, Math.max(0, log.indexOf("answered"))) }
}
const again = (seats: ReturnType<typeof script>) => (["director", "cast", "narrator", "actor"] as const).flatMap(r => seats.of(r)).length

describe("the blocks of the one call as they are written", () => {
  it("are shown one by one before the answer is whole, and are the beat", async () => {
    const { log, given, beat, troubles } = await played(TALK)
    expect(log).toEqual(["Fog on the steps.", "Tide is late.", "So are you.", "answered"])
    expect(given).toEqual(beat.blocks)
    expect(troubles).toEqual([])
  })

  it("follow the small fields that tell what kind of turn it is, which the seat has to write first", async () => {
    const { seats } = await played(TALK)
    const { schema, system } = seats.of("solo")[0]!
    expect((schema["required"] as string[]).slice(0, 5)).toEqual(["heard", "seenBy", "travel", "blocks", "seen"])
    expect(Object.keys(schema["properties"] as object).slice(0, 4)).toEqual(["heard", "seenBy", "travel", "blocks"])
    expect(system).toContain('"travel" (null) always stand first')
    const still = await played(TALK, { options: { rules: { ...twoDice, travels: false } } })
    expect(still.log).toHaveLength(4)
    expect(still.seats.of("solo")[0]!.schema["required"]).not.toContain("travel")
  })

  it("wait for their reader, and for the block before them", async () => {
    let free = (): void => undefined
    const held = new Promise<void>(r => { free = r })
    const reads: string[] = []
    const { log } = await played(TALK, { warden: async (c, n) => {
      reads.push(c.user)
      if (n === 1) await held
      if (n === 3) free()
      return quiet
    } })
    expect(reads[0]).toContain("1. Fog on the steps.\n</lines>")
    expect(log.slice(0, 3)).toEqual(["Fog on the steps.", "Tide is late.", "So are you."])
  })

  it("are shown when a slow reader comes back after the whole answer, before the turn is decided", async () => {
    const tick = (n: number) => new Promise(r => setTimeout(r, n))
    const marks: string[] = []
    const shown: string[] = []
    const { t } = await played(TALK, { warden: async (c, n) => {
      await tick(n === 1 ? 300 : 400)
      marks.push(`${n}: ${shown.length}`)
      return c.user === "" ? null : quiet
    }, options: { onBlock: b => { shown.push(b.text) } } })
    expect(shown).toEqual(["Fog on the steps.", "Tide is late.", "So are you."])
    // The first one was there before the second reading had come back.
    expect(marks.slice(0, 2)).toEqual(["1: 0", "2: 1"])
    expect(t.world.beats.at(-1)!.blocks.map(b => b.text)).toEqual(shown)
  })

  it("are read once each, also when the record then changes what the hero has", async () => {
    const seen: string[] = []
    await played({ ...TALK, clues: ["quay.c-shoe"], hours: 1 }, { warden: c => { seen.push(c.user); return quiet } })
    expect(new Set(seen).size).toBe(seen.length)
    // The scene up to each block, and the whole of it again with the clue in mind.
    expect(seen.map(u => (u.match(/^\d+\. (?:Fog|Corl says|Maud says)/gm) ?? []).length).filter(n => n > 0)).toEqual([1, 2, 3, 3])
  })

  const CASES: Record<string, [Partial<Solo>, How]> = {
    "a talk": [TALK, {}],
    "a whisper": [{ ...LEAD, seenBy: ["maud"], blocks: [prose("Fog."), said("maud", "I hear you.")], seen: 'The stranger whispers: "And the ferry?"', apart: "The stranger leans close to Maud.", happens: [] }, { text: "I whisper to Maud: and the ferry?" }],
    "a check": [{ ...TALK, check: check() }, {}],
    "names learnt on the way": [{ ...TALK, blocks: [prose("The tall watchman spits."), said("corl", "Evening."), said("maud", "Leave off, Corl."), prose("Corl Vane looks away.")] }, {}],
    "a line that is stopped": [TALK, { warden: stops("Tide") }],
    "a sentence that is stopped": [{ ...TALK, blocks: [prose("Fog on the steps."), prose(`A bell rings twice. ${LEAK} A gull lands.`), said("maud", "Hm.")] }, { warden: stops("A purse") }],
    "no prose": [{ ...TALK, blocks: [said("corl", "Tide is late.")] }, {}],
    "an answer that has no small fields first": [{ blocks: TALK.blocks, seen: TALK.seen, happens: TALK.happens }, {}],
  }
  it.each(Object.entries(CASES))("leave the same record as without a host that reads along: %s", async (_, [answer, how]) => {
    const [a, b] = [await played(answer, how), await played(answer, { ...how, shows: false })]
    expect(a.t.save.events).toEqual(b.t.save.events)
    expect(a.given).toEqual(a.beat.blocks)
    expect(again(a.seats)).toBe(again(b.seats))
  })

  it("stop at one that is stopped: the end of the turn decides, and what was shown stands", async () => {
    const { early, given, beat, texts, seats } = await played(TALK, { warden: stops("Tide") })
    expect(early).toEqual(["Fog on the steps."])
    expect(texts).toEqual(["Fog on the steps.", "So are you."])
    expect(given).toEqual(beat.blocks)
    expect(seats.of("cast")).toHaveLength(0)
  })

  it("are not shown at all while it is not known who has the act", async () => {
    expect((await played({ blocks: TALK.blocks, seen: TALK.seen, happens: [] })).early).toEqual([])
    expect((await played({ ...LEAD, travel: { to: "nowhere", somewhereNew: null, then: null }, blocks: TALK.blocks, seen: TALK.seen, happens: [] }, { stop: "So are you.\"}" })).early).toEqual([])
    const gm = await played({ ...LEAD, heard: "question-to-gm", answer: "Yes.", blocks: [prose("Fog.")], seen: "", happens: [] })
    expect(gm.given).toEqual([])
    expect(gm.beat.answer).toBe("Yes.")
  })

  it("come early in a game that asks for fields of its own, which are written last", async () => {
    const rules = { ...twoDice, host: { fields: z.object({ mood: z.string() }), rules: "\"mood\": one word." } }
    const { log, t } = await played({ ...TALK, host: { mood: "grey" } }, { options: { rules } })
    expect(log.at(-1)).toBe("answered")
    expect(log).toHaveLength(4)
    expect(t.save.events.find(e => e.k === "host")).toMatchObject({ value: { mood: "grey" } })
  })

  it("start over with a provider that starts over before one was shown", async () => {
    const draft = { ...LEAD, blocks: [prose("Rain.")] }
    const { given, texts } = await played(TALK, { drafts: [draft, TALK], warden: stops("Rain") })
    expect(texts).toEqual(["Fog on the steps.", "Tide is late.", "So are you."])
    expect(given.map(b => b.text)).toEqual(texts)
  })
})

describe("a scene that is shown already is never written again", () => {
  it("when the call dies half-way: what is whole and clean closes the turn", async () => {
    const { early, given, beat, texts, seats, troubles, t } = await played(TALK, { stop: "Tide is late.\"}" })
    expect(early).toEqual([])
    expect(given[0]!.text).toBe("Fog on the steps.")
    expect(texts).toEqual(["Fog on the steps.", "Tide is late."])
    expect(given).toEqual(beat.blocks)
    expect(seats.of("solo")).toHaveLength(1)
    expect(again(seats)).toBe(0)
    expect(troubles.join()).toContain("the line dropped")
    expect(t.world.entries.filter(e => e.kind === "did").at(-1)!.text).toBe("Evening.")
  })

  it("when the call dies in its record: what was written of it counts", async () => {
    const { t, seats } = await played({ ...TALK, hours: 2, dropsCheck: true }, { stop: '"happens":["A crate falls."],"hours":2,' })
    expect(again(seats)).toBe(0)
    expect(t.world.entries.some(e => e.text === "A crate falls.")).toBe(true)
  })

  it("when the answer is another one in the end", async () => {
    const { texts, seats, troubles } = await played(TALK, { after: { ...TALK, blocks: [prose("Rain.")] } })
    expect(texts).toEqual(["Fog on the steps.", "Tide is late.", "So are you."])
    expect(again(seats)).toBe(0)
    expect(troubles.join()).toContain("changed after a part of it was shown")
  })

  it("when the answer does not follow the schema in the end", async () => {
    const { texts, seats } = await played(TALK, { after: { ...TALK, hours: "two" } })
    expect(texts[0]).toBe("Fog on the steps.")
    expect(seats.of("solo")).toHaveLength(1)
    expect(again(seats)).toBe(0)
  })

  it("when the reader fails later on: only what was read is told", async () => {
    const { texts, seats } = await played(TALK, { warden: (_, n) => { if (n > 1) throw new Error("busy"); return quiet } })
    expect(texts).toEqual(["Fog on the steps."])
    expect(again(seats)).toBe(0)
  })

  it("when its check is refused: the scene stays, and nothing waits for a roll", async () => {
    const answer = { ...TALK, check: check({ on: "nobody" }) }
    const { texts, beat, seats, troubles } = await played(answer)
    expect(texts).toEqual(["Fog on the steps.", "Tide is late.", "So are you."])
    expect(beat.pending).toBeNull()
    expect(again(seats)).toBe(0)
    expect(troubles.join()).toContain("its check was refused")
  })

  it("when two sentences are missed: both are only left out, with what hangs on them", async () => {
    const answer = { ...TALK, blocks: [prose("Fog on the steps."), prose(`${LEAK} It shines. A bell rings. A purse hangs there. It sways.`), said("maud", "Hm.")] }
    const { texts, seats } = await played(answer, { warden: stops("A purse") })
    expect(texts).toEqual(["Fog on the steps.", "A bell rings.", "Hm."])
    expect(again(seats)).toBe(0)
  })

  it("when the answer to a question is stopped each time: the scene ends without it", async () => {
    const answer = { ...TALK, blocks: [prose("Fog on the steps."), said("corl", "Boats came in.")] }
    const { texts, seats } = await played(answer, { text: "Corl, what came in?", warden: stops("Boats"), replies: { actor: [line({ says: "Boats, I said." }), line({ says: "Boats." })] } })
    expect(texts).toEqual(["Fog on the steps."])
    expect(seats.of("actor")).toHaveLength(2)
    expect(seats.of("cast")).toHaveLength(0)
  })

  it("when a later reading stops what was shown: that stays, and the host hears of it", async () => {
    const { texts, troubles } = await played(TALK, { warden: (c, n) => (n >= 3 ? stops("Fog")(c) : quiet) })
    expect(texts).toEqual(["Fog on the steps.", "Tide is late.", "So are you."])
    expect(troubles.join()).toContain('stopped after it was shown: "Fog on the steps."')
  })
})
