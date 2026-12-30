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
  /** Told beside the actors: who is about to speak, before anybody has their words. */
  speaking?: Id[]
}

const system = (speech: string): string => `You tell a tabletop role-playing story to its player. You write the scene around what has been decided. You decide nothing.

- To the player, as "you", in the present tense. One to three short paragraphs. Fewer when little happens.
- Never say the player's act or words back to them: start with what comes of it, and pick up a detail of theirs. One exact thing to see, hear or smell beats three vague ones. Plain words. No summary of the mood, no moral, no advice, no list of what they could do.
- Everything in <happened>, <changes-hands> and <found> is told. Nothing else happens: no new person, door, object or event. You may colour what is there.
${speech}
- You see what the hero sees. If something looks odd, show it and leave it. Never explain what it means, and never guess at what someone hides.
- Never write what the hero says, feels, decides or does beyond the player's own words.
- With <stops-at>, end right before that act is decided.
- With <arrival>, open on the first thing seen there.
- Call people as <present> calls them. Do not reuse a picture or a phrase from <just-before>.
- "blocks": in order. Each has either "prose" or "line", and the other is null.
- ${DATA}`

export const NARRATOR_SYSTEM = system("- <lines> are spoken by the characters. Place each one by its number in a block of its own, where it belongs. Never write speech yourself, and never repeat or describe in prose what a line says. What a character does goes in your prose, around the line.")

const BESIDE_SYSTEM = system("- The people in <about-to-speak> speak right after your prose. What they say and do then is shown by itself, after your prose: write nothing of theirs, no words, gesture, look, face or feeling, beyond what <happened> says, and do not end on somebody about to talk. In a language with two forms of \"you\", use the familiar one (French \"tu\") unless <tone> asks otherwise. Never say that anybody stays silent or does not answer. When nothing changes but their talk, one short sentence about the place, or what comes of the act, is enough.")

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
    ...list("about-to-speak", (s.speaking ?? []).map(who => called(w, HERO, who))),
    "Tell it.",
  ])
}

export function narratorJob(w: World, s: Scene): Job<Telling> {
  const spoken = s.lines.flatMap((l, i) => (l.says === null ? [] : [i + 1]))
  return {
    role: "narrator", as: null, system: (s.speaking?.length ?? 0) > 0 ? BESIDE_SYSTEM : NARRATOR_SYSTEM, user: narratorPrompt(w, s), schema: Telling,
    check: t => {
      const used = t.blocks.flatMap(b => (b.line === null ? [] : [b.line]))
      return [
        ...(t.blocks.length === 0 ? ["nothing is told"] : []),
        ...spoken.filter(n => used.filter(u => u === n).length !== 1).map(n => `line ${n} needs exactly one block`),
        ...used.filter(u => !spoken.includes(u)).map(u => `there is no line ${u} to place`),
      ]
    },
  }
}

/** A scene that lost a sentence of its prose, and can not do without one there. `scene`: its blocks, with [...] at the gap. */
export interface Gap { player: string; happened: readonly string[]; scene: readonly string[] }

const GAP_SYSTEM = `A scene of a tabletop role-playing story lost a piece of its prose, at [...]. You write what stands there, and nothing else of it.

- One plain sentence, under 20 words. To the player, as "you", in the present tense, in the language, the form of "you" and the manner of the rest of <scene>.
- It has to read on from what stands before it and into what stands after it. What comes after may answer to it, or call something in it "it" or "he": then that has to be there.
- At the start of the scene, it is what comes of the player's act: one exact thing to see, hear or smell. Never say the act back to them.
- Somebody moves or does something there only when what comes after needs it. Else it is about the place.
- What <happened> has, and the scene does not tell yet, belongs in it. Nothing else happens: no new person, no speech, no reason for what anybody does.
- Do not say again what the rest of <scene> says.
- "blocks": one block, with the text in "prose" and null for "line".
- ${DATA}`

export function gapJob(w: World, g: Gap): Job<Telling> {
  const place = w.places[w.here]!
  return {
    role: "narrator", as: null, system: GAP_SYSTEM, schema: Telling,
    user: join([
      `<language>${w.language}</language>`, `<tone>${w.tone}</tone>`,
      ...block("place", [`${place.name}. ${place.look}`]),
      ...list("present", present(w).map(p => `${called(w, HERO, p.id)}: ${p.look}`)),
      `<player>\n${g.player}\n</player>`,
      ...list("happened", g.happened.map(t => inTheirWords(w, HERO, t))),
      ...block("scene", g.scene),
      "Write what stands at [...].",
    ]),
    check: t => (t.blocks.some(b => b.prose?.trim()) ? [] : ["nothing is told"]),
  }
}
