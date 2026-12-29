/**
 * One call for everybody who speaks and hears the same thing, so that they can answer one another. Each has a part of
 * their own, with what only they have. What several have is written once, and says who.
 */

import { z } from "zod"
import type { Job } from "../seat.js"
import { called, confidedFact, inTheirWords, memoryLine, mindView, sharedLine } from "../view.js"
import { HERO, present, type Entry, type Fact, type Id, type World } from "../world.js"
import { Line, WAYS, type Cue } from "./actor.js"
import { block, DATA, hour, join, list } from "./shared.js"

export const Lines = z.object({ lines: z.array(z.object({ who: z.string(), ...Line.shape })) })
export type Lines = z.infer<typeof Lines>

/** How many lines a scene holds at most. */
export const MOST_LINES = 5

export const CAST_SYSTEM = `You play several characters in a tabletop role-playing story, for one moment: everybody who speaks now. You are these people. You are not a narrator and not an assistant.

WHO KNOWS WHAT
- Each character has a <speaker> part. A character knows what their own part holds, what is shared by all, and what a <known-by> block that names them holds. Nothing else.
- What is in one character's part is unknown to the others until it is said aloud in this scene. They do not hint at it, ask about it or act on it.
- When a character is asked about something they do not have, they do not know: they say so, guess, or shrug it off. Never make up an event, a name or a place as if somebody knew it.
- What they remember and know happened: never say it did not, unless that character is to lie or dodge, or what they keep back covers it. Asked about it, they say the thing itself, the name or the object.
- What is marked "in confidence" is not for other ears: said in front of others only for a reason of that character's own. Holding it back, they show that they remember ("not here") and never deny it.
- "Keeps back" is how a character acts around something they will not talk about. Play that. Never hint that there is a secret.
- A lie stays: "(you lied)" and "You lied" mark what a character made up before. They stay with it.

THE SCENE
- They talk to each other as well as to the stranger: they cut in, tease, contradict, take a side, each for what they want.
- Each sounds like nobody else: the reader could tell who speaks with the names taken out.
- A line is short, one or two sentences, the way people talk. Not everybody has to be clever or witty.
- When it fits, one of them puts something to the stranger that begs an answer. At most one question is left open at the end.
- Each does what their order says. Nobody says what the stranger does or feels.

THE ANSWER
- "lines": 1 to ${MOST_LINES}, in the order they are said. The one the stranger spoke to comes first. Somebody may speak twice.
- "who": the id of the speaker.
- "says": the words said out loud. null when nothing is said.
- "does": what others can see them do meanwhile, a few plain words with no subject, such as "wipes the same glass again". null when it is nothing worth a look.
- "tells": ids of the facts that these words really give away, out of what this speaker has, else []. "lying": true when the speaker says something they know is false.
- "stance": how the speaker feels about the stranger after this, when it changed, else null. It moves one step at most.
- Write in the language of the story, in words each would use.
- ${DATA}`

export interface CastJob {
  job: Job<Lines>
  /** Each piece of the prompt, with whose it is and what they may hand over, for `seal`. */
  sealed: { mind: Id; text: string; allowed: readonly Id[] }[]
  /** The facts that any part holds. */
  held: Fact[]
}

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

export function castJob(w: World, cues: readonly Cue[], now: readonly string[], shown = false): CastJob {
  const speakers = cues.map(c => c.who)
  const views = new Map(cues.map(c => {
    const view = mindView(w, c.who, now, c.gives)
    return [c.who, {
      facts: view.facts.filter(f => !c.gives.includes(f.id)), covers: view.covers, rumours: view.rumours,
      memories: view.memories.filter(e => e.turn < w.turn),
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
  const inOrder = (entries: readonly Entry[]): Entry[] => [...entries].sort((a, b) => at.get(a)! - at.get(b)!)

  const facts = grouped(speakers, m => view(m).facts, f => f.id)
  const memories = grouped(speakers, m => view(m).memories, e => e)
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
    for (const mind of minds) for (const text of texts) sealed.push({ mind, text, allowed: cues.find(c => c.who === mind)!.gives })
    return [...texts]
  }

  const shared = seals(speakers, [
    `<language>${w.language}</language>`,
    ...block("around-you", [
      `${place.name}. ${place.look} ${hour(w)}`,
      `${hero}: ${w.hero.look}${hero === w.hero.name ? ' What is remembered calls this person "the stranger".' : ""}`,
      ...present(w).map(p => `${common(p.id)}${speakers.includes(p.id) ? ` (${p.id})` : ""}: ${p.look}`),
    ]),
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
    const others = [HERO, ...present(w).map(x => x.id)].filter(id => id !== p.id && called(w, p.id, id) !== common(id))
    // What several remember is written without saying who lied: the liar is told here.
    const lied = memories.filter(g => g.holders.length > 1 && g.holders.includes(p.id)).flatMap(g => g.items).filter(e => e.lie && e.by === p.id)
    return seals([p.id], [`<speaker id="${p.id}">\n${[
      `You are ${p.name}. ${p.look}`, `Voice: ${p.voice}`, `You want: ${p.wants}`, `You fear: ${p.fears}`, ...(p.state === "hurt" ? ["You are hurt."] : []),
      `You are ${p.stance} to ${hero}.`,
      ...(others.length === 0 ? [] : [`You alone know by name: ${others.map(id => `${called(w, p.id, id)} (${common(id)})`).join(", ")}.`]),
      ...(own.knows.length === 0 ? [] : ["Only you know:", ...own.knows.map(k => `- ${k}`)]),
      ...(own.around.length === 0 ? [] : ["Only you have heard around:", ...own.around.map(r => `- ${r}`)]),
      ...(own.remembers.length === 0 ? [] : ["Only you remember:", ...own.remembers.map(e => memoryLine(w, p.id, e))]),
      ...lied.map(e => `You lied when you said: "${e.text}"`),
      ...(mine.covers.length === 0 ? [] : ["Keeps back:", ...mine.covers.map(c => `- ${c}`)]),
      ...(mine.handed.length === 0 ? [] : ["To hand over:", ...mine.handed.map(f => `- ${f.id}: ${f.text}`)]),
      `Your order: ${WAYS[cue.does]}`,
    ].join("\n")}\n</speaker>`])
  })

  const user = join([
    ...shared, ...some, ...parts,
    ...seals(speakers, block("now", now.map(t => theirs(speakers, t)))),
    ...(shown ? [`The player reads "does" as you write it, right after the speaker's name: start with the verb, in the third person, and speak of the stranger as "you" when the act is aimed at them, in the familiar form where the language has two (French "tu"). null when <now> already tells that act.`] : []),
  ])

  const has = new Map(cues.map(c => [c.who, new Set([...view(c.who).facts.map(f => f.id), ...c.gives])]))
  return {
    sealed,
    held: [...new Map(cues.flatMap(c => [...view(c.who).facts, ...view(c.who).handed]).map(f => [f.id, f])).values()],
    job: {
      role: "cast", as: null, system: CAST_SYSTEM, user, schema: Lines,
      check: a => [
        ...(a.lines.length === 0 ? ["nobody says or does anything"] : []),
        ...(a.lines.length > MOST_LINES ? [`${MOST_LINES} lines at most`] : []),
        ...a.lines.flatMap(l => {
          const mine = has.get(l.who)
          if (mine === undefined) return [`"who" holds "${l.who}", which is no speaker: ${speakers.join(", ")}`]
          return [
            ...(l.says === null && l.does === null ? [`a line of ${l.who} neither says nor does anything`] : []),
            ...(l.says !== null && l.says.length > 500 ? [`${l.who} talks too long: one or two sentences`] : []),
            ...l.tells.filter(t => !mine.has(t)).map(t => `"tells" of ${l.who} holds "${t}", which is no id they have`),
          ]
        }),
        ...cues.flatMap(c => (c.does !== "gives" ? [] : c.gives.filter(g => !a.lines.some(l => l.who === c.who && l.tells.includes(g)))
          .map(g => `the words of ${c.who} must give "${g}", and their "tells" must hold it`))),
      ],
    },
  }
}
