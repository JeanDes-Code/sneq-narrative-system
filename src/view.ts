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

/** So many words in a row are not there by chance: no line of the recorded scenes shared more than 6 with a memory it had not heard. */
const RUN = 7
export const plainWords = (s: string): string[] => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []

/** Whether `text` has a run of words out of `theirs` that nothing in `own` has too. */
export function repeats(text: string, theirs: readonly string[], own: readonly string[]): boolean {
  const said = plainWords(text)
  if (said.length < RUN || theirs.length === 0) return false
  const [from, mine] = [theirs, own].map(texts => texts.map(t => ` ${plainWords(t).join(" ")} `))
  return said.slice(RUN - 1).some((_, i) => {
    const run = ` ${said.slice(i, i + RUN).join(" ")} `
    return from!.some(t => t.includes(run)) && !mine!.some(t => t.includes(run))
  })
}

/** Everything this mind was there for, oldest first. A faction hears its members after the time a report takes. */
export function heardBy(w: World, mind: Id): Entry[] {
  const faction = w.factions[mind]
  if (faction === undefined) return w.entries.filter(e => e.heard.includes(mind))
  return w.entries.filter(e => e.time + faction.report <= w.time && e.heard.some(h => faction.members.includes(h)))
}

/** The facts a mind has, a faction's reports included. */
export function factsOf(w: World, mind: Id): Fact[] {
  const own = Object.entries(w.knows[mind] ?? {})
  const faction = w.factions[mind]
  if (faction === undefined) return own.map(([id]) => w.facts[id]!)
  const reported = faction.members.flatMap(m => Object.entries(w.knows[m] ?? {}).filter(([, k]) => k.how !== "always" && k.time + faction.report <= w.time))
  // In the order it reached the faction: a prompt takes the newest.
  const reached = [...own.map(([id, k]) => [id, k.time] as const), ...reported.map(([id, k]) => [id, k.time + faction.report] as const)].sort((a, b) => a[1] - b[1])
  return [...new Set(reached.map(([id]) => id))].map(id => w.facts[id]!)
}

/** What this person keeps back now: covered, not known to the hero, and not allowed out this time. */
export const keptBack = (w: World, p: Person, allowed: readonly Id[] = []): Id[] =>
  Object.keys(p.covers).filter(f => !knows(w, HERO, f) && !allowed.includes(f))

const RECENT = 12
/** Characters kept for what was seen from out of earshot. Such a line is rare and shares no word with a question about it. */
const APART = 2000
/** Characters kept for what passed between the hero and this person alone. It is asked about in words it does not share. */
const ALONE = 3000
/** Characters of older lines, about 1500 tokens. */
const OLDER = 6000
/** Characters of the facts noted in play that a mind gets, about 500 tokens, and how many of the newest are among them. */
const NOTED = 2500
const NEWEST = 4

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

// Words of place, number and movement that any account of two people going apart may use, whatever they said.
const EVERYDAY = ("one two three first last down up out into over under after before back off away again then now here there still just only " +
  "put get got go going gone come came take took stand sit " +
  "un deux trois premier dernier bas haut dehors apres avant loin encore puis ici la juste seulement mis mettre va aller vient venir prend prendre")

/** The rarer words that `line` has in common with what was said, those of `allowed` aside. As the search cuts them. */
export function sharedWords(line: string, said: readonly string[], allowed: readonly string[]): string[] {
  const free = new Set([EVERYDAY, ...allowed].flatMap(terms))
  const spoken = new Set(said.flatMap(terms))
  return [...new Set(terms(line))].filter(t => spoken.has(t) && !free.has(t))
}

/** The words around the player's own count this much: there are many of them, and they are about the room. */
const AROUND = 0.1
/** How much the rare words of the best hits count in the second search, and how many hits and words. */
const AGAIN = { weight: 0.5, hits: 3, words: 8 }

type Searched = Pick<Entry, "turn" | "text" | "heard">
interface Turn<T extends Searched = Searched> { turn: number; entries: T[]; terms: string[][]; length: number; near: boolean }

/** How often each turn holds each word asked for, and in how many turns each of those words is. */
function count<T extends Turn>(turns: readonly T[], asked: ReadonlyMap<string, unknown>) {
  const held = new Map<string, number>()
  const found = turns.map(turn => {
    const counts = new Map<string, number>()
    for (const list of turn.terms) for (const t of list) if (asked.has(t)) counts.set(t, (counts.get(t) ?? 0) + 1)
    for (const t of counts.keys()) held.set(t, (held.get(t) ?? 0) + 1)
    return { turn, counts }
  })
  const rarity = (t: string): number => Math.log(1 + (turns.length - (held.get(t) ?? 0) + 0.5) / ((held.get(t) ?? 0) + 0.5))
  return { found, rarity }
}

/** BM25, so that a rare word weighs more than a common one. Of two turns that fit as well, somebody here was in one: it wins, else the newest. */
function rank<T extends Turn>(turns: readonly T[], wanted: ReadonlyMap<string, number>): T[] {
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
function search<E extends Searched>(entries: readonly E[], cue: string | readonly string[], near: readonly Id[]): Turn<E>[] {
  const [first = "", ...around] = typeof cue === "string" ? [cue] : cue
  const wanted = new Map<string, number>()
  for (const t of around.flatMap(terms)) wanted.set(t, AROUND)
  for (const t of terms(first)) wanted.set(t, 1)
  if (wanted.size === 0) return []

  const turns = new Map<number, Turn<E>>()
  for (const e of entries) {
    let turn = turns.get(e.turn)
    if (turn === undefined) turns.set(e.turn, turn = { turn: e.turn, entries: [], terms: [], length: 0, near: false })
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
 * says. `near`: whoever is here, whose turns win a tie.
 */
export function recall(entries: readonly Entry[], cue: string | readonly string[], recent = RECENT, older = OLDER, near: readonly Id[] = [], size = (e: Entry): number => e.text.length): Entry[] {
  let cut = Math.max(0, entries.length - recent)
  // A question and its answer are two entries of one turn: they stay together.
  while (cut > 0 && entries[cut - 1]!.turn === entries[cut]?.turn) cut--
  const back = new Set<Entry>()
  let room = older
  for (const turn of search(entries.slice(0, cut), cue, near)) {
    // Each line has its break too.
    const length = turn.entries.reduce((sum, e) => sum + size(e) + 1, 0)
    if (length > room) continue
    room -= length
    for (const e of turn.entries) back.add(e)
  }
  return [...entries.slice(0, cut).filter(e => back.has(e)), ...entries.slice(cut)]
}

/** The turn in which the chronicler noted this fact. Null: an author or the architect wrote it. */
export function notedIn(fact: Fact): number | null {
  const turn = /^turn(\d+)\./.exec(fact.id)
  return turn === null ? null : Number(turn[1])
}

/**
 * The facts a prompt has room for, in the order given, which is oldest first. Those that are `always` in cost nothing.
 * The newest of the others are in, then those that the cue brings back, or with no words to search for the next newest.
 * A fact whose turn is `recalled` already is said once there, so it waits for the others. The mind still has all of
 * them: only its prompt is shorter.
 */
export function pickFacts(facts: readonly Fact[], cue: string | readonly string[], always: (f: Fact) => boolean, recalled: ReadonlySet<number>, room = NOTED, newest = NEWEST): Fact[] {
  const rest = facts.filter(f => !always(f))
  const picked = new Set<Fact>()
  const take = (f: Fact): void => {
    const length = f.id.length + f.text.length + 5
    if (picked.has(f) || length > room) return
    room -= length
    picked.add(f)
  }
  for (let i = rest.length - 1; i >= Math.max(0, rest.length - newest); i--) take(rest[i]!)
  const asked = typeof cue === "string" ? cue : cue.join("")
  const best = asked === "" ? [...rest].reverse()
    : search(rest.map((f, i) => ({ turn: i, text: f.text, heard: [] })), cue, []).map(t => rest[t.turn]!)
  const twice = (f: Fact): boolean => recalled.has(notedIn(f) ?? -1)
  for (const f of best) if (!twice(f)) take(f)
  for (const f of best) if (twice(f)) take(f)
  return facts.filter(f => picked.has(f) || always(f))
}

/**
 * What passed between the hero and this one person: turn by turn, those marked as in confidence, newest first, then the
 * others that only the two of them heard, as far as there is room. The rest can still be searched.
 */
function between(w: World, mind: Id, heard: readonly Entry[], size: (e: Entry) => number): Set<Entry> {
  const marked = new Map<number, Entry[]>()
  const only = new Map<number, Entry[]>()
  for (let i = heard.length - 1; i >= 0; i--) {
    const e = heard[i]!
    if (e.apart || e.turn >= w.turn) continue
    const into = confided(w, e) !== "" ? marked : e.heard.length === 2 && e.heard.includes(HERO) ? only : null
    if (into === null) continue
    const turn = into.get(e.turn)
    if (turn === undefined) into.set(e.turn, [e])
    else turn.push(e)
  }
  const out = new Set<Entry>()
  let room = ALONE
  for (const turn of [...marked.values(), ...only.values()]) {
    const length = turn.reduce((sum, e) => sum + size(e) + 1, 0)
    if (length > room) continue
    room -= length
    for (const e of turn) out.add(e)
  }
  return out
}

/** Characters kept for what the hero has said of themselves, about 2300 tokens. Only when they speak of themselves again. */
const SELF = 9000
// English and French only: in another language code cannot tell, and what was said of oneself is looked at each time.
const KNOWN = /^\s*(en|fr)(\b|g|a)/i
const ONESELF = /(?<!\p{L})(i|me|my|mine|myself|je|moi|mon|ma|mes|mien|mienne)(?!\p{L})|(?<!\p{L})[jm]['’]/iu
/** Whether the player now speaks of themselves: the first of the cue, or what they typed this turn. */
function ofThemselves(w: World, cue: string | readonly string[]): boolean {
  if (!KNOWN.test(w.language)) return true
  if (ONESELF.test(typeof cue === "string" ? cue : cue[0] ?? "")) return true
  for (let i = w.entries.length - 1; i >= 0 && w.entries[i]!.turn === w.turn; i--) {
    const e = w.entries[i]!
    if (e.kind === "did" && ONESELF.test(e.typed ?? e.text)) return true
  }
  return false
}

// One line for one piece of one entry, so that all who have it have the same line.
const pieces = new WeakMap<Entry, Map<string, Entry>>()
const wholes = new WeakMap<Entry, Entry>()
/** The entry a memory is a piece of, or the memory itself. */
export const wholeOf = (e: Entry): Entry => wholes.get(e) ?? e

/**
 * The hero's line cut to the piece that says something of them, as it was said. A director's account can put it in other
 * words: the piece counts only when what was heard holds each of its words, and else the whole line stands.
 */
function piece(e: Entry, text: string): Entry {
  const held = new Set(terms(e.text))
  if (!terms(text).every(t => held.has(t))) return e
  let of = pieces.get(e)
  if (of === undefined) pieces.set(e, of = new Map())
  let out = of.get(text)
  if (out === undefined) {
    of.set(text, out = { turn: e.turn, time: e.time, place: e.place, kind: "said", by: HERO, text, heard: e.heard })
    wholes.set(out, e)
  }
  return out
}

/**
 * What the hero has said of themselves to this mind, on turns that `memories` does not hold already. No word of it needs
 * to be said again. When it does not all fit: what shares words with the cue, then the oldest, which nothing else brings back.
 */
function ofSelf(w: World, heard: readonly Entry[], cue: string | readonly string[], recalled: ReadonlySet<number>, size: (e: Entry) => number): Entry[] {
  const wanted = (w.selves ?? []).filter(s => s.turn < w.turn && !recalled.has(s.turn))
  if (wanted.length === 0 || !ofThemselves(w, cue)) return []
  const did = new Map<number, Entry>()
  for (const e of heard) if (e.kind === "did" && !did.has(e.turn)) did.set(e.turn, e)
  const lines = [...new Set(wanted.flatMap(s => {
    const e = did.get(s.turn)
    return e === undefined ? [] : [piece(e, s.text)]
  }))]
  const first = search(lines.map((e, i) => ({ turn: i, text: e.text, heard: [] })), cue, []).map(t => lines[t.turn]!)
  const out: Entry[] = []
  let room = SELF
  for (const e of new Set([...first, ...lines])) {
    if (size(e) + 1 > room) continue
    room -= size(e) + 1
    out.push(e)
  }
  return out
}

/** What a prompt for this mind is built from. `factsOf` has all that it knows: here are those there is room for. */
export function mindView(w: World, mind: Id, cue: string | readonly string[] = "", allowed: readonly Id[] = []): MindView {
  const person = w.people[mind]
  const back = person === undefined ? [] : keptBack(w, person, allowed)
  const heard = heardBy(w, mind)
  const size = (e: Entry): number => memoryLine(w, mind, e).length
  // The newest of those have their room. An older one can still be searched for.
  const apart = new Set<Entry>()
  let room = APART
  for (const e of heard.filter(e => e.apart).reverse()) {
    if (size(e) + 1 > room) continue
    room -= size(e) + 1
    apart.add(e)
  }
  const alone = person === undefined ? new Set<Entry>() : between(w, mind, heard, size)
  const own = (e: Entry): boolean => apart.has(e) || alone.has(e)
  const recalled = new Set(recall(heard.filter(e => !own(e)), cue, RECENT, OLDER, [], size))
  const kept = heard.filter(e => own(e) || recalled.has(e))
  const said = person === undefined ? [] : ofSelf(w, heard, cue, new Set(kept.map(e => e.turn)), size)
  // In the order it all happened: a piece stands where its line did.
  const at = new Map(heard.map((e, i) => [e, i]))
  const memories = said.length === 0 ? kept : [...kept, ...said].sort((a, b) => at.get(wholeOf(a))! - at.get(wholeOf(b))!)
  return {
    facts: pickFacts(factsOf(w, mind).filter(f => !back.includes(f.id)), cue, f => notedIn(f) === null || allowed.includes(f.id), new Set(memories.map(e => e.turn))),
    covers: back.map(f => person!.covers[f]!),
    memories,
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

const escaped = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
const whole = (words: string): RegExp => new RegExp(`(?<!\\p{L})(?:${words})(?!\\p{L})`, "gu")
const wordsOf = (name: string): string[] => name.split(/[^\p{L}\p{M}'’-]+/u).filter(x => x !== "")

/**
 * The words of somebody's name that say who is meant when they stand alone, such as a first name: a capital, three letters
 * or more, in nobody else's name, and no part of what this person is called by those who do not know the name.
 */
function ownWords(w: World, who: Id): string[] {
  const name = who === HERO ? w.hero.name : w.people[who]!.name
  const rest = [...(who === HERO ? [] : [w.hero.name, w.people[who]!.called]), ...Object.keys(w.people).filter(id => id !== who).map(id => w.people[id]!.name)]
  const taken = new Set(rest.flatMap(wordsOf).map(x => x.toLowerCase()))
  return wordsOf(name).filter(x => /^\p{Lu}/u.test(x) && [...x].length >= 3 && !taken.has(x.toLowerCase()))
}

/** Whether a text gives somebody's name: all of it, or a word of it that can only mean them. */
export function saysName(w: World, text: string, who: Id): boolean {
  if (holds(text, who === HERO ? w.hero.name : w.people[who]!.name)) return true
  return ownWords(w, who).some(x => whole(escaped(x)).test(text))
}

/** Speech set off by quotes in the player's words. */
export const SPOKEN = /"([^"]*)"|“([^”]*)”|«([^»]*)»/g

/** What the player's words say aloud, and what stands before it: what is quoted, or what follows a colon. Null when they set nothing off. */
export function speechOf(text: string): { lead: string; words: string } | null {
  const quoted = [...text.matchAll(SPOKEN)]
  if (quoted.length > 0) return { lead: text.slice(0, quoted[0]!.index), words: quoted.map(m => m[1] ?? m[2] ?? m[3]!).join(" ").trim() }
  const at = text.search(/:\s/)
  return at < 0 ? null : { lead: text.slice(0, at), words: text.slice(at + 1).trim() }
}

/** The names of somebody that the words may use for them, as a pattern. */
const naming = (w: World, who: Id): string => [w.people[who]!.name, ...ownWords(w, who)].filter(n => n !== "").map(escaped).join("|")

/** Whether the words call somebody by name ("Dorrit, that thing", "I murmur to Dorrit: ..."), and do not only speak of them. */
export const calls = (w: World, text: string, who: Id): boolean =>
  new RegExp(`(?<![\\p{L}\\p{N}])(?:${naming(w, who)})\\s*(?:[,:!?]|["“«]|$)`, "iu").test(text)

/** Whether these words set speech off and say that it is for somebody: the name right before it, or after "to". */
export function speaksTo(w: World, text: string, who: Id): boolean {
  const lead = speechOf(text)?.lead.trim()
  return lead !== undefined && new RegExp(`(?:(?<![\\p{L}])(?:to|à)\\s+(?:${naming(w, who)})(?![\\p{L}\\p{N}'’])|(?<![\\p{L}\\p{N}])(?:${naming(w, who)}),?$)`, "iu").test(lead)
}

const nameOf = (w: World, who: Id): string => (who === HERO ? w.hero.name : w.people[who]!.name)

/** A line of the director or of the record, with the names that `mind` has not heard put as what they would call them. */
export function inTheirWords(w: World, mind: Id, text: string): string {
  const instead = new Map<string, string>()
  // Two can have one name. Who has heard it of the one can hear it.
  const known = new Set([HERO, ...Object.keys(w.people)].filter(id => id === mind || called(w, mind, id) === nameOf(w, id)).map(id => nameOf(w, id)))
  for (const id of [HERO, ...Object.keys(w.people)]) {
    if (id === mind) continue
    const real = nameOf(w, id)
    const theirs = called(w, mind, id)
    if (real !== "" && !known.has(real) && theirs !== real) for (const said of [real, ...ownWords(w, id)]) instead.set(said, theirs)
  }
  if (instead.size === 0) return text
  // One pass, the longer first: a full name goes as one, and what is put in is not read again.
  const names = whole([...instead.keys()].sort((a, b) => b.length - a.length).map(escaped).join("|"))
  return text.replace(names, (said, at: number, all: string) => {
    const theirs = instead.get(said)!
    return /(?:^|[.!?…]["”»]?\s+)$/.test(all.slice(0, at)) ? theirs.charAt(0).toUpperCase() + theirs.slice(1) : theirs
  })
}

const CONFIDENCE = "[in confidence, out of the others' hearing] "

// The line kept for those who stood by, of each turn that has one. Read once, then only what was added.
const aparts = new WeakMap<Entry[], { read: number; of: Map<number, Entry> }>()
function apartOf(w: World, turn: number): Entry | undefined {
  let index = aparts.get(w.entries)
  if (index === undefined) aparts.set(w.entries, index = { read: 0, of: new Map() })
  for (; index.read < w.entries.length; index.read++) {
    const e = w.entries[index.read]!
    if (e.apart) index.of.set(e.turn, e)
  }
  return index.of.get(turn)
}

/** The mark of what passed out of the hearing of somebody who was there, else "". The line kept for them tells which. */
function confided(w: World, e: Entry): string {
  const apart = apartOf(w, e.turn)
  return apart !== undefined && !e.apart && e.place === apart.place && !e.heard.some(h => apart.heard.includes(h)) ? CONFIDENCE : ""
}

/** Whether this line passed between the hero and only some of those who were there, or from before between them. */
export const inConfidence = (w: World, e: Entry): boolean => e.before === true || confided(w, e) !== ""

/** A fact noted in a turn that this mind had in confidence. */
export function confidedFact(w: World, mind: Id, fact: Fact): string {
  const turn = notedIn(fact)
  const apart = turn === null ? undefined : apartOf(w, turn)
  return apart === undefined || apart.heard.includes(mind) ? "" : CONFIDENCE
}

/** The turns whose confidences are among these memories and facts. What all heard of the same turn is none of it, but a fact with the words of a note is. */
export function givenIn(w: World, memories: readonly Entry[], facts: readonly Fact[]): ReadonlySet<number> {
  const tells = (f: Fact): boolean => Object.keys(w.people).some(id => confidedFact(w, id, f) !== "")
    || w.entries.some(e => e.before === true && e.turn === notedIn(f) && sharedWords(e.text, [f.text], [w.hero.name, ...Object.values(w.people).map(p => p.name)]).some(t => t.length >= 5))
  return new Set([...memories.filter(e => inConfidence(w, e)).map(e => e.turn), ...facts.filter(tells).flatMap(f => notedIn(f) ?? [])])
}

export function memoryLine(w: World, mind: Id, e: Entry): string {
  const ago = w.time - e.time
  const when = ago < 1 ? "" : ago < 24 ? `[${Math.round(ago)} h ago] ` : `[${Math.round(ago / 24)} days ago] `
  // What was seen from too far to hear is told to whoever saw it as their own. A faction only has it from them.
  if (e.apart && w.factions[mind] === undefined) return `${when}You saw this yourself, from out of earshot: ${inTheirWords(w, mind, e.text)}`
  if (e.before) return `${when}Between you and the stranger, from before: ${inTheirWords(w, mind, e.text)}`
  // An act is written with "the stranger" in it.
  if (e.kind !== "said" || e.by === null) return `${confided(w, e)}${when}${e.apart ? inTheirWords(w, mind, e.text) : e.text}`
  const who = called(w, mind, e.by)
  return `${confided(w, e)}${when}${who === "you" ? "You said" : `${who.charAt(0).toUpperCase()}${who.slice(1)} said`}: "${e.text}"${e.lie && e.by === mind ? " (you lied)" : ""}`
}

/** A line that several remember, for one prompt that speaks for all of them: by name, and with no name that one of them lacks. */
export function sharedLine(w: World, minds: readonly Id[], e: Entry): string {
  const theirs = (text: string): string => minds.reduce((out, mind) => inTheirWords(w, mind, out), text)
  const ago = w.time - e.time
  const when = ago < 1 ? "" : ago < 24 ? `[${Math.round(ago)} h ago] ` : `[${Math.round(ago / 24)} days ago] `
  if (e.apart) return `${when}Seen from out of earshot: ${theirs(e.text)}`
  if (e.before) return `${when}Between them and the stranger, from before: ${theirs(e.text)}`
  if (e.kind !== "said" || e.by === null) return `${confided(w, e)}${when}${e.text}`
  const real = e.by === HERO ? w.hero.name : w.people[e.by]?.name
  const names = minds.filter(mind => mind !== e.by).map(mind => called(w, mind, e.by!))
  const who = names.find(n => n !== real) ?? real ?? called(w, minds[0]!, e.by)
  return `${confided(w, e)}${when}${who.charAt(0).toUpperCase()}${who.slice(1)} said: "${e.text}"`
}

/** The same line for the director, who knows everybody by id and every lie for what it is. */
export function memoryLineFor(w: World, e: Entry): string {
  if (e.before) return `From before, between ${w.hero.name} and ${e.heard.filter(h => h !== HERO).join(", ")}: ${e.text}`
  if (e.kind === "did") return `${confided(w, e)}${w.hero.name}: ${e.text}`
  return `${confided(w, e)}${e.kind === "seen" || e.by === null ? e.text : `${e.by === HERO ? w.hero.name : e.by}: "${e.text}"${e.lie ? " (a lie)" : ""}`}`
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
