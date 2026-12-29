/** The warden reads the few free lines of the director before anyone else does, and names the ones that say too much. */

import { z } from "zod"
import type { Job } from "../seat.js"
import { factsOf } from "../view.js"
import { HERO, holds, knows, truth, type Fact, type Id, type World } from "../world.js"
import { block, DATA, join, list } from "./shared.js"

export const Leaks = z.object({ leaks: z.array(z.object({ line: z.number(), fact: z.string() })) })

/** On a private turn: whether the line for those who only watched holds more than eyes could tell. */
export const Watched = Leaks.extend({ apartGivesAway: z.boolean() })
export interface Aside { line: string; act: readonly string[] }

const WATCHED = `"apartGivesAway": <watched-line> is all that somebody gets who watched <private-act> from too far to hear. true when it holds anything that eyes could not tell them: a word said or written, which sign or gesture was made or what it means, what a thing is when it could not be recognised, a thought, a reason, or a guess at the subject. Who, where and plain movements are fine. A whisper hides words only: what is done while whispering is in plain view. But when <private-act> keeps something out of their sight (behind a back, under a table, in a palm, behind a door, where only one can see, so that nobody else sees), true when the line holds any movement of that hidden part, a nod or a shake of the head too, even one told vaguely; that the stranger turned away, stood close or hid something is still fine. When in doubt whether they could see it, true.`

export const WARDEN_SYSTEM = `You guard the secrets of a story. You get lines that a player is about to read, and facts the player has not learned.
- Report a line when a player who reads it would learn one of the facts, or most of it: said in other words, given as a cause, or shown so plainly that no other reading is left.
- Do not report a line that only makes the player curious, shows something odd without its reason, or says that somebody hides something.
- Do not report what <already-known> covers.
- <player-wrote> holds the player's own words. What the player wrote is not a leak, and a line that only says it back is not one.
- "line" is the number of the line, "fact" the id. Most sets of lines have no leak: then "leaks" is [].
- ${DATA}`

/** A whole scene that one call wrote with every secret in sight. `owned`: what only some have of what the player knows, and who. */
export interface SceneToRead { says: readonly (string | null)[]; owned: readonly { id: string; text: string; by: readonly string[] }[] }

const OWNED = `Some lines are spoken, and say by whom. <private> holds what the player told or was told alone with somebody. Report a spoken line also when its speaker is not one of those named there and the words show that they know it, or guess at it. That two people talked apart or passed something is in sight of all: to say so is fine. The id is then that of <private>. To the player themselves nothing in <private> is new: prose never leaks it.`

/** The host waits for this answer with the scene in hand, so it may not think long. */
const AT_ONCE = "\n- Read the lines once and answer at once. Do not go through them one by one, and do not weigh a doubtful one: a doubt is no leak."

/** What could still be given away: everything true or open that the hero has not learned. */
export const hiddenFacts = (w: World, allowed: readonly Id[] = []): Fact[] =>
  Object.values(w.facts).filter(f => truth(w, f.id) !== "false" && !knows(w, HERO, f.id) && !allowed.includes(f.id))

/** The lines that hold a tell word for word. No model is needed for those. */
export const plainLeaks = (lines: readonly string[], hidden: readonly Fact[]): number[] =>
  lines.flatMap((l, i) => (hidden.some(f => holds(l, f.text) || f.tells.some(t => holds(l, t))) ? [i] : []))

export const wardenJob = (w: World, lines: readonly string[], hidden: readonly Fact[], player: string | null = null, aside: Aside | null = null, scene: SceneToRead | null = null): Job<z.infer<typeof Leaks> & { apartGivesAway?: boolean }> => ({
  role: "warden", as: null, system: scene === null ? WARDEN_SYSTEM : WARDEN_SYSTEM + AT_ONCE, schema: aside === null ? Leaks : Watched,
  user: join([
    ...list("secrets", hidden.map(f => `${f.id}: ${f.text}`)),
    ...list("already-known", factsOf(w, HERO).slice(-30).map(f => f.text)),
    ...(player === null ? [] : [`<player-wrote>\n${player}\n</player-wrote>`]),
    ...(scene === null ? [] : list("private", scene.owned.map(o => `${o.id} (only ${o.by.join(", ")}): ${o.text}`))),
    ...block("lines", lines.map((l, i) => { const who = scene?.says[i] ?? null; return `${i + 1}. ${who === null ? l : `${who} says: "${l}"`}` })),
    ...(aside === null ? [] : [`<private-act>\n${aside.act.join("\n")}\n</private-act>`, `<watched-line>\n${aside.line}\n</watched-line>`, WATCHED]),
    ...(scene === null || scene.owned.length === 0 ? [] : [OWNED]),
  ]),
  check: r => r.leaks.filter(l => !Number.isInteger(l.line) || l.line < 1 || l.line > lines.length).map(l => `there is no line ${l.line}`),
})
