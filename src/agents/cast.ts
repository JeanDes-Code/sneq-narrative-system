/**
 * The scene of those who speak, from one call: the prose around them and the lines of all who hear the same, so that
 * people take what happens and answer one another. The prose has the hero's eyes. Each speaker has a part of their own,
 * with what only they have. What several have is written once, and says who.
 */

import { z } from "zod"
import type { Job } from "../seat.js"
import { wordsSaid } from "../spoken.js"
import { called, confidedFact, inConfidence, inTheirWords, memoryLine, mindView, saysName, sharedLine, wholeOf } from "../view.js"
import { HERO, present, STANCES, type Entry, type Fact, type Id, type World } from "../world.js"
import { WAYS, type Cue } from "./actor.js"
import type { Scene } from "./narrator.js"
import { block, DATA, hour, join, list } from "./shared.js"

/** A block of prose, or a line with `who`. What means nothing is left out: each token is a wait. */
export const Script = z.object({
  blocks: z.array(z.object({
    prose: z.string().nullish(),
    who: z.string().nullish(),
    says: z.string().nullish(),
    lying: z.boolean().nullish(),
    tells: z.array(z.string()).nullish(),
    stance: z.enum(STANCES).nullish(),
  })),
})
export type Script = z.infer<typeof Script>

/** A scene whose lines hold only what is said. A line that was a gesture and nothing else is gone. */
export const onlySaid = (blocks: Script["blocks"]): Script["blocks"] => blocks.flatMap(b => {
  if (!b.who || !b.says) return [b]
  const says = wordsSaid(b.says)
  return says === "" ? [] : says === b.says ? [b] : [{ ...b, says }]
})

/** How many lines and how many blocks of prose a scene holds at most. */
export const MOST_LINES = 5
export const MOST_PROSE = 3

export const CAST_SYSTEM = `You write one moment of a tabletop role-playing story for its player: the prose, and the lines of everybody who speaks now. You decide nothing.

TWO KINDS OF MATERIAL
- What the player's character can see and hear: <around-you>, <just-before>, <arrival>, <now>, <happened>, <changes-hands>, <found>, <stops-at>. Prose is written from these and from nothing else.
- What the characters have: <knows>, <heard-around>, <remembers>, <known-by> and each <speaker>. This is for their lines, never for prose.

PROSE
- To the player as "you", present tense, from outside: never what somebody knows, hides, thinks or remembers.
- 1 to ${MOST_PROSE} short blocks, about 80 words together, one at least before the first line.
- Show what the player's act does to people and place, without saying their words or act back. What they show, play or do in steps is seen done and met, step by step in a few words, not only its end.
- A gesture answers what just happened; no stock gesture, none that <just-before> shows. Not every line needs prose: it comes only when something changes.
- Everything in <happened>, <changes-hands> and <found> is told, and nothing else happens: no new person, door, object or event.
- Never write what the player's character says, feels, decides or does beyond <now>. With <stops-at>, end right before that act is decided. With <arrival>, open on the first thing seen.
- Call people as <around-you> does. No speech in prose.

LINES
- A character knows their own <speaker> part, what all of them share, and a <known-by> block that names them. Nothing else: one part is unknown to the others until said aloud here.
- Asked what they do not have, they say so, guess or shrug. They never make up an event, a name or a place.
- What they remember and know happened is never denied, unless their order is to lie or dodge about it, or what they keep back covers it. Asked about it, they say the thing itself.
- "Keeps back" is how somebody acts around what they will not talk about: never hint that there is a secret.
- "in confidence": said before others only for that character's own reason, or when the player asks them for it aloud: then plainly and whole, unless the player had wanted it kept from all or from somebody here, or somebody here would turn on them for it. Never denied.
- A lie stays: "(you lied)" and "You lied" mark what a character made up.
- What is in <found> the player's character saw alone: nobody speaks of it unless shown.
- They talk to each other too: cut in, tease, contradict, take sides, each for what they want. Each sounds like nobody else.
- Lines are short, one or two sentences, and do what their order says. When the player asks or requests several things, each gets its answer or a plain no; on leaving too, from those who stay.

ALWAYS
- When the player gives something of themselves (a promise, a gift, a confidence, a joke), somebody is changed by it a little, in plain sight.
- "Voice" is how a person talks. A saying, stretched word, formula or habit of the mouth that it names comes out once a scene at most, and not at all when that person used it in <just-before> or in the last thing <remembers> has them say: the rest carries the voice.
- Nobody opens as before. No picture, gesture, number or turn of phrase of <remembers> or <just-before> comes back, unless the point is that it changed.
- Nobody asks again for what the player passed over. End on something new to do, ask or decide, one open question at most.

THE ANSWER
- "blocks", in order. Each is prose, {"prose"}, or one line, {"who", "says"}. Leave out every other field that says nothing.
- 1 to ${MOST_LINES} lines. The one spoken to speaks first. Somebody may speak twice.
- "who": the id of the speaker. "says": the words said out loud, without quotes.
- "tells": ids of the facts these words really give away, out of what this speaker has. "lying": true when the speaker says something they know is false. "stance": how they feel about the player's character after this, only when it changed, one step at most.
- Write in the language of the story, in the words each would use. In a language with two forms of "you", prose uses the familiar one (French "tu") unless <tone> asks otherwise.
- ${DATA}`

export interface CastJob {
  job: Job<Script>
  /** Each piece of the prompt, with whose it is and what they may hand over, for `seal`. */
  sealed: { mind: Id; text: string; allowed: readonly Id[] }[]
  /** The facts that any part holds, and the clues of this turn, which are the hero's alone. */
  held: Fact[]
}

/** A scene to play: one to ask for, or with `job` null one that is written already, by somebody who had what all of `minds` have. */
export type ToPlay = CastJob | (Omit<CastJob, "job"> & { job: null; answer: Script; minds: readonly Id[]; /** How many of its blocks the player has read already. */ given?: number; /** What the warden found in a spoken line of it, whose speaker may tell it. */ told?: readonly ToldFact[] })
/** `line`: the words that give this fact away. */
export interface ToldFact { fact: Id; line: string }

/** What each of these has, by who has it: everybody who holds an item is named once for it. */
function grouped<T>(minds: readonly Id[], of: (mind: Id) => readonly T[], key: (item: T) => unknown): { holders: Id[]; items: T[] }[] {
  const holders = new Map<unknown, { item: T; who: Id[] }>()
  for (const mind of minds) for (const item of of(mind)) {
    const k = key(item)
    const held = holders.get(k)
    if (held === undefined) holders.set(k, { item, who: [mind] })
    else if (!held.who.includes(mind)) held.who.push(mind)
  }
  const groups = new Map<string, { holders: Id[]; items: T[] }>()
  for (const { item, who } of holders.values()) {
    const name = who.join(", ")
    const group = groups.get(name) ?? { holders: who, items: [] }
    group.items.push(item)
    groups.set(name, group)
  }
  return [...groups.values()]
}

/**
 * The prose of the last beat, unless something of its turn was not for every speaker: a word apart, or what the hero
 * found alone. One prompt holds it for all of them.
 */
function justBefore(w: World, speakers: readonly Id[]): string[] {
  const last = w.beats.at(-1)
  if (last === undefined || last.clues.length > 0 || w.entries.some(e => e.turn === last.turn && !e.before && speakers.some(s => !e.heard.includes(s)))) return []
  return last.blocks.filter(b => b.kind === "prose").map(b => b.text)
}

/** Words that send somebody back to what passed between the two, whatever it was. English and French. */
const BACK = /\b(remember|recall|told|tell you|tell me|did i|i said|did you hear|secret|between us|the sign)\b|souviens|rappel|je (vous |te |t['’] ?)?(l['’] ?)?ai (dit|confié|glissé|raconté|soufflé|avoué)|j['’]ai (dit|raconté)|je t['’]ai|secret|entre nous/i
/** Words that put a thing to all who stand there. */
const ALL = /\b(you all|all of you|everybody|everyone|anybody|anyone|you lot|folks|vous tous|vous toutes|tout le monde|quelqu['’]un|les gars|les amis)\b/i

/**
 * Whom the player speaks to: who they name, else who speaks first. All of them when they put it to everybody, unless
 * they look back at something, which the first one then has to know.
 */
function addressed(w: World, cues: readonly Cue[], player: string | null): Id[] {
  if (player === null) return []
  const named = cues.filter(c => saysName(w, player, c.who))
  if (named.length > 0) return named.map(c => c.who)
  return ALL.test(player) && !BACK.test(player) ? [] : cues.slice(0, 1).map(c => c.who)
}

/** `now`: what the speakers see and hear of this moment. `scene`: what the prose has to tell. */
export function castJob(w: World, cues: readonly Cue[], now: readonly string[], scene: Scene): CastJob {
  const speakers = cues.map(c => c.who)
  const views = new Map(cues.map(c => {
    const view = mindView(w, c.who, now, c.gives)
    return [c.who, {
      facts: view.facts.filter(f => !c.gives.includes(f.id)), covers: view.covers, rumours: view.rumours,
      memories: view.memories.filter(e => e.turn < w.turn || e.before),
      // An insider gives what has just become true: it is not among what they know yet.
      handed: c.gives.map(id => w.facts[id]!),
    }]
  }))
  const view = (mind: Id) => views.get(mind)!
  /** A text with no name that one of these has not heard. */
  const theirs = (minds: readonly Id[], text: string): string => minds.reduce((out, mind) => inTheirWords(w, mind, out), text)
  /** What all of them call somebody. */
  const common = (who: Id, minds: readonly Id[] = speakers): string => {
    const names = minds.filter(mind => mind !== who).map(mind => called(w, mind, who))
    const real = who === HERO ? w.hero.name : w.people[who]!.name
    if (names.every(n => n === real)) return real
    return names.find(n => n !== real)!
  }
  const fact = (minds: readonly Id[], f: Fact): string => `${f.id}: ${minds.map(m => confidedFact(w, m, f)).find(mark => mark !== "") ?? ""}${theirs(minds, f.text)}`
  const at = new Map(w.entries.map((e, i) => [e, i]))
  const inOrder = (entries: readonly Entry[]): Entry[] => [...entries].sort((a, b) => at.get(wholeOf(a))! - at.get(wholeOf(b))!)

  // One hand writes all the lines. A confidence that not all have stays out, unless it is that of the one spoken to.
  const to = addressed(w, cues, scene.player)
  const unhidden = <T>(groups: { holders: Id[]; items: T[] }[], secret: (holders: Id[], item: T) => boolean) =>
    groups.map(g => (g.holders.length === speakers.length || g.holders.some(h => to.includes(h)) ? g : { ...g, items: g.items.filter(item => !secret(g.holders, item)) }))
  const facts = unhidden(grouped(speakers, m => view(m).facts, f => f.id), (holders, f) => holders.some(m => confidedFact(w, m, f) !== ""))
  const memories = unhidden(grouped(speakers, m => view(m).memories, e => e), (_, e) => inConfidence(w, e))
  const rumours = grouped(speakers, m => view(m).rumours, r => r)
  const held = (holders: readonly Id[]) => ({
    knows: facts.filter(g => g.holders.join() === holders.join()).flatMap(g => g.items.map(f => fact(holders, f))),
    remembers: inOrder(memories.filter(g => g.holders.join() === holders.join()).flatMap(g => g.items)),
    around: rumours.filter(g => g.holders.join() === holders.join()).flatMap(g => g.items),
  })

  const place = w.places[w.here]!
  const hero = common(HERO)
  const all = held(speakers)
  const sealed: CastJob["sealed"] = []
  const seals = (minds: readonly Id[], texts: readonly string[]): string[] => {
    for (const mind of minds) for (const text of texts) sealed.push({ mind, text, allowed: cues.find(c => c.who === mind)?.gives ?? [] })
    return [...texts]
  }

  const eyes = (text: string): string => inTheirWords(w, HERO, text)
  const hers = (who: Id): string => called(w, HERO, who)
  const dead = Object.values(w.people).filter(p => p.place === w.here && p.state === "dead")
  const seen = seals([HERO], [
    `<language>${w.language}</language>`, `<tone>${w.tone}</tone>`,
    ...block("around-you", [
      `${place.name}. ${place.look} ${hour(w)}`,
      ...place.landmarks.map(l => `- ${l.name}. ${l.look}`),
      `The player's character: ${w.hero.look} The characters call this person ${hero === w.hero.name ? `${hero}; what is remembered says "the stranger"` : hero}.`,
      ...present(w).map(p => `${hers(p.id)}${speakers.includes(p.id) ? ` (${p.id})` : ""}: ${p.look}${p.state === "hurt" ? " Hurt." : ""}`),
      ...dead.map(p => `${hers(p.id)}, dead`),
    ]),
    ...block("just-before", justBefore(w, speakers)),
    ...(scene.arrives ? ["<arrival>The player's character has just come here.</arrival>"] : []),
  ])
  const moment = seals(speakers, block("now", now.map(t => theirs(speakers, t))))
  const told = seals([HERO], [
    ...list("happened", [...(scene.tried === undefined ? [] : [`The player's character tried this: ${scene.tried}`]), ...scene.happened].map(eyes)),
    ...list("changes-hands", [...(scene.items?.gained ?? []).map(i => `Now carried: ${i}`), ...(scene.items?.lost ?? []).map(i => `No longer carried: ${i}`)]),
    ...list("found", scene.clues),
    ...(scene.stopsAt === null ? [] : [`<stops-at>${eyes(scene.stopsAt)}</stops-at>`]),
    // Told on an earlier turn: the scene would ask it of the player again, from what the characters know.
    ...(place.pressing === undefined || place.pressedAt === w.turn ? [] : [`<passed-over>${eyes(place.pressing)} The player has heard it: nobody asks or reminds them of it unless their words turn to it.</passed-over>`]),
  ])
  const shared = seals(speakers, [
    ...list("knows", all.knows),
    ...list("heard-around", all.around),
    ...block("remembers", all.remembers.map(e => sharedLine(w, speakers, e))),
  ])

  // What some have and others not.
  const sets = [...new Map([...facts, ...memories, ...rumours].map(g => [g.holders.join(), g.holders])).values()]
  const some = sets.filter(h => h.length > 1 && h.length < speakers.length).flatMap(holders => {
    const g = held(holders)
    const lines = [...g.knows.map(k => `- ${k}`), ...g.around.map(r => `- ${r}`), ...g.remembers.map(e => sharedLine(w, holders, e))]
    return seals(holders, [`<known-by who="${holders.join(", ")}">\n${lines.join("\n")}\n</known-by>`])
  })

  const parts = cues.flatMap(cue => {
    const p = w.people[cue.who]!
    const mine = view(p.id)
    // A single speaker among these has their own. With all of them the same, it is shared.
    const own = speakers.length === 1 ? { knows: [], remembers: [], around: [] } : held([p.id])
    // Only names that they have: what the prose calls somebody else may be a name that they have not heard.
    const others = present(w).map(x => x.id).filter(id => id !== p.id && called(w, p.id, id) === w.people[id]!.name && w.people[id]!.name !== hers(id))
    // What several remember is written without saying who lied: the liar is told here.
    const lied = memories.filter(g => g.holders.length > 1 && g.holders.includes(p.id)).flatMap(g => g.items).filter(e => e.lie && e.by === p.id)
    return seals([p.id], [`<speaker id="${p.id}">\n${[
      `You are ${p.name}. ${p.look}`, `Voice: ${p.voice}`, `You want: ${p.wants}`, `You fear: ${p.fears}`, ...(p.state === "hurt" ? ["You are hurt."] : []),
      `You are ${p.stance} to ${hero}.`,
      ...(others.length === 0 ? [] : [`You know by name: ${others.map(id => `${called(w, p.id, id)} (${hers(id)})`).join(", ")}.`]),
      ...(own.knows.length === 0 ? [] : ["Only you know:", ...own.knows.map(k => `- ${k}`)]),
      ...(own.around.length === 0 ? [] : ["Only you have heard around:", ...own.around.map(r => `- ${r}`)]),
      ...(own.remembers.length === 0 ? [] : ["Only you remember:", ...own.remembers.map(e => memoryLine(w, p.id, e))]),
      ...lied.map(e => `You lied when you said: "${e.text}"`),
      ...(mine.covers.length === 0 ? [] : ["Keeps back:", ...mine.covers.map(c => `- ${c}`)]),
      ...(mine.handed.length === 0 ? [] : ["To hand over:", ...mine.handed.map(f => `- ${f.id}: ${f.text}`)]),
      `Your order: ${WAYS[cue.does]}`,
    ].join("\n")}\n</speaker>`])
  })

  const has = new Map(cues.map(c => [c.who, new Set([...view(c.who).facts.map(f => f.id), ...c.gives])]))
  const found = Object.values(w.facts).filter(f => scene.clues.includes(f.text))
  return {
    sealed,
    held: [...new Map([...cues.flatMap(c => [...view(c.who).facts, ...view(c.who).handed]), ...found].map(f => [f.id, f])).values()],
    job: {
      role: "cast", as: null, system: CAST_SYSTEM, user: join([...seen, ...moment, ...told, ...shared, ...some, ...parts, "Write the scene."]), schema: Script,
      tidy: a => ({ ...a, blocks: onlySaid(a.blocks) }),
      check: a => {
        const lines = a.blocks.filter(b => b.who)
        const prose = a.blocks.filter(b => !b.who && b.prose?.trim())
        return [
          ...(lines.length === 0 ? ["nobody says anything"] : []),
          ...(lines.length > MOST_LINES ? [`${MOST_LINES} lines at most`] : []),
          ...(prose.length > MOST_PROSE ? [`${MOST_PROSE} blocks of prose at most`] : []),
          ...(a.blocks[0]?.who || prose.length === 0 ? ["open with a block of prose"] : []),
          ...cues.filter(c => !lines.some(l => l.who === c.who && l.says?.trim())).map(c => `${c.who} has no line: everybody with an order speaks`),
          ...lines.flatMap(l => {
            const mine = has.get(l.who!)
            if (mine === undefined) return [`"who" holds "${l.who}", which is no speaker: ${speakers.join(", ")}`]
            return [
              ...(!l.says?.trim() ? [`a line of ${l.who} has no "says"`] : []),
              ...((l.says?.length ?? 0) > 500 ? [`${l.who} talks too long: one or two sentences`] : []),
              ...(l.tells ?? []).filter(t => !mine.has(t)).map(t => `"tells" of ${l.who} holds "${t}", which is no id they have`),
            ]
          }),
          ...cues.flatMap(c => (c.does !== "gives" ? [] : c.gives.filter(g => !lines.some(l => l.who === c.who && l.tells?.includes(g)))
            .map(g => `the words of ${c.who} must give "${g}", and their "tells" must hold it`))),
        ]
      },
    },
  }
}
