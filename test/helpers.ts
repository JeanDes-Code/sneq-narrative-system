import { readFileSync } from "node:fs"
import type { Plan } from "../src/agents/director.js"
import type { Line } from "../src/agents/actor.js"
import type { Call, Provider, Role } from "../src/seat.js"
import { Table, type TableOptions } from "../src/table.js"
import type { Seed } from "../src/world.js"

export const quay = (): Seed => JSON.parse(readFileSync(new URL("../worlds/lantern-quay.json", import.meta.url), "utf8")) as Seed

export const plan = (p: Partial<Plan> = {}): Plan => ({
  heard: "story", answer: null, seen: "", seenBy: null, apart: null, realises: [], happens: [], shared: [], pressing: null, clues: [], speakers: [], dropsCheck: false,
  check: null, handoff: null, travel: null, moves: [], harmed: [], items: { gained: [], lost: [] }, hours: 0, ...p,
})
export const line = (l: Partial<Line> = {}): Line => ({ says: "Hm.", does: null, lying: false, tells: [], stance: null, ...l })
export const check = (c: Partial<NonNullable<Plan["check"]>> = {}): NonNullable<Plan["check"]> => ({
  tries: "Lean on the watchman", why: "He is bigger than you.", trait: null, skill: "Intimidate", difficulty: "medium", on: "corl", wins: ["quay.bribe"],
  won: "He gives up what he hides.", lost: "He shuts his mouth.", cost: "Someone on the ship lifts a lantern.", boon: "He steps aside.", onlooker: null, ...c,
})

type Reply = unknown | ((call: Call) => unknown)
/** Seats that answer from a list, and in a harmless way when the list is empty. `calls` keeps every prompt. */
export function script(replies: Partial<Record<Role, Reply[]>> = {}) {
  const calls: Call[] = []
  const idle: Record<Role, (call: Call) => unknown> = {
    director: () => plan(),
    solo: () => ({ blocks: [{ prose: "The fog moves." }], seen: "The stranger waits.", happens: [] }),
    actor: () => line(),
    cast: call => ({ blocks: [{ prose: "The fog moves." }, ...[...call.user.matchAll(/^<speaker id="([^"]+)">$/gm)].map(m => ({ who: m[1], says: "Hm." }))] }),
    warden: () => ({ leaks: [], apartGivesAway: false }),
    narrator: call => {
      const spoken = [...(/<lines>\n([\s\S]*?)\n<\/lines>/.exec(call.user)?.[1] ?? "").matchAll(/^(\d+)\. (.*)$/gm)].filter(m => !m[2]!.includes("(says nothing"))
      return { blocks: [{ prose: "The fog moves.", line: null }, ...spoken.map(m => ({ prose: null, line: Number(m[1]) }))] }
    },
    chronicler: () => ({ facts: [], claims: [], told: [], gained: [], lost: [] }),
    faction: () => ({ move: "advance", rumour: null, place: null }),
    architect: () => { throw new Error("no place was scripted") },
  }
  const provider: Provider = async call => {
    calls.push(call)
    const next = replies[call.role]?.shift() ?? idle[call.role]
    return { value: typeof next === "function" ? (next as (c: Call) => unknown)(call) : next }
  }
  /** The same seats with one named for those who speak together. */
  const together = { default: provider, cast: provider }
  /** With one that decides the turn and writes its scene. */
  const alone = { ...together, solo: provider }
  return { provider, together, alone, calls, of: (role: Role, as?: string) => calls.filter(c => c.role === role && (as === undefined || c.as === as)) }
}

export function table(replies: Parameters<typeof script>[0] = {}, options: Partial<TableOptions> = {}, seed = quay(), cast: boolean | "solo" = false) {
  const seats = script(replies)
  const troubles: unknown[] = []
  return { seats, troubles, table: Table.create(seed, { seats: cast === "solo" ? seats.alone : cast ? seats.together : seats.provider, random: () => 0.99, onTrouble: e => troubles.push(e), ...options }) }
}
