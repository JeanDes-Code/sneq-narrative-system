/**
 * What the player's words bring back to one person, asked while the director thinks and handed to the scene, which writes
 * without thinking first. A call holds what that one person has and nothing else.
 */

import { z } from "zod"
import type { Job } from "../seat.js"
import { called, inTheirWords, mindView, saysName } from "../view.js"
import { HERO, holds, present, type Id, type Person, type World } from "../world.js"
import { had } from "./actor.js"
import { block, DATA, hour, join, list } from "./shared.js"

export const Recall = z.object({ recall: z.string().nullable() })
export type Recall = z.infer<typeof Recall>

const MOST_HEARERS = 6

export const RECALL_SYSTEM = `You are the memory of one person in a tabletop role-playing story. The player's character has just said or done what <now> holds. Say what those words bring back to this person, as it stands now.

- Think who gave, won, owes or promised what to whom, and what came after.
- The latest word holds. A thing that was settled since is said to be settled.
- What somebody claimed or did in front of others, and nobody denied, is what happened: a stake that was claimed and given in to was won.
- When the words are vague, wrong or mix things up, say which thing fits them, and put right what they have wrong.
- When they touch a place, a wound or an object that a debt, a promise or a fear hangs on, name that debt, promise or fear.
- Exact names, things and numbers, as this person has them. Never a guess, and never more than what is written here.
- <keeps-back> is how this person acts around what they will not talk about. When the words touch it, say that it is kept back, and nothing of what it hides. What is marked "in confidence" stays marked so.
- "recall": at most two short sentences, to this person as "you". null when the words bring nothing back, as with most small talk.
- Write in the language of the story.
- ${DATA}`

/** Those who can hear the player where they are, and have anything to remember: those named first, then who spoke last. */
export function hearers(w: World, text: string): Person[] {
  const spoke = (id: Id): number => w.entries.findLastIndex(e => e.kind === "said" && e.by === id)
  const named = (p: Person): number => Number(saysName(w, text, p.id) || holds(text, p.called))
  return present(w).filter(p => w.entries.some(e => e.heard.includes(p.id)))
    .sort((a, b) => named(b) - named(a) || spoke(b.id) - spoke(a.id))
    .slice(0, MOST_HEARERS)
}

export function recallJob(w: World, who: Id, text: string): Job<Recall> {
  const p = w.people[who]!
  const view = mindView(w, who, [text])
  const place = w.places[w.here]!
  return {
    role: "recall", as: who, system: RECALL_SYSTEM, schema: Recall,
    user: join([
      `<language>${w.language}</language>`,
      ...block("you", [`${p.name}. ${p.look}`, `You want: ${p.wants}`, `You fear: ${p.fears}`]),
      ...block("around-you", [`${place.name}. ${place.look} ${hour(w)}`, `${called(w, who, HERO)}: ${w.hero.look}`, ...present(w).filter(x => x.id !== who).map(x => `${called(w, who, x.id)}: ${x.look}`)]),
      ...had(w, who, view, view.facts),
      ...list("now", [inTheirWords(w, who, text)]),
    ]),
  }
}
