/**
 * What one mind has. Every prompt of an agent that speaks to the player, or for somebody, is built from here and from
 * nothing else, so what a mind does not know is not in its prompt. `seal` checks that on each call.
 */

import { HERO, holds, knows, type Entry, type Fact, type Id, type Person, type World } from "./world.js"

export interface MindView {
  facts: Fact[]
  /** How this mind acts about what it keeps back. Never what that is. */
  covers: string[]
  memories: Entry[]
  rumours: string[]
}

const factionsOf = (w: World, person: Id) => Object.values(w.factions).filter(f => f.members.includes(person))

/** Everything this mind was there for, oldest first. A faction hears its members after the time a report takes. */
export function heardBy(w: World, mind: Id): Entry[] {
  const faction = w.factions[mind]
  if (faction === undefined) return w.entries.filter(e => e.heard.includes(mind))
  return w.entries.filter(e => e.time + faction.report <= w.time && e.heard.some(h => faction.members.includes(h)))
}

/** The facts a mind has, a faction's reports included. */
export function factsOf(w: World, mind: Id): Fact[] {
  const own = Object.keys(w.knows[mind] ?? {})
  const faction = w.factions[mind]
  const reported = faction === undefined ? [] : faction.members.flatMap(m =>
    Object.entries(w.knows[m] ?? {}).filter(([, k]) => k.how !== "always" && k.time + faction.report <= w.time).map(([id]) => id))
  return [...new Set([...own, ...reported])].map(id => w.facts[id]!)
}

/** What this person keeps back now: covered, not known to the hero, and not allowed out this time. */
export const keptBack = (w: World, p: Person, allowed: readonly Id[] = []): Id[] =>
  Object.keys(p.covers).filter(f => !knows(w, HERO, f) && !allowed.includes(f))

const RECENT = 12
const OLDER = 6
const words = (s: string): Set<string> => new Set(s.toLowerCase().match(/\p{L}{4,}/gu) ?? [])

/** Whether spoken words give a fact: one of its tells, all of it, or half of its longer words. */
export function carries(said: string, fact: Fact): boolean {
  if ([fact.text, ...fact.tells].some(t => holds(said, t))) return true
  const wanted = [...words(fact.text)]
  const got = words(said)
  return wanted.length > 0 && wanted.filter(x => got.has(x)).length * 2 >= wanted.length
}

/** The last things, and the older ones that this moment brings back. */
export function recall(entries: readonly Entry[], cue: string, recent = RECENT, older = OLDER): Entry[] {
  const cut = Math.max(0, entries.length - recent)
  const wanted = words(cue)
  const back = entries.slice(0, cut)
    .map((e, i) => ({ i, score: [...words(e.text)].filter(x => wanted.has(x)).length }))
    .filter(x => x.score > 0).sort((a, b) => b.score - a.score || b.i - a.i).slice(0, older).map(x => x.i).sort((a, b) => a - b)
  return [...back.map(i => entries[i]!), ...entries.slice(cut)]
}

export function mindView(w: World, mind: Id, cue = "", allowed: readonly Id[] = []): MindView {
  const person = w.people[mind]
  const back = person === undefined ? [] : keptBack(w, person, allowed)
  return {
    facts: factsOf(w, mind).filter(f => !back.includes(f.id)),
    covers: back.map(f => person!.covers[f]!),
    memories: recall(heardBy(w, mind), cue),
    rumours: w.rumours.filter(r => r.arrives <= w.time && (mind === HERO ? r.place === w.here : person !== undefined && person.place === r.place)).map(r => r.text),
  }
}

/** What `mind` calls somebody: their name once heard, else what they look like. */
export function called(w: World, mind: Id, who: Id): string {
  if (who === HERO) return mind === HERO ? "you" : w.names[mind]?.includes(HERO) ? w.hero.name : "the stranger"
  const p = w.people[who]
  if (p === undefined) return w.factions[who]?.name ?? who
  if (mind === who) return "you"
  const shares = factionsOf(w, who).some(f => f.id === mind || f.members.includes(mind))
  return shares || w.names[mind]?.includes(who) ? p.name : p.called
}

/** A line of the director or of the record, with the names that `mind` has not heard put as what they would call them. */
export function inTheirWords(w: World, mind: Id, text: string): string {
  const ids = [HERO, ...Object.keys(w.people)].filter(id => id !== mind && !(id === HERO && mind === HERO))
  return ids.reduce((out, id) => {
    const real = id === HERO ? w.hero.name : w.people[id]!.name
    const theirs = called(w, mind, id)
    if (real === "" || theirs === real) return out
    const name = new RegExp(`(?<!\\p{L})${real.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?!\\p{L})`, "gu")
    return out.replace(name, (_, at: number, whole: string) =>
      (/(?:^|[.!?…]["”»]?\s+)$/.test(whole.slice(0, at)) ? theirs.charAt(0).toUpperCase() + theirs.slice(1) : theirs))
  }, text)
}

export function memoryLine(w: World, mind: Id, e: Entry): string {
  const ago = w.time - e.time
  const when = ago < 1 ? "" : ago < 24 ? `[${Math.round(ago)} h ago] ` : `[${Math.round(ago / 24)} days ago] `
  // An act is written with "the stranger" in it.
  if (e.kind !== "said" || e.by === null) return `${when}${e.text}`
  const who = called(w, mind, e.by)
  return `${when}${who === "you" ? "You said" : `${who.charAt(0).toUpperCase()}${who.slice(1)} said`}: "${e.text}"${e.lie && e.by === mind ? " (you lied)" : ""}`
}

/** The same line for the director, who knows everybody by id and every lie for what it is. */
export function memoryLineFor(w: World, e: Entry): string {
  if (e.kind === "did") return `${w.hero.name}: ${e.text}`
  return e.kind === "seen" || e.by === null ? e.text : `${e.by === HERO ? w.hero.name : e.by}: "${e.text}"${e.lie ? " (a lie)" : ""}`
}

export class SealError extends Error {
  constructor(readonly mind: Id, readonly fact: Id) {
    super(`a prompt for "${mind}" holds the text of "${fact}", which it does not have`)
    this.name = "SealError"
  }
}

/** Throws when a prompt holds a fact its reader does not have. It guards against a mistake in this library or a host. */
export function seal(w: World, mind: Id, prompt: string, allowed: readonly Id[] = []): void {
  const person = w.people[mind]
  const has = new Set(factsOf(w, mind).map(f => f.id))
  if (person !== undefined) for (const f of keptBack(w, person, allowed)) has.delete(f)
  for (const id of allowed) has.add(id)
  const heard = heardBy(w, mind)
  for (const f of Object.values(w.facts)) {
    // A short line can be in a prompt by chance, and what was said out loud in front of a mind is no secret to it.
    if (has.has(f.id) || f.text.length < 25 || !holds(prompt, f.text) || heard.some(e => holds(e.text, f.text))) continue
    throw new SealError(mind, f.id)
  }
}

/** What a browser may be given. No open question, no secret, no scheme, no difficulty. */
export interface PlayerView {
  name: string; language: string; time: number; turn: number
  hero: World["hero"]
  place: { id: Id; name: string; look: string; landmarks: { id: Id; name: string; look: string }[] }
  people: { id: Id; name: string; look: string; state: Person["state"] }[]
  places: { id: Id; name: string }[]
  journal: string[]
  /** What people said. Any of it may be a lie. */
  told: { by: string; text: string }[]
  beats: World["beats"]
}
export function playerView(w: World): PlayerView {
  const place = w.places[w.here]!
  return {
    name: w.name, language: w.language, time: w.time, turn: w.turn, hero: structuredClone(w.hero),
    place: { id: place.id, name: place.name, look: place.look, landmarks: structuredClone(place.landmarks) },
    people: Object.values(w.people).filter(p => p.place === w.here && p.state !== "gone").map(p => ({ id: p.id, name: called(w, HERO, p.id), look: p.look, state: p.state })),
    places: Object.values(w.places).filter(p => p.visited).map(p => ({ id: p.id, name: p.name })),
    journal: factsOf(w, HERO).map(f => f.text),
    told: w.claims.map(c => ({ by: called(w, HERO, c.by), text: c.text })),
    beats: structuredClone(w.beats),
  }
}
