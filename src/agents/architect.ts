/** The architect writes a place nobody wrote, with its people and its secrets, before the hero sees it. */

import { z } from "zod"
import type { Job } from "../seat.js"
import { HERO, placeProblems, STANCES, truth, type PlaceSeed, type World } from "../world.js"
import { block, DATA, hour, join, list } from "./shared.js"

export const Draft = z.object({
  place: z.object({ id: z.string(), name: z.string(), look: z.string(), landmarks: z.array(z.object({ id: z.string(), name: z.string(), look: z.string() })) }),
  facts: z.array(z.object({ id: z.string(), text: z.string(), tells: z.array(z.string()), about: z.array(z.string()) })),
  people: z.array(z.object({
    id: z.string(), name: z.string(), called: z.string(), look: z.string(), voice: z.string(), wants: z.string(), fears: z.string(),
    stance: z.enum(STANCES), knows: z.array(z.string()), covers: z.array(z.object({ fact: z.string(), cover: z.string() })),
  })),
  questions: z.array(z.object({ id: z.string(), asks: z.string(), options: z.array(z.object({ fact: z.string(), insiders: z.array(z.string()) })) })),
  clues: z.array(z.object({ id: z.string(), at: z.string(), text: z.string(), fits: z.array(z.string()), free: z.boolean() })),
})
export type Draft = z.infer<typeof Draft>

export const toSeed = (d: Draft): PlaceSeed => ({ ...d, people: d.people.map(p => ({ ...p, covers: Object.fromEntries(p.covers.map(c => [c.fact, c.cover])) })) })

export const ARCHITECT_SYSTEM = `You prepare one new place for a tabletop role-playing story, before the hero sees it. You write a situation, never a plot: people who want things from each other, something wrong, and ways to find out.

- "place": a short name that people there would use, a look in one or two sentences, and 2 or 3 landmarks worth a closer look.
- "people": 1 to 3. "called" is what a stranger would call them, with no name in it. Specific and odd beats grand and vague. "wants" and "fears" are what anyone could be told, and hint at no secret.
- "facts": 2 to 4 things that are true or may be. "tells": 1 to 3 short phrases copied from inside the text of the fact, that would give it away. "about": ids.
- "questions": 0 or 1 thing you leave open on purpose, with 2 or 3 options. Each option is the id of one of your facts. Nobody "knows" an option: name in "insiders" who would have known all along if it were so. The story decides later, from what the player does.
- "knows": ids of the settled facts that person has. "covers": the ones they keep back, with what others see them do about it, such as "changes the subject when the cellar comes up". A cover says nothing of the secret. An insider may cover an open option too.
- "clues": 3 to 5, on a landmark or a person by id. "text" is what the hero sees, not what it means. "fits": every fact it agrees with. A clue that tells options apart fits only some of them. "free" when a look is enough. Each fact that matters has a free clue or somebody who would tell it.
- No tell shows in a name, a look, a want, a fear, a cover or a clue that is free.
- Give every id the prefix of the place id and a dot, such as "mill.f1". Lowercase, no spaces.
- Agree with <true>. A place right beside the last one shares its trouble. A place far away has its own, and touches an old thread at most once.
- Write in the language of the story, ids in plain letters.
- ${DATA}`

export function architectJob(w: World, where: string): Job<Draft> {
  const from = w.places[w.here]!
  return {
    role: "architect", as: null, system: ARCHITECT_SYSTEM, schema: Draft,
    user: join([
      `<language>${w.language}</language>`, `<tone>${w.tone}</tone>`,
      ...block("hero", [`${w.hero.name}. ${w.hero.look}`, `Past: ${w.hero.past}`]),
      ...block("comes-from", [`${from.id}: ${from.name}. ${from.look}`, hour(w)]),
      ...list("true", Object.values(w.facts).filter(f => truth(w, f.id) === "true").slice(-40).map(f => `${f.id}: ${f.text}${w.knows[HERO]?.[f.id] === undefined ? " (the hero does not know)" : ""}`)),
      ...list("still-open", Object.values(w.questions).filter(q => q.settled === null).map(q => q.asks)),
      ...list("met", Object.values(w.people).map(p => `${p.name}, ${p.called}`)),
      ...list("ids-in-use", Object.keys(w.places)),
      `<where>${where}</where>`,
      "Write the place.",
    ]),
    check: d => placeProblems(toSeed(d), w),
  }
}
