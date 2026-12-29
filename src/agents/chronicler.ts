/** The chronicler reads what the player was told and keeps what must stay true. A detail once shown is canon. */

import { z } from "zod"
import type { Job } from "../seat.js"
import { called, factsOf } from "../view.js"
import { HERO, present, type Beat, type World } from "../world.js"
import { block, DATA, join, list } from "./shared.js"

export const Chronicle = z.object({
  facts: z.array(z.object({ text: z.string(), about: z.array(z.string()) })),
  claims: z.array(z.object({ by: z.string(), text: z.string() })),
  gained: z.array(z.string()),
  lost: z.array(z.string()),
})
export type Chronicle = z.infer<typeof Chronicle>

export const CHRONICLER_SYSTEM = `You keep the record of a story, so that nothing in it is contradicted later. You read one scene as its player did.
- "facts": up to 3 things the prose shows that a later scene could get wrong: a thing broken, moved, opened or taken, a mark on somebody, a promise the hero made out loud. One plain sentence each, true from now on, that makes sense on its own and names whom or what it is about. Most scenes have none or one.
- What a character says about the world is no fact: it may be a lie. When a later scene could turn on it, it goes in "claims": "by" is their id, and "text" what they claim, in one short sentence that makes sense on its own. Only what they say is so, was so or will be so: a wish, a need, a duty, a question or a threat is no claim. "He must be home before dark" does not say that he is home: keep nothing. Never make a line say more than it does. 2 at most, and most scenes have none.
- Never keep a mood, the weather, a passing gesture, a guess, or what <known> already holds.
- "about": ids from <ids>.
- "gained", "lost": things the hero now carries or no longer carries, only when the prose shows it change hands. "lost" uses the words of <carries>. What <carries> lists is carried already: do not add it again under another name.
- ${DATA}`

export function chroniclerJob(w: World, beat: Beat, player: string | null): Job<Chronicle> {
  const place = w.places[w.here]!
  return {
    role: "chronicler", as: null, system: CHRONICLER_SYSTEM, schema: Chronicle,
    user: join([
      `<language>${w.language}</language>`,
      ...list("ids", [`${place.id}: ${place.name}`, `hero: ${w.hero.name}`, ...place.landmarks.map(l => `${l.id}: ${l.name}`), ...present(w).map(p => `${p.id}: ${called(w, HERO, p.id)}`)]),
      ...list("carries", w.hero.items),
      ...list("known", factsOf(w, HERO).slice(-30).map(f => f.text)),
      ...(player === null ? [] : [`<player>\n${player}\n</player>`]),
      ...block("scene", beat.blocks.map(b => (b.kind === "prose" ? b.text : `${b.name}: "${b.text}"`))),
    ]),
    check: c => [
      ...c.claims.filter(x => !present(w).some(p => p.id === x.by)).map(x => `"${x.by}" is nobody here who could claim something`),
      ...c.lost.filter(i => !w.hero.items.includes(i)).map(i => `the hero does not carry "${i}"`),
    ],
  }
}
