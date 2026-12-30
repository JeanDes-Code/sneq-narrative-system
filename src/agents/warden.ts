/** The warden reads the few free lines of the director before anyone else does, and names the ones that say too much. */

import { z } from "zod"
import type { Job } from "../seat.js"
import { factsOf } from "../view.js"
import { HERO, holds, knows, truth, type Fact, type Id, type World } from "../world.js"
import { block, DATA, join, list } from "./shared.js"

/** How much of a fact one line tells. Asked for by itself: a model that answers at once pairs a line with a fact that it only touches. */
const LEARNS = ["all", "most", "hint", "nothing"] as const
export const Leaks = z.object({ leaks: z.array(z.object({ line: z.number(), fact: z.string(), learns: z.enum(LEARNS).default("all") })) })
/** Whether a find is one: a line that only fits a fact, or makes somebody wonder, is no leak. */
export const gives = (l: { learns: (typeof LEARNS)[number] }): boolean => l.learns === "all" || l.learns === "most"

/** On a private turn: whether the line for those who only watched holds more than eyes could tell. */
export const Watched = Leaks.extend({ apartGivesAway: z.boolean() })
export interface Aside { line: string; act: readonly string[] }

const WATCHED = `"apartGivesAway": <watched-line> is all that somebody gets who watched <private-act> from too far to hear. true when it holds anything that eyes could not tell them: a word said or written, which sign or gesture was made or what it means, what a thing is when it could not be recognised, a thought, a reason, or a guess at the subject. Who, where and plain movements are fine. A thing that is handed over or pushed into a glove or a pocket with no care to hide it is seen for what it looks like (a paper, a coin, a key): only what is written on it or inside it is unseen. A whisper hides words only: what is done while whispering is in plain view. But when <private-act> keeps something out of their sight (behind a back, under a table, in a palm, behind a door, where only one can see, so that nobody else sees), true when the line holds any movement of that hidden part, a nod or a shake of the head too, even one told vaguely, a turn or a look toward something, or the name of what that movement was aimed at; that the stranger turned away, stood close or hid something is still fine. When in doubt whether they could see it, true.`

/** What somebody saw who watched a private act, asked for once the scene is shown, when there is no line that may be kept. */
export const Seen = z.object({ line: z.string().nullable().default(null) })

const WATCHER = `You write down what somebody saw who watched <private-act> from too far to hear it. They will remember that and no more, so say what eyes could tell: who, where, and each movement and object made or passed in plain view, such as leaning to an ear, slipping a folded paper into a glove, or walking off together.
- Never a word said or written, nor what it is about. Never which sign or gesture was made or what it means, what a thing is when it could not be recognised from there, a thought, a reason or a guess.
- A whisper hides words only. But when <private-act> keeps something out of their sight (behind a back, under a table, in a palm, behind a door, where only one can see), all that is done for that one's eyes is hidden with it, in any words: no pointing, no nod or shake or tilt of the head, no shape or sign, no look or turn toward anything, and no naming of what it was aimed at (a door, a ceiling), as a place either, also when <refused-line> has it. Write only who, where, that the stranger turned away or stood close, and that they hid a hand or something.
- Never why or what for, and never that something is a pretence: somebody bends to a lace, they do not pretend to; two walk off to a window, and not to admire the view.
- "line": one short sentence on "the stranger", in the language of the story, naming the others as <with> does. Do not use the words of <not-these-words>, nor words built on them.
- ${DATA}`

export const watcherJob = (language: string, place: string, names: readonly string[], act: readonly string[], refused: string | null, banned: readonly string[]): Job<z.infer<typeof Seen>> => ({
  role: "warden", as: null, system: WATCHER, schema: Seen,
  user: join([
    `<language>${language}</language>`, `<place>${place}</place>`, ...block("with", names),
    ...block("private-act", act),
    ...(refused === null ? [] : [`<refused-line>\nThis one told too much, or used a word it may not:\n${refused}\n</refused-line>`]),
    ...block("not-these-words", banned),
  ]),
})

const GUARD = `You guard the secrets of a story. You get lines that a player is about to read, and facts the player has not learned.
- Report a line when a player who reads it would learn one of the facts, or most of it: said in other words, given as a cause, or shown so plainly that no other reading is left.
- Do not report a line that only makes the player curious, shows something odd without its reason, or says that somebody hides something.
- Do not report what <already-known> covers.
- <player-wrote> holds the player's own words. What the player wrote is not a leak, and a line that only says it back is not one.
- "line" is the number of the line, "fact" the id of a fact, and "learns" how much of that fact this one line tells a player who does not know it: "all", "most", "hint" when it only fits the fact or makes somebody wonder, "nothing" when it is about something else. That a line is about a person, a place or a thing of a fact is no leak.
- Leave out every line that tells nothing of a fact. Most sets of lines have no leak: then "leaks" is [].
- ${DATA}`

const EXAMPLE = `

Example. The fact: "The miller set the fire himself." "The miller did it, with his own lamp": all. "The miller smells of lamp oil and will not say why": hint. "The miller lifts a sack": nothing.`

/** The host waits for this answer with the scene in hand, so it may not think long. */
const AT_ONCE = "\n- Begin with the lines that nobody says.\n- Read the lines once and answer at once. Do not go through them one by one, and do not weigh a doubtful one: a doubt is no leak."

/** What could still be given away: everything true or open that the hero has not learned. */
export const hiddenFacts = (w: World, allowed: readonly Id[] = []): Fact[] =>
  Object.values(w.facts).filter(f => truth(w, f.id) !== "false" && !knows(w, HERO, f.id) && !allowed.includes(f.id))

/** The lines that hold a tell word for word. No model is needed for those. */
export const plainLeaks = (lines: readonly string[], hidden: readonly Fact[]): number[] =>
  lines.flatMap((l, i) => (hidden.some(f => holds(l, f.text) || f.tells.some(t => holds(l, t))) ? [i] : []))

/** `says`: for a whole scene that one call wrote with every secret in sight, who speaks each line. */
export const wardenJob = (w: World, lines: readonly string[], hidden: readonly Fact[], player: string | null = null, aside: Aside | null = null, says: readonly (string | null)[] | null = null): Job<z.infer<typeof Leaks> & { apartGivesAway?: boolean }> => ({
  role: "warden", as: null, system: `${GUARD}${says === null ? "" : AT_ONCE}${EXAMPLE}`, schema: aside === null ? Leaks : Watched,
  user: join([
    ...list("secrets", hidden.map(f => `${f.id}: ${f.text}`)),
    ...list("already-known", factsOf(w, HERO).slice(-30).map(f => f.text)),
    ...(player === null ? [] : [`<player-wrote>\n${player}\n</player-wrote>`]),
    ...block("lines", lines.map((l, i) => { const who = says?.[i] ?? null; return `${i + 1}. ${who === null ? l : `${who} says: "${l}"`}` })),
    ...(aside === null ? [] : [`<private-act>\n${aside.act.join("\n")}\n</private-act>`, `<watched-line>\n${aside.line}\n</watched-line>`, WATCHED]),
  ]),
  check: r => r.leaks.filter(l => !Number.isInteger(l.line) || l.line < 1 || l.line > lines.length).map(l => `there is no line ${l.line}`),
})
