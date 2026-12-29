/** The narrator writes what the player reads. It has the hero's eyes: no secret is in its prompt, so none can slip out. */

import { z } from "zod"
import type { Job } from "../seat.js"
import { called, inTheirWords, mindView } from "../view.js"
import { HERO, present, type Id, type World } from "../world.js"
import { block, DATA, hour, join, list, memories } from "./shared.js"

export const Telling = z.object({ blocks: z.array(z.object({ prose: z.string().nullable(), line: z.number().nullable() })) })
export type Telling = z.infer<typeof Telling>

export interface Scene {
  /** What the player wrote, or null when a roll or a screen led here. */
  player: string | null
  happened: string[]
  /** What the hero tried, on a roll. It can be the player's own words, so it is never shown as it is. */
  tried?: string
  clues: string[]
  /** What the hero now carries or no longer does, by the act itself. */
  items?: { gained: string[]; lost: string[] }
  lines: { by: Id; says: string | null; does: string | null }[]
  /** The hero is about to try something whose result nobody knows yet. */
  stopsAt: string | null
  arrives: boolean
  /** The host shows every spoken line after the prose. */
  linesLast?: boolean
}

export const NARRATOR_SYSTEM = `You tell a tabletop role-playing story to its player. You write the scene around what has been decided. You decide nothing.

- To the player, as "you", in the present tense. One to three short paragraphs. Fewer when little happens.
- Start with what changes because of what they did, and pick up a detail of theirs. One exact thing to see, hear or smell beats three vague ones. Plain words. No summary of the mood, no moral, no advice, no list of what they could do.
- Everything in <happened>, <changes-hands> and <found> is told. Nothing else happens: no new person, door, object or event. You may colour what is there.
- <lines> are spoken by the characters. Place each one by its number in a block of its own, where it belongs. Never write speech yourself, and never repeat or describe in prose what a line says. What a character does goes in your prose, around the line.
- You see what the hero sees. If something looks odd, show it and leave it. Never explain what it means, and never guess at what someone hides.
- Never write what the hero says, feels, decides or does beyond the player's own words.
- With <stops-at>, end right before that act is decided.
- With <arrival>, open on the first thing seen there.
- Call people as <present> calls them. Do not reuse a picture or a phrase from <just-before>.
- "blocks": in order. Each has either "prose" or "line", and the other is null.
- ${DATA}`

export function narratorPrompt(w: World, s: Scene): string {
  const place = w.places[w.here]!
  const view = mindView(w, HERO, s.player ?? "")
  const last = w.beats.at(-1)?.blocks.filter(b => b.kind === "prose").map(b => b.text) ?? []
  const dead = Object.values(w.people).filter(p => p.place === w.here && p.state === "dead")
  return join([
    `<language>${w.language}</language>`, `<tone>${w.tone}</tone>`,
    ...block("hero", [w.hero.look]),
    ...block("place", [`${place.name}. ${place.look}`, ...place.landmarks.map(l => `- ${l.name}. ${l.look}`), hour(w)]),
    ...list("present", [...present(w).map(p => `${called(w, HERO, p.id)}: ${p.look}${p.state === "hurt" ? " Hurt." : ""}`), ...dead.map(p => `${called(w, HERO, p.id)}, dead`)]),
    ...block("earlier", memories(w, HERO, { ...view, memories: view.memories.slice(-8) })),
    ...block("just-before", last),
    ...(s.player === null ? [] : [`<player>\n${s.player}\n</player>`]),
    ...(s.arrives ? ["<arrival>The hero has just come here.</arrival>"] : []),
    ...list("happened", [...(s.tried === undefined ? [] : [`The hero tried this: ${s.tried}`]), ...s.happened].map(t => inTheirWords(w, HERO, t))),
    ...list("changes-hands", [...(s.items?.gained ?? []).map(i => `Now carried: ${i}`), ...(s.items?.lost ?? []).map(i => `No longer carried: ${i}`)]),
    ...list("found", s.clues),
    ...block("lines", s.lines.map((l, i) => `${i + 1}. ${called(w, HERO, l.by)}${l.does === null ? "" : `, who ${l.does}`}: ${l.says === null ? "(says nothing: no block for this number)" : `"${l.says}"`}`)),
    ...(s.stopsAt === null ? [] : [`<stops-at>${inTheirWords(w, HERO, s.stopsAt)}</stops-at>`]),
    ...(s.linesLast === true && s.lines.some(l => l.says !== null) ? ["The lines are shown after all of the prose: write the prose blocks first and the line blocks last. The prose ends where somebody is about to speak, and tells nothing that comes after a line."] : []),
    "Tell it.",
  ])
}

export function narratorJob(w: World, s: Scene): Job<Telling> {
  const spoken = s.lines.flatMap((l, i) => (l.says === null ? [] : [i + 1]))
  return {
    role: "narrator", as: null, system: NARRATOR_SYSTEM, user: narratorPrompt(w, s), schema: Telling,
    check: t => {
      const used = t.blocks.flatMap(b => (b.line === null ? [] : [b.line]))
      return [
        ...(s.linesLast === true && t.blocks.findLastIndex(b => b.prose !== null) > t.blocks.findIndex(b => b.line !== null) && used.length > 0 ? ["every prose block comes before the first line block"] : []),
        ...(t.blocks.length === 0 ? ["nothing is told"] : []),
        ...spoken.filter(n => used.filter(u => u === n).length !== 1).map(n => `line ${n} needs exactly one block`),
        ...used.filter(u => !spoken.includes(u)).map(u => `there is no line ${u} to place`),
      ]
    },
  }
}
