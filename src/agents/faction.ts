/** A faction plays its own turn while nobody looks, on what its members brought back. It picks a move; code makes it. */

import { z } from "zod"
import type { Job } from "../seat.js"
import { mindView } from "../view.js"
import type { Id, World } from "../world.js"
import { block, DATA, hour, join, list, memories } from "./shared.js"

export const Move = z.object({ move: z.enum(["advance", "spread", "hold"]), rumour: z.string().nullable(), place: z.string().nullable() })
export type Move = z.infer<typeof Move>

export const FACTION_SYSTEM = `You lead one power in a story: a guild, a gang, a court, a cult. You act through others and out of sight. Pick one move for now.
- "advance": take the next step of your scheme. It is what you do when nothing speaks against it.
- "spread": put a rumour about at a place, because what your people report calls for it. "rumour" is one sentence as people there would repeat it, true or false. It never gives your scheme away. "place" is the id of the place.
- "hold": wait, because what your people report makes the next step foolish now.
- You know what is written here and nothing else.
- "rumour" and "place" are null unless you spread. Write in the language of the story.
- ${DATA}`

export function factionJob(w: World, id: Id): Job<Move> {
  const f = w.factions[id]!
  const view = mindView(w, id)
  const next = f.scheme.steps[f.scheme.at]!
  return {
    role: "faction", as: id, system: FACTION_SYSTEM, schema: Move,
    user: join([
      `<language>${w.language}</language>`,
      ...block("you", [`${f.name}. You want: ${f.wants}`, `Your scheme: ${f.scheme.goal}`, `Your people: ${f.members.map(m => w.people[m]!.name).join(", ") || "nobody the story has met"}.`, hour(w)]),
      ...block("next-step", [next.does]),
      ...list("knows", view.facts.map(x => x.text)),
      ...block("reports", memories(w, id, view)),
      ...list("places", Object.values(w.places).map(p => `${p.id}: ${p.name}`)),
    ]),
    check: m => (m.move !== "spread" ? [] : [
      ...(m.rumour === null ? ["a spread needs a rumour"] : []),
      ...(m.place === null || w.places[m.place] === undefined ? ["a spread needs the id of a place"] : []),
    ]),
  }
}
