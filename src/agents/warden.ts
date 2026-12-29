/** The warden reads the few free lines of the director before anyone else does, and names the ones that say too much. */

import { z } from "zod"
import type { Job } from "../seat.js"
import { factsOf } from "../view.js"
import { HERO, holds, knows, truth, type Fact, type Id, type World } from "../world.js"
import { block, DATA, join, list } from "./shared.js"

export const Leaks = z.object({ leaks: z.array(z.object({ line: z.number(), fact: z.string() })) })

export const WARDEN_SYSTEM = `You guard the secrets of a story. You get lines that a player is about to read, and facts the player has not learned.
- Report a line when a player who reads it would learn one of the facts, or most of it: said in other words, given as a cause, or shown so plainly that no other reading is left.
- Do not report a line that only makes the player curious, shows something odd without its reason, or says that somebody hides something.
- Do not report what <already-known> covers.
- <player-wrote> holds the player's own words. What the player wrote is not a leak, and a line that only says it back is not one.
- "line" is the number of the line, "fact" the id. Most sets of lines have no leak: then "leaks" is [].
- ${DATA}`

/** What could still be given away: everything true or open that the hero has not learned. */
export const hiddenFacts = (w: World, allowed: readonly Id[] = []): Fact[] =>
  Object.values(w.facts).filter(f => truth(w, f.id) !== "false" && !knows(w, HERO, f.id) && !allowed.includes(f.id))

/** The lines that hold a tell word for word. No model is needed for those. */
export const plainLeaks = (lines: readonly string[], hidden: readonly Fact[]): number[] =>
  lines.flatMap((l, i) => (hidden.some(f => holds(l, f.text) || f.tells.some(t => holds(l, t))) ? [i] : []))

export const wardenJob = (w: World, lines: readonly string[], hidden: readonly Fact[], player: string | null = null): Job<z.infer<typeof Leaks>> => ({
  role: "warden", as: null, system: WARDEN_SYSTEM, schema: Leaks,
  user: join([
    ...list("secrets", hidden.map(f => `${f.id}: ${f.text}`)),
    ...list("already-known", factsOf(w, HERO).slice(-30).map(f => f.text)),
    ...(player === null ? [] : [`<player-wrote>\n${player}\n</player-wrote>`]),
    ...block("lines", lines.map((l, i) => `${i + 1}. ${l}`)),
  ]),
  check: r => r.leaks.filter(l => !Number.isInteger(l.line) || l.line < 1 || l.line > lines.length).map(l => `there is no line ${l.line}`),
})
