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
/** Characters of older lines, about 1500 tokens. */
const OLDER = 6000

/** Whether spoken words give a fact word for word: one of its tells, or all of it. Other words are not for code to judge. */
export function carries(said: string, fact: Fact): boolean {
  return [fact.text, ...fact.tells].some(t => holds(said, t))
}

// Function words of English and French. Every turn holds them, so they say nothing about which turn is meant.
const PLAIN = new Set(("a an and are as at be been but by can did do does for from had has have he her him his how i if in is it its me my no not of on one or " +
  "our out she so that the their them then there they this to up us was we were what when where which who why will with would you your don t s m ll re ve d " +
  "au aux avec ce ces dans de des du elle en et est eux il ils je la le les leur lui ma mais me meme mes moi mon ne nos notre nous on ou par pas pour qu que " +
  "qui sa se ses son sur ta te tes toi ton tu un une vos votre vous c j l n y ete etre avoir as ai quoi cette cet").split(" "))

// Cutting a text into terms is most of the work of a search, and the same entries are searched on every turn.
const cut = new Map<string, string[]>()

/** A text as search terms: no case, no accents, no plural "s", the first five letters. Numbers and short names count. */
function terms(text: string): string[] {
  let out = cut.get(text)
  if (out === undefined) {
    const words = text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []
    out = words.filter(w => (w.length > 1 || /\p{N}/u.test(w)) && !PLAIN.has(w)).map(w => (w.length > 3 ? w.replace(/[sx]$/, "") : w).slice(0, 5))
    if (cut.size >= 50_000) cut.clear()
    cut.set(text, out)
  }
  return out
}

/** The words around the player's own count this much: there are many of them, and they are about the room. */
const AROUND = 0.1
/** How much the rare words of the best hits count in the second search, and how many hits and words. */
const AGAIN = { weight: 0.5, hits: 3, words: 8 }
/**
 * What a word in the keys of a turn counts, beside 1 for each time the turn holds it: a turn that says it comes first.
 * Keys answer the player's own words only. On what goes on around, they push turns that say the words down.
 */
const KEY = 0.25

interface Turn { turn: number; entries: Entry[]; terms: string[][]; keys: string[]; length: number; near: boolean }

/** How often each turn holds each word asked for, and in how many turns each of those words is. */
function count(turns: readonly Turn[], asked: ReadonlyMap<string, unknown>) {
  const held = new Map<string, number>()
  const found = turns.map(turn => {
    const counts = new Map<string, number>()
    for (const list of turn.terms) for (const t of list) if (asked.has(t)) counts.set(t, (counts.get(t) ?? 0) + 1)
    for (const t of turn.keys) if (asked.has(t) && !counts.has(t)) counts.set(t, KEY)
    for (const t of counts.keys()) held.set(t, (held.get(t) ?? 0) + 1)
    return { turn, counts }
  })
  const rarity = (t: string): number => Math.log(1 + (turns.length - (held.get(t) ?? 0) + 0.5) / ((held.get(t) ?? 0) + 0.5))
  return { found, rarity }
}

/** BM25, so that a rare word weighs more than a common one. Of two turns that fit as well, somebody here was in one: it wins, else the newest. */
function rank(turns: readonly Turn[], wanted: ReadonlyMap<string, number>): Turn[] {
  const { found, rarity } = count(turns, wanted)
  const mean = turns.reduce((sum, t) => sum + t.length, 0) / turns.length
  return found.map(({ turn, counts }) => {
    let score = 0
    for (const [t, n] of counts) score += wanted.get(t)! * rarity(t) * n * 2.2 / (n + 1.2 * (0.25 + 0.75 * turn.length / mean))
    return { turn, score }
  }).filter(x => x.score > 0)
    .sort((a, b) => b.score - a.score || Number(b.turn.near) - Number(a.turn.near) || b.turn.turn - a.turn.turn)
    .map(x => x.turn)
}

/**
 * The turns among these entries that bear on the cue, best first. A turn is searched whole, because a question and its
 * answer are two entries. The rare words of the best turns are then searched too, which reaches what was said about the
 * same thing in other words.
 */
function search(entries: readonly Entry[], cue: string | readonly string[], near: readonly Id[], keys: World["keys"]): Turn[] {
  const [first = "", ...around] = typeof cue === "string" ? [cue] : cue
  const wanted = new Map<string, number>()
  for (const t of around.flatMap(terms)) wanted.set(t, AROUND)
  for (const t of terms(first)) wanted.set(t, 1)
  if (wanted.size === 0) return []
  const own = new Set(terms(first))

  const turns = new Map<number, Turn>()
  for (const e of entries) {
    let turn = turns.get(e.turn)
    if (turn === undefined) turns.set(e.turn, turn = { turn: e.turn, entries: [], terms: [], keys: [...new Set((keys?.[e.turn] ?? []).flatMap(terms))].filter(t => own.has(t)), length: 0, near: false })
    const list = terms(e.text)
    turn.entries.push(e)
    turn.terms.push(list)
    turn.length += list.length
    turn.near ||= e.heard.some(h => near.includes(h))
  }
  const all = [...turns.values()]
  const more = new Map(rank(all, wanted).slice(0, AGAIN.hits).flatMap(t => t.terms.flat()).filter(t => !wanted.has(t)).map(t => [t, AGAIN.weight]))
  const { rarity } = count(all, more)
  for (const t of [...more.keys()].sort((a, b) => rarity(b) - rarity(a)).slice(0, AGAIN.words)) wanted.set(t, AGAIN.weight)
  return rank(all, wanted)
}

/**
 * The last things, and the older turns that the cue brings back, in the order it all happened. `cue`: the player's words,
 * then whatever else is going on. `older`: how many characters of older lines there is room for, each as long as `size`
 * says. `near`: whoever is here, whose turns win a tie. `keys`: the search words of the world, by turn: they are searched
 * with the turns that these entries are of, and never returned.
 */
export function recall(entries: readonly Entry[], cue: string | readonly string[], recent = RECENT, older = OLDER, near: readonly Id[] = [], size = (e: Entry): number => e.text.length, keys?: World["keys"]): Entry[] {
  const cut = Math.max(0, entries.length - recent)
  const back = new Set<Entry>()
  let room = older
  for (const turn of search(entries.slice(0, cut), cue, near, keys)) {
    // Each line has its break too.
    const length = turn.entries.reduce((sum, e) => sum + size(e) + 1, 0)
    if (length > room) continue
    room -= length
    for (const e of turn.entries) back.add(e)
  }
  return [...entries.slice(0, cut).filter(e => back.has(e)), ...entries.slice(cut)]
}

export function mindView(w: World, mind: Id, cue: string | readonly string[] = "", allowed: readonly Id[] = []): MindView {
  const person = w.people[mind]
  const back = person === undefined ? [] : keptBack(w, person, allowed)
  return {
    facts: factsOf(w, mind).filter(f => !back.includes(f.id)),
    covers: back.map(f => person!.covers[f]!),
    memories: recall(heardBy(w, mind), cue, RECENT, OLDER, [], e => memoryLine(w, mind, e).length, w.keys),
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
