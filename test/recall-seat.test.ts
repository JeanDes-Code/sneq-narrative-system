import { describe, expect, it } from "vitest"
import type { Plan } from "../src/agents/director.js"
import type { Call, Seats } from "../src/seat.js"
import { Table } from "../src/table.js"
import { found, HERO, type World } from "../src/world.js"
import { plan, quay, script } from "./helpers.js"

const bribe = quay().places[0]!.facts.find(f => f.id === "quay.bribe")!
const both: Plan["speakers"] = [{ who: "maud", does: "answers", gives: [] }, { who: "corl", does: "answers", gives: [] }]
const part = (user: string, id: string) => new RegExp(`<speaker id="${id}">\\n[\\s\\S]*?\\n</speaker>`).exec(user)![0]
const MAUDS = "You bet me a herring on the tide."
const CORLS = "Your pipe is in my coat pocket."

/** The quay, where each of the two has something that only they and the hero heard. */
function past(): World {
  const w = found(quay())
  w.entries.push({ turn: 0, time: 0, place: "quay", kind: "said", by: "maud", text: MAUDS, heard: [HERO, "maud"] })
  w.entries.push({ turn: 0, time: 0, place: "quay", kind: "said", by: "corl", text: CORLS, heard: [HERO, "corl"] })
  w.turn = 1
  return w
}

type Replies = Parameters<typeof script>[0]
/** A table with a cast seat and a recall seat, unless `named` says otherwise. */
function table(replies: Replies = {}, w = past(), named: readonly ("cast" | "recall")[] = ["cast", "recall"]) {
  const seats = script(replies)
  const troubles: unknown[] = []
  const chairs = Object.fromEntries(["default", ...named].map(n => [n, seats.provider])) as Seats
  return { seats, troubles, table: Table.over(w, { seats: chairs, random: () => 0.99, onTrouble: e => troubles.push(e) }) }
}
const recalls = (call: Call) => ({ recall: call.as === "maud" ? "The herring is still owed to you." : "You hold their pipe." })
const never = (call: Call) => new Promise((_, reject) => call.signal.addEventListener("abort", () => reject(new Error("aborted"))))

describe("the recall seat", () => {
  it("is asked beside the director, once for each who can hear, with what that one has and nothing else", async () => {
    let before = 0
    const { table: t, seats } = table({ director: [() => { before = seats.of("recall").length; return plan({ speakers: both }) }], recall: [recalls, recalls] })
    await t.say("What did we say, you two?")
    expect(before).toBe(2)
    const [maud, corl] = [seats.of("recall", "maud")[0]!.user, seats.of("recall", "corl")[0]!.user]
    expect(maud).toContain(MAUDS)
    expect(maud).not.toContain(CORLS)
    expect(corl).toContain(CORLS)
    expect(corl).not.toContain(MAUDS)
    for (const tell of [bribe.text, ...bribe.tells]) expect(maud + corl).not.toContain(tell)
  })

  it("puts what comes back in that one's part of the scene, and nowhere else", async () => {
    const { table: t, seats } = table({ director: [plan({ speakers: both })], recall: [recalls, recalls] })
    await t.say("What did we say, you two?")
    const scene = seats.of("cast")[0]!.user
    expect(part(scene, "maud")).toContain("The herring is still owed to you.")
    expect(part(scene, "corl")).toContain("You hold their pipe.")
    expect(part(scene, "maud")).not.toContain("pipe")
    expect(seats.of("director")[0]!.user).not.toContain("still owed to you")
    expect(JSON.stringify(t.world)).not.toContain("still owed to you")
  })

  it("leaves unused the recall of somebody a whisper passes by", async () => {
    const { table: t, seats, troubles } = table({ director: [plan({ seen: "The stranger whispers.", seenBy: ["maud"], speakers: both })], recall: [recalls, recalls] })
    await t.say("I whisper: what did we say?")
    expect(seats.of("cast")[0]!.user).not.toContain("You hold their pipe.")
    for (const c of seats.calls.filter(c => c.role !== "recall")) expect(c.user).not.toContain("You hold their pipe.")
    expect(troubles).toEqual([])
  })

  it("does without a recall that fails, and says so", async () => {
    const { table: t, seats, troubles } = table({ director: [plan({ speakers: both })], recall: [() => { throw new Error("down") }, () => { throw new Error("down") }] })
    const beat = await t.say("What did we say?")
    expect(beat.blocks.length).toBeGreaterThan(0)
    expect(seats.of("cast")[0]!.user).not.toContain("Comes back to you")
    expect(troubles).toHaveLength(2)
  })

  it("does not wait long for a recall, and cancels it", async () => {
    const { table: t, seats, troubles } = table({ director: [plan({ speakers: both })], recall: [never, never] })
    await t.say("What did we say?")
    expect(seats.of("cast")[0]!.user).not.toContain("Comes back to you")
    expect(seats.of("recall").map(c => c.signal.aborted)).toEqual([true, true])
    expect(troubles).toEqual([])
  }, 10_000)

  it("cancels them when the player speaks to the GM, or the turn fails", async () => {
    const gm = table({ director: [plan({ heard: "question-to-gm", answer: "Yes." })], recall: [never, never] })
    await gm.table.say("GM, is it night?")
    expect(gm.seats.of("recall").map(c => c.signal.aborted)).toEqual([true, true])
    const down = table({ director: [() => { throw new Error("down") }], recall: [never, never] })
    await expect(down.table.say("Hello.")).rejects.toThrow("director")
    expect(down.seats.of("recall").map(c => c.signal.aborted)).toEqual([true, true])
  })

  it("is not asked without a cast seat, nor for somebody with no memory", async () => {
    const alone = table({ director: [plan({ speakers: both })] }, past(), ["recall"])
    await alone.table.say("What did we say?")
    expect(alone.seats.of("recall")).toEqual([])
    const fresh = table({ director: [plan({ speakers: both })] }, found(quay()))
    await fresh.table.say("What did we say?")
    expect(fresh.seats.of("recall")).toEqual([])
  })

  it("changes nothing when it is not seated", async () => {
    const { table: t, seats } = table({ director: [plan({ speakers: both })] }, past(), ["cast"])
    await t.say("What did we say?")
    expect(seats.of("recall")).toEqual([])
    expect(seats.of("cast")[0]!.user).not.toMatch(/Comes back to you|<recall>/)
  })

  it("asks six at most: those named first, then those who spoke last", async () => {
    const seed = quay()
    const crowd = Array.from({ length: 6 }, (_, i) => ({ id: `p${i}`, name: `Perrin${"abcdef"[i]}`, called: `the porter ${"abcdef"[i]}`, look: "A porter.", voice: "Loud.", wants: "Ale.", fears: "Rain.", stance: "neutral" as const, knows: [], covers: {} }))
    seed.places[0]!.people.push(...crowd)
    const w = found(seed)
    for (const p of ["maud", "corl", ...crowd.map(c => c.id)]) w.entries.push({ turn: 0, time: 0, place: "quay", kind: "said", by: p, text: "Morning.", heard: [HERO, p] })
    w.turn = 1
    const { table: t, seats } = table({}, w)
    await t.say("Maud, a word.")
    expect(seats.of("recall").map(c => c.as)).toEqual(["maud", "p5", "p4", "p3", "p2", "p1"])
  })
})
