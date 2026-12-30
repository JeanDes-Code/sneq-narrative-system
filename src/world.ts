/**
 * The world: what is true, who knows it, and what happened. Plain JSON, no model, no clock, no dice.
 *
 * A world is never edited. It is the fold of a seed and a list of events, so a save can be replayed, inspected and
 * undone. `apply` is the only function that changes one.
 */

import { wordsSaid } from "./spoken.js"

export type Id = string
export const HERO = "hero"

/** Coldest first. A stance moves one step at a time. */
export const STANCES = ["hostile", "wary", "neutral", "warm", "loyal"] as const
export type Stance = (typeof STANCES)[number]

/**
 * A thing that is true, or that may turn out to be. `tells`: phrases that would give it away. `brings`: people nobody could
 * see, who are there from the moment it is laid bare, such as the boy in the crate.
 */
export interface Fact { id: Id; text: string; tells: string[]; about: Id[]; brings?: Id[] }

/**
 * Something nobody has decided yet. Each option is the id of a fact; one of them will be true. The question settles the
 * first time the hero learns one of them, and never changes after that. `insiders`: who knew all along, by option.
 */
export interface Question { id: Id; asks: string; options: { fact: Id; insiders: Id[] }[]; settled: Id | null }

/**
 * Something that can be found at a landmark or on a person. `fits`: the facts it agrees with. Finding it rules out every
 * other option of their question. `free`: looking is enough. Otherwise it takes a check.
 */
export interface Clue { id: Id; at: Id; text: string; fits: Id[]; free: boolean; found: boolean }

export interface Landmark { id: Id; name: string; look: string }
export interface Place {
  id: Id; name: string; look: string; landmarks: Landmark[]; visited: boolean
  /** Where what will not wait stands here, as the director last said it. */
  pressing?: string
  /** The turn it began to press, and the turn it was last told or ended. */
  pressedSince?: number
  pressedAt?: number
}

export type PersonState = "well" | "hurt" | "dead" | "gone"
export interface Person {
  id: Id; name: string
  /** What someone would call them before hearing the name: "the tall watchman". */
  called: string
  look: string; voice: string; wants: string; fears: string
  place: Id | null; state: PersonState; stance: Stance
  /** The secrets they keep: fact id to what others see them do about it. The cover never gives the secret away. */
  covers: Record<Id, string>
  follows: boolean
  /** When they last walked out of where the hero was, until they are with the hero again. */
  left?: { turn: number; time: number }
}

/** One step of a scheme. `does` becomes true when the step is taken. `sign`: what anyone at `place` can notice. */
export interface SchemeStep { does: string; tells: string[]; sign: string; place: Id }
export interface Faction {
  id: Id; name: string; wants: string; members: Id[]
  /** Hours before the faction learns what a member saw or heard. */
  report: number
  scheme: { goal: string; every: number; steps: SchemeStep[]; at: number; last: number }
}

/** Something that happened in front of people. `heard` is everyone who could see or hear it, and nobody else will know of it. */
export interface Entry {
  turn: number; time: number; place: Id
  /** did: an act of the hero, with the words spoken in it. */
  kind: "said" | "seen" | "did"
  by: Id | null; text: string; heard: Id[]
  /** What the player typed, where `text` is the director's account of it. For the host and the record: no prompt renders it. */
  typed?: string
  /** The speaker knows this is false. Only the speaker and the director are ever told. */
  lie?: boolean
  /** What somebody who stood by saw of a private act. It is no part of the act: those in on it never get it. */
  apart?: true
  /** Something the hero and this person already had between them, which the player's words told. It is no part of the turn. */
  before?: true
}

/** Talk that a faction puts about. People at `place` have heard it from `arrives` on. */
export interface Rumour { by: Id; text: string; place: Id; arrives: number }

export interface Hero { name: string; look: string; past: string; skills: string[]; items: string[] }

export interface Check {
  tries: string; why: string
  /** One of the traits of the game, when it has some: "might", "wits". */
  trait: string | null
  skill: string | null; difficulty: string; on: Id
  /** Facts and clues a success earns. */
  wins: Id[]
  /** Written before the roll, so that nobody bends the result. */
  stakes: { won: string; lost: string; cost: string; boon: string }
  /** Who can see and hear it, or null for everyone there. */
  seenBy: Id[] | null
  /** Someone else there who speaks up about the result. */
  onlooker: Id | null
}
/** A moment the host plays on a screen of its own: a fight, a lock, a rest. */
export interface Handoff { screen: string; against: Id | null; why: string; goal: string }
export type Pending = ({ kind: "check" } & Check) | ({ kind: "handoff" } & Handoff)

/** What the player is shown for one turn. */
export interface Beat {
  turn: number
  blocks: ({ kind: "prose"; text: string } | { kind: "line"; by: Id; name: string; text: string })[]
  /** The Game Master speaking to the player, out of the story. */
  answer: string | null
  clues: string[]
  roll: string | null
  pending: PublicPending | null
}
export type PublicPending =
  | { kind: "check"; tries: string; why: string; trait: string | null; skill: string | null }
  | ({ kind: "handoff" } & Handoff)

export type How = "always" | "saw" | "told" | "found" | "won"
export interface Known { how: How; from: Id | null; time: number }

export interface World {
  name: string; language: string; tone: string
  hero: Hero; here: Id
  /** Hours since the story began. */
  time: number
  turn: number
  facts: Record<Id, Fact>
  /** Options that play has ruled out. */
  ruledOut: Id[]
  questions: Record<Id, Question>
  clues: Record<Id, Clue>
  places: Record<Id, Place>
  people: Record<Id, Person>
  factions: Record<Id, Faction>
  /** Mind id to fact id to how they know. */
  knows: Record<Id, Record<Id, Known>>
  /** Mind id to the ids of people whose name they have heard. */
  names: Record<Id, Id[]>
  entries: Entry[]
  rumours: Rumour[]
  /** What people told the hero, true or not. */
  claims: { turn: number; by: Id; text: string }[]
  /**
   * The pieces of the player's words that say something of the hero, by turn, as the chronicler copied them out. Who has
   * one is who heard the hero that turn. A save from before them has none.
   */
  selves?: { turn: number; text: string }[]
  /** Signs that no beat has shown yet. */
  due: { place: Id; text: string; /** Only the hero notices. */ quiet?: boolean }[]
  pending: Pending | null
  /** Checks that failed, and how much the hero knew then. The same try waits until they know more. */
  failed: { on: Id; skill: string | null; learned: number }[]
  beats: Beat[]
  /** The last request the host sent, so that a retry gets the same beat. */
  request: { id: string; body: string } | null
}

export type Event =
  | { k: "turn"; request: { id: string; body: string } | null }
  | { k: "entry"; entry: Entry }
  | { k: "learn"; mind: Id; fact: Id; how: How; from: Id | null }
  | { k: "fact"; fact: Fact; knownBy: Id[]; how: How }
  | { k: "clue"; clue: Id }
  | { k: "name"; mind: Id; of: Id }
  | { k: "travel"; to: Id }
  | { k: "move"; who: Id; to: Id | null; follows: boolean }
  | { k: "stance"; who: Id; to: Stance }
  | { k: "state"; who: Id; to: PersonState }
  | { k: "items"; gained: string[]; lost: string[] }
  | { k: "time"; hours: number }
  | { k: "scheme"; faction: Id; advanced: boolean }
  | { k: "rumour"; rumour: Rumour }
  | { k: "claim"; by: Id; text: string }
  | { k: "self"; text: string }
  | { k: "press"; place: Id; text: string | null }
  | { k: "pending"; pending: Pending | null }
  | { k: "failed"; on: Id; skill: string | null; learned: number }
  | { k: "place"; seed: PlaceSeed }
  /** What the director answered in the fields of the host. The world does not read it. */
  /** `leaks`: the free lines among them that give a secret away. The host leaves them out. */
  | { k: "host"; value: unknown; leaks?: string[] }
  | { k: "beat"; beat: Beat }

/** A place as an author or the architect writes it. */
export interface PlaceSeed {
  place: Omit<Place, "visited">
  /** `absent`: nobody can see them until a fact brings them. */
  people: (Omit<Person, "place" | "state" | "follows"> & { knows: Id[]; absent?: boolean })[]
  facts: Fact[]
  questions: Omit<Question, "settled">[]
  clues: Omit<Clue, "found">[]
}
/** A whole campaign before the first word. */
export interface Seed {
  name: string; language: string; tone: string
  hero: Hero; start: Id
  places: PlaceSeed[]
  factions: (Omit<Faction, "scheme"> & { scheme: Omit<Faction["scheme"], "at" | "last">; knows: Id[] })[]
}

/** Those who walked out and whom the story can still bring back. */
export const away = (w: World): Person[] =>
  Object.values(w.people).filter(p => p.left !== undefined && p.place !== w.here && p.state !== "gone" && p.state !== "dead")

/** The living people the hero can see. */
export const present = (w: World, place: Id = w.here): Person[] =>
  Object.values(w.people).filter(p => p.place === place && p.state !== "gone" && p.state !== "dead")
export const minds = (w: World): Id[] => [HERO, ...Object.keys(w.people), ...Object.keys(w.factions)]
export const knows = (w: World, mind: Id, fact: Id): boolean => w.knows[mind]?.[fact] !== undefined

export const questionOf = (w: World, fact: Id): Question | undefined =>
  Object.values(w.questions).find(q => q.options.some(o => o.fact === fact))

/** true: canon. open: it may still turn out so. false: play has ruled it out. */
export function truth(w: World, fact: Id): "true" | "open" | "false" {
  const q = questionOf(w, fact)
  if (q === undefined) return w.facts[fact] === undefined ? "false" : "true"
  if (q.settled !== null) return q.settled === fact ? "true" : "false"
  return w.ruledOut.includes(fact) ? "false" : "open"
}

/** A clue can still be found while one thing it agrees with can still be true. */
export const clueLives = (w: World, c: Clue): boolean => !c.found && c.fits.some(f => truth(w, f) !== "false")

function learn(w: World, mind: Id, fact: Id, how: How, from: Id | null): void {
  const known = (w.knows[mind] ??= {})
  known[fact] ??= { how, from, time: w.time }
  // A fact that names somebody tells their name. When it was told, only the words that were said can.
  const { text, about } = w.facts[fact]!
  if (how !== "told") for (const p of about) if (w.people[p] !== undefined && holds(text, w.people[p].name)) name(w, mind, p)
  if (mind === HERO) settle(w, fact)
}

function name(w: World, mind: Id, of: Id): void {
  const heard = (w.names[mind] ??= [])
  if (!heard.includes(of)) heard.push(of)
}

// The hero has seen it: from now on it is so, it always was, and those who were in on it knew.
function settle(w: World, fact: Id): void {
  const q = questionOf(w, fact)
  if (q === undefined || q.settled !== null) return
  if (w.ruledOut.includes(fact)) throw new Error(`fact ${fact} was ruled out and cannot come true`)
  q.settled = fact
  for (const mind of q.options.find(o => o.fact === fact)!.insiders) learn(w, mind, fact, "always", null)
}

function addPlace(w: World, seed: PlaceSeed): void {
  w.places[seed.place.id] = { ...seed.place, visited: false }
  for (const f of seed.facts) w.facts[f.id] = f
  for (const q of seed.questions) w.questions[q.id] = { ...q, settled: null }
  for (const c of seed.clues) w.clues[c.id] = { ...c, found: false }
  for (const { knows: _, absent, ...p } of seed.people) w.people[p.id] = { ...p, place: absent ? null : seed.place.id, state: "well", follows: false }
  // People found together know each other's names.
  const together = seed.people.filter(p => !p.absent)
  for (const p of together) for (const x of together) name(w, p.id, x.id)
  for (const p of seed.people) for (const f of p.knows) learn(w, p.id, f, "always", null)
}

/** The record with nothing but words in what people said: a world from before that was so has gestures in its lines. */
export const heardOnly = (entries: readonly Entry[]): Entry[] => entries.flatMap(e => {
  if (e.kind !== "said" || e.by === HERO) return [e]
  const text = wordsSaid(e.text)
  return text === e.text ? [e] : text === "" ? [] : [{ ...e, text }]
})

/** The world after one event. The one given is left as it was. */
export function apply(before: World, events: readonly Event[]): World {
  const w = structuredClone(before)
  for (const e of events) applyTo(w, e)
  return w
}

/** The same, on a copy the caller owns. */
export function applyTo(w: World, e: Event): void {
  switch (e.k) {
    case "turn": w.turn += 1; w.request = e.request; return
    case "entry": w.entries.push(...heardOnly([e.entry])); return
    case "learn": learn(w, e.mind, e.fact, e.how, e.from); return
    case "fact":
      w.facts[e.fact.id] = e.fact
      for (const m of e.knownBy) learn(w, m, e.fact.id, e.how, null)
      return
    case "clue": {
      const c = w.clues[e.clue]!
      c.found = true
      // What does not agree with the evidence can no longer be true.
      for (const q of Object.values(w.questions)) {
        if (q.settled !== null || !q.options.some(o => c.fits.includes(o.fact))) continue
        for (const o of q.options) if (!c.fits.includes(o.fact) && !w.ruledOut.includes(o.fact)) w.ruledOut.push(o.fact)
      }
      return
    }
    case "name": name(w, e.mind, e.of); return
    case "travel":
      w.here = e.to
      w.places[e.to]!.visited = true
      for (const p of Object.values(w.people)) if (p.follows && p.state !== "dead" && p.state !== "gone") p.place = e.to
      for (const p of Object.values(w.people)) if (p.place === e.to) delete p.left
      return
    case "move": {
      const p = w.people[e.who]!
      if (e.to === w.here) delete p.left
      else if (p.place === w.here) p.left = { turn: w.turn, time: w.time }
      Object.assign(p, { place: e.to, follows: e.follows })
      return
    }
    case "stance": w.people[e.who]!.stance = e.to; return
    case "state": w.people[e.who]!.state = e.to; if (e.to === "dead") w.people[e.who]!.follows = false; return
    case "items": w.hero.items = [...w.hero.items.filter(i => !e.lost.includes(i)), ...e.gained.filter(i => !w.hero.items.includes(i))]; return
    case "time": w.time += e.hours; return
    case "scheme": {
      const { scheme, id } = w.factions[e.faction]!
      scheme.last += scheme.every
      if (!e.advanced) return
      const taken = scheme.steps[scheme.at]!
      scheme.at += 1
      const fact: Fact = { id: `${id}.step${scheme.at}`, text: taken.does, tells: taken.tells, about: [id, taken.place] }
      w.facts[fact.id] = fact
      learn(w, id, fact.id, "always", null)
      w.due.push({ place: taken.place, text: taken.sign })
      return
    }
    case "rumour": w.rumours.push(e.rumour); return
    case "press": {
      const place = w.places[e.place]!
      if (e.text === null) {
        delete place.pressing
        delete place.pressedSince
      } else {
        if (place.pressing === undefined) place.pressedSince = w.turn
        place.pressing = e.text
      }
      place.pressedAt = w.turn
      return
    }
    case "claim": w.claims.push({ turn: w.turn, by: e.by, text: e.text }); return
    case "self": (w.selves ??= []).push({ turn: w.turn, text: e.text }); return
    case "pending": w.pending = e.pending; return
    case "failed": w.failed.push({ on: e.on, skill: e.skill, learned: e.learned }); return
    case "place": addPlace(w, e.seed); return
    case "host": return
    case "beat":
      w.beats.push(e.beat)
      if (e.beat.answer === null) w.due = w.due.filter(d => d.place !== w.here)
      return
  }
}

export function found(seed: Seed): World {
  const w: World = {
    name: seed.name, language: seed.language, tone: seed.tone, hero: structuredClone(seed.hero), here: seed.start, time: 0, turn: 0,
    facts: {}, ruledOut: [], questions: {}, clues: {}, places: {}, people: {}, factions: {}, knows: { [HERO]: {} }, names: { [HERO]: [] },
    entries: [], rumours: [], claims: [], due: [], pending: null, failed: [], beats: [], request: null,
  }
  for (const p of structuredClone(seed.places)) addPlace(w, p)
  for (const { knows: known, scheme, ...f } of structuredClone(seed.factions)) {
    w.factions[f.id] = { ...f, scheme: { ...scheme, at: 0, last: 0 } }
    for (const id of known) learn(w, f.id, id, "always", null)
  }
  w.places[seed.start]!.visited = true
  return w
}

const norm = (s: string): string => s.toLowerCase().replace(/[’‘]/g, "'").replace(/\s+/g, " ")
export const holds = (text: string, phrase: string): boolean => phrase !== "" && norm(text).includes(norm(phrase))

/** Everything wrong with a place, in words that its writer can act on. `w`: the world it joins. */
export function placeProblems(s: PlaceSeed, w: World | null, others: readonly PlaceSeed[] = []): string[] {
  const out: string[] = []
  const all = [s, ...others]
  const taken = new Set<Id>([HERO, ...(w === null ? [] : [...Object.keys(w.facts), ...Object.keys(w.questions), ...Object.keys(w.clues), ...Object.keys(w.places), ...minds(w)])])
  const own = [s.place.id, ...s.place.landmarks.map(l => l.id), ...s.people.map(p => p.id), ...s.facts.map(f => f.id), ...s.questions.map(q => q.id), ...s.clues.map(c => c.id)]
  for (const id of own) {
    if (taken.has(id)) out.push(`the id "${id}" is used twice`)
    taken.add(id)
  }
  const facts = new Set([...all.flatMap(p => p.facts.map(f => f.id)), ...Object.keys(w?.facts ?? {})])
  const people = new Set([...all.flatMap(p => p.people.map(x => x.id)), ...Object.keys(w?.people ?? {}), ...Object.keys(w?.factions ?? {})])
  const options = s.questions.flatMap(q => q.options.map(o => o.fact))
  const spots = new Set([s.place.id, ...s.place.landmarks.map(l => l.id), ...s.people.map(p => p.id)])
  const shown = [s.place.name, s.place.look, ...s.place.landmarks.flatMap(l => [l.name, l.look]), ...s.people.flatMap(p => [p.called, p.look, p.voice, p.wants, p.fears, ...Object.values(p.covers)])]
  for (const f of s.facts) {
    if (f.tells.length === 0) out.push(`fact "${f.id}" needs at least one tell`)
    for (const t of f.tells) if (shown.some(x => holds(x, t))) out.push(`the tell "${t}" of "${f.id}" shows in a look, a name, a want, a fear or a cover`)
    if (!s.clues.some(c => c.fits.includes(f.id)) && !s.people.some(p => p.knows.includes(f.id)) && !s.questions.some(q => q.options.some(o => o.fact === f.id && o.insiders.length > 0)))
      out.push(`nobody knows "${f.id}" and no clue points to it, so the hero could never learn it`)
  }
  for (const q of s.questions) {
    if (q.options.length < 2) out.push(`question "${q.id}" needs two options or more`)
    for (const o of q.options) {
      if (!facts.has(o.fact)) out.push(`question "${q.id}" names no fact: "${o.fact}"`)
      for (const i of o.insiders) if (!people.has(i)) out.push(`question "${q.id}" has an insider who does not exist: "${i}"`)
    }
  }
  for (const id of new Set(options)) if (options.filter(o => o === id).length > 1) out.push(`"${id}" is an option of two questions`)
  for (const c of s.clues) {
    if (!spots.has(c.at)) out.push(`clue "${c.id}" sits on nothing of this place: "${c.at}"`)
    if (c.fits.length === 0) out.push(`clue "${c.id}" fits no fact`)
    for (const f of c.fits) if (!facts.has(f)) out.push(`clue "${c.id}" fits no fact called "${f}"`)
  }
  for (const f of s.facts) for (const p of f.brings ?? []) if (!s.people.some(x => x.id === p && x.absent)) out.push(`fact "${f.id}" brings "${p}", who is not somebody absent from this place`)
  for (const p of s.people) {
    if (p.absent && !s.facts.some(f => f.brings?.includes(p.id))) out.push(`${p.id} is absent and no fact brings them`)
    if (holds(p.called, p.name)) out.push(`"called" of ${p.id} gives their name`)
    for (const f of p.knows) {
      if (!facts.has(f)) out.push(`${p.id} knows no fact called "${f}"`)
      if (options.includes(f)) out.push(`${p.id} cannot know "${f}" yet: it is open. Make them an insider of that option`)
    }
    for (const f of Object.keys(p.covers)) {
      const insider = s.questions.some(q => q.options.some(o => o.fact === f && o.insiders.includes(p.id)))
      if (!p.knows.includes(f) && !insider) out.push(`${p.id} covers "${f}" but does not know it`)
    }
  }
  return out
}

export function seedProblems(seed: Seed): string[] {
  const out = seed.places.flatMap((p, i) => placeProblems(p, null, seed.places.filter((_, j) => j !== i)))
  const places = new Set(seed.places.map(p => p.place.id))
  const ids = seed.places.flatMap(s => [s.place.id, ...s.people.map(p => p.id), ...s.facts.map(f => f.id), ...s.questions.map(q => q.id), ...s.clues.map(c => c.id)]).concat(seed.factions.map(f => f.id))
  for (const id of new Set(ids)) if (ids.filter(x => x === id).length > 1) out.push(`the id "${id}" is used in two places`)
  if (!places.has(seed.start)) out.push(`the story starts nowhere: "${seed.start}"`)
  const people = new Set(seed.places.flatMap(p => p.people.map(x => x.id)))
  const facts = new Set(seed.places.flatMap(p => p.facts.map(x => x.id)))
  const open = new Set(seed.places.flatMap(p => p.questions.flatMap(q => q.options.map(o => o.fact))))
  for (const f of seed.factions) {
    for (const m of f.members) if (!people.has(m)) out.push(`${f.id} has a member who does not exist: "${m}"`)
    for (const k of f.knows) if (!facts.has(k) || open.has(k)) out.push(`${f.id} cannot know "${k}"`)
    if (f.scheme.every <= 0) out.push(`the scheme of ${f.id} needs a time between steps`)
    for (const s of f.scheme.steps) {
      if (!places.has(s.place)) out.push(`a step of ${f.id} happens nowhere: "${s.place}"`)
      for (const t of s.tells) if (holds(s.sign, t)) out.push(`the sign "${s.sign}" of ${f.id} gives the step away`)
    }
  }
  return out
}
