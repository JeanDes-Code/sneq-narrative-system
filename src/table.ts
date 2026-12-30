/**
 * The table: one campaign being played. It asks each seat in turn, checks what comes back, and writes events. A turn is
 * saved whole or not at all, so a failed call leaves the story as it was and the player can try again.
 */

import { actorJob, type Cue, type Line } from "./agents/actor.js"
import { architectJob, toSeed } from "./agents/architect.js"
import { castJob, MOST_LINES, MOST_PROSE, Script, type CastJob, type ToldFact, type ToPlay } from "./agents/cast.js"
import { chroniclerJob } from "./agents/chronicler.js"
import { directorJob, MOST_SPEAKERS, type Plan } from "./agents/director.js"
import { factionJob } from "./agents/faction.js"
import { askedFirst, openedBy } from "./asked.js"
import { atRisk, confidences, keeperJob, letsOut, namesIt, saidAloud, theirOwn, type Spoken } from "./agents/keeper.js"
import { gapJob, narratorJob, type Scene, type Telling } from "./agents/narrator.js"
import { Ahead, partsOf, startsWith } from "./ahead.js"
import { apartFrom, atMost, broughtBack, leadOf, planOf, soloJob, SoloShape, type Solo } from "./agents/solo.js"
import { gives, hiddenFacts, plainLeaks, wardenJob, watcherJob, type Aside } from "./agents/warden.js"
import { hangs, sentencesOf } from "./sentences.js"
import { idOf, learned, spotsHere, unseen, vet, withIds } from "./plan.js"
import { twoDice, type Rules } from "./rules.js"
import { ask, DEFAULT_TIMEOUT, SeatError, type AskOptions, type CallRecord, type Job, type Seats, type Timeouts } from "./seat.js"
import { emptyShelf, type Shelf } from "./shelf.js"
import {
  applyTo, found, HERO, heardOnly, holds, knows, placeProblems, present, seedProblems, STANCES, truth,
  type Beat, type Entry, type Event, type Fact, type Id, type Pending, type PersonState, type PublicPending, type Seed, type Stance, type World,
} from "./world.js"
import { called, carries, factsOf, heardBy, inTheirWords, keptBack, repeats, saysName, seal, sharedWords, speaksTo, speechOf, SPOKEN } from "./view.js"

export interface Save { v: 1; seed: Seed; events: Event[] }

export interface TableOptions {
  seats: Seats
  rules?: Rules
  /** From 0 up to 1. Dice come from here and nowhere else. */
  random?: () => number
  timeoutMs?: Timeouts
  /**
   * Prose first and spoken lines after it, for a page that shows them apart. The narrator then works beside the actors:
   * it has no lines, and what somebody does is a short block of prose before their line.
   */
  linesLast?: boolean
  /** The `solo` seat answers without the brief thought. For a large model that plays well without it: a smaller one needs it. */
  soloAtOnce?: boolean
  /**
   * What the prompt of the `solo` seat keeps from turn to turn, so that a provider can read it from its cache. A table has
   * its own. A host that makes a new table for each turn makes one with `emptyShelf` for each game and gives it every time:
   * the table writes in it once a turn is kept. It can be stored as JSON.
   */
  shelf?: Shelf
  /** The beat, as soon as it can be shown. The record is still being tidied when this is called. */
  onBeat?: (beat: Beat) => void
  /**
   * A block of the turn as soon as it can be read, while the rest is still written. What is given here is final: it is
   * in the beat of the turn, unchanged, first and in the same order.
   */
  onBlock?: (block: Block) => void
  onCall?: (call: CallRecord) => void
  /** A seat failed and the story went on without it: in the beat, or in the record after it. */
  onTrouble?: (error: unknown) => void
}

type Block = Beat["blocks"][number]
/** A scene of the cast. `cut`: it broke off after a part of it was shown. */
type Written = Telling & { cut?: boolean; /** Its blocks are all of the scene, with those that the host has already. */ all?: boolean; /** What the hero called the speaker of each line when it was said. */ names?: string[] }
type Told = Script["blocks"][number]
/**
 * A scene for the warden. `mine`: what each speaker may tell. It fills the other two. `told`: the facts it finds in the
 * words of one who may tell them. `leans`: the prose that has one of these too, and stands only as long as they do.
 */
interface ToRead { blocks: Script["blocks"]; mine: (who: Id) => Id[]; told: ToldFact[]; leans: ToldFact[] }
/** The prose that is left with nobody to tell what it shows, once the lines in `out` are gone. */
const leaning = (scene: ToRead, out: readonly string[]): string[] => scene.leans.filter(l => !scene.told.some(t => t.fact === l.fact && !out.includes(t.line))).map(l => l.line)

/** What a screen of the host's own brings back. The lines are told as they are written. */
export interface ScreenResult { happened: string[]; harmed?: { who: Id; state: PersonState }[]; items?: { gained: string[]; lost: string[] }; hours?: number }

/** A fact somebody listed and whose words code cannot find in the line: the chronicler says whether it was told. */
interface Unsure { fact: Id; by: Id; ears: Id[] }
/** What the actors did, and what the player is shown because their words did not say it. */
interface Acted { /** Blocks that a wall stopped. */ stopped: string[]; lines: Scene["lines"]; shows: string[]; unsure: Unsure[]; /** The prose and the places of the lines, when the cast wrote the scene. */ written?: Written; /** Reported only if this run is the one that is kept. */ troubles: SeatError[] }

/** The narrator's call while it runs. It never rejects: the answer is looked at when the turn needs it. */
interface Bet { job: Job<Telling>; answer: Promise<{ told: Telling | null; failed: unknown }> }

/** What one call of the warden reads. `who`: the speaker, for a line of the scene that somebody says. */
interface Read { lines: { text: string; who: Id | null; scene: boolean }[]; aside: Aside | null; job: ReturnType<typeof wardenJob> }

/** The lines that code can tell are leaks by itself. In a line that says the player's words back, a tell the player wrote is none. */
function plainStops(hidden: readonly Fact[], lines: readonly string[], player: string | null, echoes: readonly string[]): string[] {
  const unsaid = player === null ? hidden : hidden.map(f => ({ ...f, text: holds(player, f.text) ? "" : f.text, tells: f.tells.filter(t => !holds(player, t)) }))
  return lines.filter(l => plainLeaks([l], echoes.includes(l) ? unsaid : hidden).length > 0)
}

/** The player wants to be told something: a question, or "tell Hanna what you saw". */
const ASKS = /[?？]|(?<!(?<!\p{L})(?:I|je|j['’]) ?)(?<!\p{L})(?:tell|remind|repeat|explain|describe|dis|dites|redis|redites|racontez?|rappelle[z]?|répète[z]?|répétez|expliquez?|décri[st]|décrivez)(?!\p{L})/iu

/** The director's word for what presses no more. */
const PRESSED = "over"
/** Turns between two tellings of what presses, unless time has passed: told on every turn, it nags. */
const PRESS_EVERY = 3

export class TableError extends Error { override name = "TableError" }

const UNSAID = (language: string) => (/^fr/i.test(language) ? "Cela, il faudra le découvrir en jouant." : "That is something to find out in play.")

/** What the others get of an act that has no line they may read: the player's own words are for the hero alone. */
const UNCLEAR = "The stranger does or says something that cannot be made out."

/** Speech set off by quotes. An apostrophe inside a word is none. */
const QUOTED = /["“”«»]|(^|[\s(])['‘][^'’]+['’](?![\p{L}])/u

/** The words that whoever stands by knows from looking: who is there, the place and what stands in it. */
function inSight(w: World): string[] {
  const place = w.places[w.here]!
  return [w.hero.name, "stranger", "étranger", "inconnu", ...present(w).flatMap(p => [p.name, p.called]), place.name, place.look, ...place.landmarks.flatMap(l => [l.name, l.look])]
}

/** Told to those who are in on a private act, so that they know it as one. */
const HUSHED = "The others present do not hear this."

/** That something was only put on: no eyes tell that. */
const PRETENCE = /(?<!\p{L})(?:pretend\p{L}*|semblant|fait mine|faisant mine)(?!\p{L})/iu

// Words of any act done apart. That the answer has one too says nothing.
const ACTING = "tout toute tous bas parle parler autre autres près main mains see look looking walk walks way hand hands close sight"

/** Work on a copy. Nothing is kept until `commit`. */
class Draft {
  readonly events: Event[] = []
  readonly unsure: Unsure[] = []
  /** The blocks the host has been given. */
  readonly handed: Block[] = []
  /** Who could see this turn, when it was played unseen: a new fact of the record goes to nobody else. */
  seenBy: Id[] | null = null
  /** What is still to be written down once the scene is shown. It never rejects. */
  later: (() => Promise<Entry>) | null = null
  /** The shelf as this turn leaves it. */
  shelf: Shelf | undefined
  constructor(readonly world: World) {}
  put(...events: Event[]): void {
    for (const e of events) { applyTo(this.world, e); this.events.push(structuredClone(e)) }
  }
}

export class Table {
  #world: World
  #events: Event[]
  #queue: Promise<unknown> = Promise.resolve()
  readonly #rules: Rules
  readonly #random: () => number
  readonly #ask: AskOptions
  /** A seat is named for those who speak together: a lone default provider does not count. */
  readonly #cast: boolean
  /** One call decides the turn and writes its scene. */
  readonly #solo: boolean

  readonly #shelf: Shelf

  readonly #seed: Seed | null

  private constructor(from: Seed | World, events: Event[], readonly options: TableOptions) {
    this.#events = events
    this.#seed = "facts" in from ? null : from
    this.#world = "facts" in from ? structuredClone(from) : replay(from, events)
    if ("facts" in from) this.#world.entries = heardOnly(this.#world.entries)
    this.#rules = options.rules ?? twoDice
    this.#shelf = options.shelf ?? emptyShelf()
    this.#random = options.random ?? Math.random
    this.#cast = typeof options.seats !== "function" && options.seats["cast"] !== undefined
    this.#solo = typeof options.seats !== "function" && options.seats["solo"] !== undefined
    this.#ask = { seats: options.seats, timeoutMs: options.timeoutMs ?? DEFAULT_TIMEOUT, onCall: options.onCall }
  }

  static create(seed: Seed, options: TableOptions): Table {
    const problems = seedProblems(seed)
    if (problems.length > 0) throw new TableError(`this world cannot be played:\n${problems.map(p => `- ${p}`).join("\n")}`)
    return new Table(structuredClone(seed), [], options)
  }
  static open(save: Save, options: TableOptions): Table {
    if (save.v !== 1) throw new TableError(`this save has version ${String(save.v)}, and this library reads version 1`)
    return new Table(structuredClone(save.seed), structuredClone(save.events), options)
  }

  /**
   * Plays on a world that the host keeps in its own save. `changes` says what the moves did, for the host to write down.
   * There is no `save` and no `undo` here: both are the host's.
   */
  static over(world: World, options: TableOptions): Table { return new Table(world, [], options) }

  /** Every event since this table was made or opened from nothing. */
  get changes(): Event[] { return structuredClone(this.#events) }
  get world(): World { return structuredClone(this.#world) }
  get save(): Save {
    if (this.#seed === null) throw new TableError("the host keeps this world: there is no save here")
    return structuredClone({ v: 1, seed: this.#seed, events: this.#events })
  }

  /** Sets the scene, before the player's first words. */
  open(): Promise<Beat> {
    return this.#turn(null, "open", async d => {
      if (d.world.beats.length > 0) throw new TableError("the story has begun already")
      return this.#tell(d, { player: null, happened: [], clues: [], lines: [], stopsAt: null, arrives: true })
    }, null)
  }

  /** What the player wrote, in any form: speech, an act, or a question to the Game Master. */
  say(text: string, request?: string): Promise<Beat> {
    if (text.trim() === "") throw new TableError("the player said nothing")
    return this.#turn(request ?? null, `say ${text}`, d => this.#play(d, text), text)
  }

  /** Throws the dice of the open check. */
  roll(request?: string): Promise<Beat> {
    return this.#turn(request ?? null, "roll", async d => {
      const { pending } = d.world
      if (pending?.kind !== "check") throw new TableError("no check is open")
      const { won, twist, shown } = this.#rules.roll(pending, d.world, this.#random)
      d.put({ k: "pending", pending: null })
      const { stakes, wins, on } = pending
      if (pending.seenBy !== null) d.seenBy = [...pending.seenBy, on]
      const result = [won ? stakes.won : stakes.lost, ...(twist === null ? [] : [stakes[twist]])].filter(s => s !== "")
      const signs = dueHere(d.world)
      const happened = [...result, ...signs]
      if (!won) d.put({ k: "failed", on, skill: pending.skill, learned: learned(d.world) })
      // Only those who could see the try see how it ends. The signs are for everybody.
      const near = present(d.world).map(p => p.id).filter(id => pending.seenBy === null || id === on || pending.seenBy.includes(id))
      this.#witness(d, result, near)
      this.#witness(d, signs)
      // Those who could not see the try saw it made apart, and what follows stays with the rest.
      const by = pending.seenBy === null || near.length === 0 ? [] : present(d.world).map(p => p.id).filter(id => !near.includes(id))
      if (by.length > 0) d.put({ k: "entry", entry: { turn: d.world.turn, time: d.world.time, place: d.world.here, kind: "seen", by: null, text: wentApart(d.world, near, by), heard: by, apart: true } })
      const clues = [...quietHere(d.world)]
      if (won) clues.push(... this.#findClues(d, wins.filter(id => d.world.clues[id] !== undefined)))
      const gives = won ? wins.filter(id => d.world.facts[id] !== undefined && truth(d.world, id) !== "false") : []
      const person = d.world.people[on]
      const able = person !== undefined && person.place === d.world.here && person.state !== "dead" && person.state !== "gone"
      const cues: Cue[] = able ? [{ who: on, does: gives.length > 0 ? "gives" : won ? "reacts" : "refuses", gives }] : []
      // With nobody to say it, the hero sees it for themselves.
      if (!able) for (const f of gives) {
        const brought = unseen(d.world, f)
        for (const mind of [HERO, ...near]) this.#learn(d, mind, f, "found", null)
        d.put(...brought.map((who): Event => ({ k: "move", who, to: d.world.here, follows: false })))
        happened.push(d.world.facts[f]!.text)
      }
      if (pending.onlooker !== null && near.includes(pending.onlooker)) cues.push({ who: pending.onlooker, does: "reacts", gives: [] })
      const scene: Scene = { player: null, happened, tried: pending.tries, clues: [...clues], lines: [], stopsAt: null, arrives: false }
      const speakers = this.#together(cues, near)
      const script = speakers.length === 0 ? null : castJob(d.world, speakers, by.length === 0 ? [] : [HUSHED], scene)
      let bet = script === null && this.options.linesLast === true ? this.#call(d.world, besideJob(d.world, scene, cues)) : null
      const { lines, shows, written } = this.#keep(d, await this.#speakers(d, script, cues, by.length === 0 ? happened : [HUSHED, ...happened], near).finally(() => bet?.answer))
      clues.push(...shows)
      // A scene that the cast could not write is told as without it.
      if (script !== null && written === undefined && this.options.linesLast === true) bet = this.#call(d.world, besideJob(d.world, scene, cues))
      return this.#tell(d, { ...scene, clues, lines }, shown, null, bet, written)
    }, null)
  }

  /** Brings back what happened on a screen of the host's own. */
  resolve(result: ScreenResult, request?: string): Promise<Beat> {
    return this.#turn(request ?? null, `resolve ${JSON.stringify(result)}`, async d => {
      if (d.world.pending?.kind !== "handoff") throw new TableError("no screen is open")
      for (const h of result.harmed ?? []) if (d.world.people[h.who] === undefined) throw new TableError(`there is nobody called "${h.who}"`)
      d.put({ k: "pending", pending: null })
      this.#witness(d, result.happened)
      d.put(...(result.harmed ?? []).map((h): Event => ({ k: "state", who: h.who, to: h.state })))
      if (result.items !== undefined) d.put({ k: "items", ...result.items })
      if (result.hours !== undefined) d.put({ k: "time", hours: result.hours })
      const signs = dueHere(d.world)
      this.#witness(d, signs)
      return this.#tell(d, { player: null, happened: [...result.happened, ...signs], clues: quietHere(d.world), lines: [], stopsAt: null, arrives: false })
    }, null)
  }

  /** Takes the last turn back, with everything it changed. False when there is none. */
  undo(): Promise<boolean> {
    return this.#inOrder(async () => {
      if (this.#seed === null) throw new TableError("the host keeps this world: there is nothing to undo here")
      const last = this.#events.findLastIndex(e => e.k === "turn")
      if (last < 0) return false
      this.#events = this.#events.slice(0, last)
      this.#world = replay(this.#seed, this.#events)
      return true
    })
  }

  // One thing at a time: a turn waits for the tidying of the last one.
  #inOrder<T>(work: () => Promise<T>): Promise<T> {
    const next = this.#queue.then(work, work)
    this.#queue = next.catch(() => undefined)
    return next
  }

  #commit(d: Draft): void {
    this.#events.push(...d.events)
    this.#world = structuredClone(d.world)
  }

  #turn(request: string | null, body: string, play: (d: Draft) => Promise<Beat>, player: string | null): Promise<Beat> {
    return this.#inOrder(async () => {
      const last = this.#world.request
      if (request !== null && last?.id === request) {
        if (last.body !== body) throw new TableError("this request was played already, with other words")
        return structuredClone(this.#world.beats.at(-1)!)
      }
      const d = new Draft(this.world)
      d.put({ k: "turn", request: request === null ? null : { id: request, body } })
      const beat = await play(d)
      this.#commit(d)
      if (d.shelf !== undefined) Object.assign(this.#shelf, d.shelf)
      this.options.onBeat?.(structuredClone(beat))
      if (beat.answer !== null) return structuredClone(beat)
      // Beside the chronicler: the player has the scene, and waits for neither.
      const watching = d.later?.()
      if (beat.blocks.length > 0) {
        const tidied = await this.#after(after => this.#chronicle(after, beat, player, d.seenBy, d.unsure))
        // With nobody to say what the lines gave, what the speaker meant to tell counts as told.
        if (!tidied) await this.#after(async after => this.#tellUnsure(after, d.unsure))
      }
      if (watching !== undefined) await this.#after(async after => after.put({ k: "entry", entry: await watching }))
      await this.#after(after => this.#factions(after))
      return structuredClone(beat)
    })
  }

  // What follows a beat never takes it back.
  async #after(work: (d: Draft) => Promise<void>): Promise<boolean> {
    const d = new Draft(this.world)
    try { await work(d) } catch (e) { this.options.onTrouble?.(e); return false }
    this.#commit(d)
    return true
  }

  /** Every call for one mind goes through here, so none is made with a prompt that says too much. */
  #as<T>(w: World, mind: Id, job: Job<T>, allowed: readonly Id[] = []): Promise<T> {
    seal(w, mind, job.user, allowed)
    return ask(job, this.#ask)
  }

  async #play(d: Draft, text: string): Promise<Beat> {
    const ahead = new Ahead(this.#ask)
    try { return await this.#playOut(d, text, ahead) } finally { ahead.end() }
  }

  async #playOut(d: Draft, text: string, ahead: Ahead): Promise<Beat> {
    const w = d.world
    if (w.pending?.kind === "handoff") throw new TableError(`the ${w.pending.screen} screen is open: send its result first`)
    const answer = await this.#decide(w, text, ahead)
    d.shelf = ahead.shelf
    const most = this.#cast || answer !== null ? MOST_SPEAKERS.together : MOST_SPEAKERS.apart
    const hosted = (p: Plan): string[] => this.#rules.host?.problems?.(withIds(w, p), w) ?? []
    const raw = answer !== null ? planOf(w, answer, s => idOf(w, s), text) : await ask(directorJob(w, text, this.#rules, p => [...vet(w, p, this.#rules, most).problems, ...hosted(p)], most), this.#ask)
    const { plan, vetted, moved } = this.#allowed(w, raw, most)
    // Somebody whom this very plan makes dead has no more to say.
    const speakers = plan.speakers.filter(c => !plan.harmed.some(h => h.who === c.who && h.state === "dead"))
    const hostLines = this.#hostLines(plan)
    // The event for the host waits for the warden, to carry what was stopped.
    const tellHost = (bad: readonly string[]): void => {
      if (plan.host === undefined) return
      const leaks = hostLines.filter(l => bad.includes(l))
      d.put({ k: "host", value: plan.host, ...(leaks.length === 0 ? {} : { leaks }) })
    }

    if (plan.heard === "question-to-gm") {
      const said = [...(plan.answer === null ? [] : [plan.answer]), ...hostLines]
      const bad = (await this.#leaks(w, said, text)) ?? said
      tellHost(bad)
      const answer = plan.answer !== null && !bad.includes(plan.answer) ? plan.answer : UNSAID(w.language)
      const beat: Beat = { turn: w.turn, blocks: [], answer, clues: [], roll: null, pending: shownPending(w.pending) }
      d.put({ k: "beat", beat })
      return beat
    }

    const { near, by, seenWith, then, safe, fallback, offered, told, tellsOf, shared, act, clues, echoes, free, aloof, sure } = this.#opening(d, plan, text, hostLines)
    // The warden reads the director's free lines while the characters already speak. If it finds something, they start over.
    const { check, handoff } = plan
    // What there is to notice here waits for the hero to come back when they are on their way out.
    const signs = plan.travel === null ? dueHere(w) : []
    const quiet = plan.travel === null ? quietHere(w) : []
    const cues: Cue[] = plan.travel === null ? speakers : []
    // What the act leaves behind, the actors' own part aside, once the lines in `bad` are out.
    const settle = (to: Draft, bad: readonly string[]) => {
      const kept = (s: string): string => (bad.includes(s) ? "" : s)
      const happens = plan.happens.filter(h => kept(h) !== "")
      const seen = seenWith(bad)
      this.#witness(to, signs)
      // As on a roll: what a private act changes is seen by those who could see it.
      this.#witness(to, happens, near)
      to.put(...plan.harmed.map((h): Event => ({ k: "state", who: h.who, to: h.state })))
      to.put(...plan.moves.map((m): Event => ({ k: "move", who: m.who, to: m.follows ? w.here : m.to, follows: m.follows })))
      const items = { gained: plan.items.gained.filter(i => kept(i) !== ""), lost: plan.items.lost }
      if (items.gained.length + items.lost.length > 0) to.put({ k: "items", ...items })
      if (plan.hours > 0) to.put({ k: "time", hours: plan.hours })
      if (plan.pressing === PRESSED) to.put({ k: "press", place: w.here, text: null })
      else if (moved !== null && !bad.includes(moved)) to.put({ k: "press", place: w.here, text: moved })
      let pending: Pending | null = null
      if (handoff !== null) pending = { kind: "handoff", ...handoff, why: kept(handoff.why), goal: kept(handoff.goal) }
      else if (check !== null) {
        const { tries, why, won, lost, cost, boon, ...rest } = check
        pending = { kind: "check", ...rest, tries: kept(tries) || (seen ?? text), why: kept(why), stakes: { won: kept(won), lost: kept(lost), cost: kept(cost), boon: kept(boon) }, seenBy: plan.seenBy }
      }
      if (pending !== null) to.put({ k: "pending", pending })
      return { happens, items, pending }
    }
    // What the narrator is given, but for the lines: they are added when the actors have answered.
    const sceneOf = ({ happens, items, pending }: ReturnType<typeof settle>): Scene => ({
      player: text, happened: [...signs, ...happens], clues: [...quiet, ...clues], lines: [], items, arrives: plan.travel !== null,
      stopsAt: pending === null ? null : pending.kind === "check" ? `${pending.tries}. ${pending.why}` : pending.why,
    })
    const early = new Draft(structuredClone(w))
    const seenFirst = seenWith(sure)
    const happensFirst = plan.happens.filter(h => !sure.includes(h))
    act(early, seenFirst, sure)
    const hushed = by.length === 0 ? [] : [HUSHED]
    // The scene that came with the plan, when it can stand. If not, the plan is there, and the scene is written from it.
    const one = answer === null || plan.travel !== null ? null
      : await this.#standing(early.world, answer.blocks, withIds(w, raw), vetted, cues, [seenFirst ?? UNCLEAR, ...hushed, ...signs, ...happensFirst], near, text, ahead,
        (scene, first) => (first ? this.#leaks(w, free, text, echoes, aloof, scene, ahead) : this.#leaks(w, [], text, [], null, scene)))
    ahead.end()
    d.handed.push(...ahead.handed)
    const warden = one?.read === undefined ? this.#leaks(w, free, text, echoes, aloof) : Promise.resolve(one.read)
    // With a cast seat, the scene of those who hear is one call. `from`: a world that has had the act.
    const together = one?.kept === undefined ? this.#together(cues, near) : []
    const scriptFor = (from: World, bad: readonly string[], seen: string | null): CastJob | null => {
      if (together.length === 0) return null
      const stage = new Draft(structuredClone(from))
      const scene = sceneOf(settle(stage, bad))
      return castJob(stage.world, together, [seen ?? UNCLEAR, ...hushed], scene)
    }
    const script = scriptFor(early.world, sure, seenFirst)
    // With the lines last, the narrator starts now too, on the same bet as the actors: that the warden stops nothing more.
    let bet: Bet | null = null
    if (script === null && one?.kept === undefined && this.options.linesLast === true && plan.travel === null) {
      const stage = new Draft(structuredClone(early.world))
      const scene = sceneOf(settle(stage, sure))
      bet = this.#call(stage.world, besideJob(stage.world, scene, cues))
    }
    const before = early.events.length
    // Somebody out of earshot gets the public signs, and that the stranger went apart, in the words of code: the answers
    // that could betray the director's line are not all there yet. Of an act that nobody saw there is no account.
    const outside = [...(fallback === null ? [] : [fallback]), ...signs]
    // Nothing of this run is shown before the warden has read and the run is known to be the one that is kept.
    let pass: (kept: boolean) => void = () => undefined
    const gate = this.options.onBlock === undefined ? undefined : new Promise<boolean>(resolve => { pass = resolve })
    const speaking = one?.kept !== undefined ? Promise.resolve({ v: one.kept.acted }) : this.#speakers(early, script, cues, [seenFirst ?? UNCLEAR, ...hushed, ...signs, ...happensFirst], near, outside, gate).then(v => ({ v }), (error: unknown) => ({ error }))
    // A warden that throws the turn away still waits for the actors: the host has to hear what they spent.
    const settled = () => Promise.all([speaking, bet?.answer])
    // With blocks to hand over, the actors are not waited for here: their run waits for this.
    const read = gate === undefined ? await warden.finally(settled) : await warden.catch(async (e: unknown) => { pass(false); await settled(); throw e })
    // Unread lines count as stopped.
    const bad = read ?? free
    const kept = (s: string): string => (bad.includes(s) ? "" : s)
    const happens = plan.happens.filter(h => kept(h) !== "")
    const seen = seenWith(bad)
    const aside = safe === null || bad.includes(safe) ? fallback : safe
    // A narrator that was given a stopped line starts over on the clean ones. The first call is paid for and never shown.
    if (bet !== null && bad.length > 0) {
      const clean = new Draft(structuredClone(w))
      act(clean, seen, bad)
      const job = besideJob(clean.world, sceneOf(settle(clean, bad)), cues)
      if (job.user !== bet.job.user) bet = this.#call(clean.world, job)
    }
    act(d, seen, bad)
    tellHost(bad)
    let acted: Acted
    // The same bet for the scene: asked again when something that it was given is stopped.
    const again = bad.length > 0 ? scriptFor(d.world, bad, seen) : script
    // Something shared that only the warden stops was in the prompt of its person.
    const unshared = plan.shared.some(s => bad.includes(s.what) && !sure.includes(s.what))
    const rerun = one?.kept === undefined && (unshared || happens.length < happensFirst.length || seen !== seenFirst || again?.job.user !== script?.job.user)
    pass(!rerun)
    const spoken = await speaking
    if (rerun) acted = await this.#speakers(d, again, cues, [seen ?? UNCLEAR, ...hushed, ...signs, ...happens], near, outside).finally(() => bet?.answer)
    else if ("error" in spoken) throw spoken.error
    else { acted = spoken.v; d.put(...(one?.kept?.events ?? early.events.slice(before))); d.handed.push(...early.handed) }
    // The line is kept when the answers are in: one of them may be what it says.
    if (aside !== null) {
      const answers = acted.lines.flatMap(l => (l.says === null || !near.includes(l.by) ? [] : [l.says]))
      const entry: Entry = { turn: w.turn, time: w.time, place: w.here, kind: "seen", by: null, text: tellsOf(aside, answers) ? fallback! : aside, heard: [...by], apart: true }
      if (entry.text !== fallback) d.put({ k: "entry", entry })
      else {
        // Only the plain line is left: another is asked for when the player has the scene.
        const seenThen = structuredClone(w)
        const names = near.map(id => (by.every(b => called(seenThen, b, id) === seenThen.people[id]!.name) ? seenThen.people[id]!.name : seenThen.people[id]!.called))
        const done = [text, ...(told === null || told === text ? [] : [told])]
        const job = (refused: string | null) => watcherJob(seenThen.language, seenThen.places[seenThen.here]!.name, names, done, refused, refused === null ? [] : shared(refused, answers))
        d.later = () => this.#watched(seenThen, entry, job, offered, text, done, line => !QUOTED.test(line) && !PRETENCE.test(line) && !this.#quotes(seenThen, line, by) && !tellsOf(line, answers))
      }
    }
    const left = settle(d, bad)
    let scripted = script !== null
    if (plan.travel !== null) {
      await this.#travel(d, plan.travel)
      // A check stays with what it is on. Left behind, there is nothing to roll.
      if (w.pending?.kind === "check" && !spotsHere(w).includes(w.pending.on)) d.put({ k: "pending", pending: null })
      const there = then === null || bad.includes(then) ? null : then
      const met = present(w).map(p => p.id)
      signs.push(...dueHere(w))
      quiet.push(...quietHere(w))
      this.#witness(d, signs)
      if (there !== null) {
        d.put({ k: "entry", entry: this.#entry(w, "did", HERO, there, met) })
        for (const p of present(w)) if (saysName(w, there, p.id)) d.put({ k: "name", mind: HERO, of: p.id })
        if (saysName(w, there, HERO)) d.put(...met.map((mind): Event => ({ k: "name", mind, of: HERO })))
      }
      const heardThere = this.#together(speakers, met)
      const arrival = heardThere.length === 0 ? null : castJob(w, heardThere, [there ?? "The stranger arrives."], sceneOf(left))
      scripted = arrival !== null
      // The new place is there now, so the narrator need not wait for those met in it.
      if (arrival === null && this.options.linesLast === true) bet = this.#call(w, besideJob(w, sceneOf(left), speakers))
      acted = await this.#speakers(d, arrival, speakers, [there ?? "The stranger arrives.", ...signs], met).finally(() => bet?.answer)
    }
    this.#keep(d, acted)
    const scene = sceneOf(left)
    // A scene that the cast could not write is told as without it.
    if (scripted && acted.written === undefined && this.options.linesLast === true) bet = this.#call(w, besideJob(w, scene, plan.travel === null ? cues : speakers))
    return this.#tell(d, { ...scene, clues: [...scene.clues, ...acted.shows], lines: acted.lines }, null, read === null ? null : seen, bet, acted.written)
  }

  /** The plan as it is allowed. `vetted`: before what presses was put with what happens. `moved`: what presses now, when that is told. */
  #allowed(w: World, raw: Plan, most: number): { plan: Plan; vetted: Plan; moved: string | null } {
    const { plan: vetted } = vet(w, raw, this.#rules, most)
    // What presses has moved: it is one more thing that happens.
    const stands = w.places[w.here]!
    const due = stands.pressing === undefined || vetted.hours >= 1 || w.turn - (stands.pressedAt ?? 0) >= PRESS_EVERY
    const moved = due && vetted.pressing !== null && vetted.pressing !== PRESSED && vetted.pressing !== stands.pressing ? vetted.pressing : null
    return { plan: moved === null || vetted.happens.includes(moved) ? vetted : { ...vetted, happens: [...vetted.happens, moved] }, vetted, moved }
  }

  #hostLines(plan: Plan): string[] {
    return plan.host === undefined ? [] : (this.#rules.host?.lines?.(plan.host) ?? [])
  }

  /** What a plan opens with, before anybody is asked: who gets the act, how it is written down, and the lines that the warden has to read. */
  #opening(d: Draft, plan: Plan, text: string, hostLines: readonly string[]) {
    const w = d.world
    const there = present(w).map(p => p.id)
    // Who walks in this turn has it too, unless it was private.
    const near = plan.seenBy ?? [...there, ...plan.moves.filter(m => (m.follows || m.to === w.here) && !there.includes(m.who)).map(m => m.who)]
    // Who watched somebody else be taken aside.
    const by = near.length === 0 ? [] : there.filter(id => !near.includes(id))
    // Nobody at the other end of a journey was there for a private leaving, whatever a fact of the turn is about.
    if (plan.travel !== null && there.some(id => !near.includes(id))) d.seenBy = near
    const line = (s: string | null): string | null => (s === null || s.trim() === "" ? null : s)
    const told = line(plan.seen)
    // The account may be stopped or missing, but what somebody here was told is still theirs: they get the words, and code
    // leaves out what the player wrote around them. An act that tells nobody anything has only its account.
    const seenWith = (bad: readonly string[]): string | null => {
      if (told !== null && !bad.includes(told)) return told
      const speech = speechOf(text)
      const theirs = near.some(id => (plan.seenBy === null ? speaksTo(w, text, id) : saysName(w, speech?.lead ?? text, id)))
      return theirs ? `The stranger says: "${speech?.words ?? text}"` : null
    }
    if (plan.dropsCheck && w.pending !== null) d.put({ k: "pending", pending: null })
    // What they saw of it goes to them as the director put it, or as code can: it is never left out.
    const offered = by.length === 0 ? null : line(plan.apart)
    // The words themselves: what `seen` quotes, and what the player quoted. The rest is the act, which others may have watched.
    const whispered = [told ?? "", text].flatMap(s => [...s.matchAll(SPOKEN)].map(m => m[1] ?? m[2] ?? m[3]!))
    // A line that shares a word with the whisper or with the answer to it may carry it, in words the warden has no reason to stop.
    // What `seen` tells around its quotes is what was done, and so may be said again. Without quotes it may be all of it.
    const done = told !== null && [...told.matchAll(SPOKEN)].length > 0 ? [told.replace(SPOKEN, " ")] : []
    const sight = [...inSight(w), ACTING, ...done]
    const shared = (s: string, answers: readonly string[]): string[] => sharedWords(s, [...whispered, ...answers], sight)
    const tellsOf = (s: string, answers: readonly string[]): boolean => shared(s, answers).length > 0
    const safe = offered !== null && !QUOTED.test(offered) && !this.#quotes(w, offered, by) && !tellsOf(offered, []) ? offered : null
    const fallback = by.length === 0 ? null : wentApart(w, near, by)
    // What is there to see and hear of the act, and whose names it says.
    const act = (to: Draft, seen: string | null, bad: readonly string[]): void => {
      // Before the act: they had it already.
      for (const { who, what } of plan.shared) {
        if (bad.includes(what) || w.entries.some(e => e.before && e.text === what && e.heard.includes(who))) continue
        to.put({ k: "entry", entry: { ...this.#entry(w, "seen", null, what, [who]), before: true } })
      }
      // Where the director's account stands for the player's words, the words as typed are kept beside it.
      to.put({ k: "entry", entry: { ...this.#entry(w, "did", HERO, seen ?? text, seen === null ? [] : near), ...(seen === null || seen === text ? {} : { typed: text }) } })
      if (seen === null && near.length > 0) to.put({ k: "entry", entry: { ...this.#entry(w, "seen", null, UNCLEAR, near), heard: [...near] } })
      for (const p of present(w)) if (saysName(w, text, p.id)) to.put({ k: "name", mind: HERO, of: p.id })
      if (seen !== null && saysName(w, seen, HERO)) to.put(...near.map((mind): Event => ({ k: "name", mind, of: HERO })))
    }

    const clues = this.#findClues(d, plan.clues)
    for (const f of plan.realises) this.#learn(d, HERO, f, "found", null)

    const { check, handoff } = plan
    const then = line(plan.travel?.then ?? null)
    // Lines that may say the player's words back.
    const echoes = [...(told === null || told === text ? [] : [told]), ...(then === null ? [] : [then])]
    const free = [...plan.happens, ...plan.shared.map(s => s.what), ...(safe === null ? [] : [safe]), ...(check === null ? [] : [check.tries, check.why, check.won, check.lost, check.cost, check.boon]), ...(handoff === null ? [] : [handoff.why, handoff.goal]), ...plan.items.gained, ...hostLines, ...echoes]
    const aloof: Aside | null = safe === null ? null : { line: safe, act: [text, ...(told === null || told === text ? [] : [told])] }
    // What code can see by itself needs no wait: no prompt of this turn gets it.
    const sure = plainStops(hiddenFacts(w), free, text, echoes)
    return { near, by, told, seenWith, then, safe, fallback, offered, tellsOf, shared, act, clues, echoes, free, aloof, sure }
  }

  /** The turn from the one call that decides and writes. Null without its seat, or when it fails: then the director is asked. */
  async #decide(w: World, text: string, ahead: Ahead): Promise<Solo | null> {
    if (!this.#solo) return null
    ahead.had = broughtBack(w, text)
    // What is wrong with the plan is taken out of it, and the scene is then written from the rest: asking again costs more.
    // On a copy: only a turn that is kept changes what the next one starts with.
    ahead.shelf = structuredClone(this.#shelf)
    const job = soloJob(w, text, this.#rules, a => this.#rules.host?.problems?.(withIds(w, planOf(w, a, s => idOf(w, s), text)), w) ?? [], this.options.soloAtOnce, ahead.shelf)
    const { given, handed } = ahead
    const lead = leadOf(this.#rules)
    let last = ""
    /** As if the answer ended here: what there is of the turn should the rest never come. */
    let part: Solo | null = null
    /** The blocks whose readers were asked, and those before them that are cleared: they are shown one after the other. */
    let queued: Script["blocks"] = []
    let cleared: Promise<boolean> = Promise.resolve(true)
    const onText = (soFar: string): void => {
      const { blocks: all, closed, fields } = partsOf(soFar)
      const now = `${all.length} ${closed} ${Object.keys(fields).join(" ")}`
      if (ahead.shut || now === last) return
      last = now
      const blocks = atMost(all)
      if (!startsWith(blocks, queued)) {
        // The provider began again. What was shown stands, and nothing more of this call is.
        if (given.length > 0) { ahead.shut = true; return }
        queued = []
        cleared = Promise.resolve(true)
      }
      // The player's words stand for the account of them that is still to come. What the game itself asks for comes last of all.
      const read = ("host" in fields ? job.schema : SoloShape as unknown as typeof job.schema).safeParse({ ...job.empty, seen: text, ...fields, blocks })
      if (!read.success) return
      part = read.data
      const shows = this.options.onBlock !== undefined && lead.every(f => f in fields)
      const block = this.#readAhead(w, text, read.data, { closed, told: "seen" in fields, from: shows ? queued.length : null }, ahead)
      if (!shows) return
      const mine = blocks
      for (const n of blocks.keys()) if (n >= queued.length) {
        const [before, next] = [cleared, block(n)]
        const line: Promise<boolean> = Promise.all([before, next]).then(([ok, shown]) => {
          if (!ok || shown === null || ahead.shut || !startsWith(queued, mine.slice(0, n + 1))) return false
          given.push(mine[n]!)
          this.#give(handed, shown)
          return true
        })
        // A fault of the code here only means that nothing is shown early.
        cleared = line.catch((e: unknown) => { this.options.onTrouble?.(e); return false })
      }
      queued = blocks
    }
    const answer = await ask({ ...job, onText, shown: () => given.length > 0 }, this.#ask).then(a => ({ ...a, blocks: atMost(a.blocks) }), (e: unknown) => { this.#without(e); return null })
    // What is still being read can be shown until the turn is decided, if it is in the answer.
    if (answer !== null && startsWith(answer.blocks, queued)) return answer
    if (answer !== null || given.length === 0) ahead.shut = true
    if (given.length === 0 || (answer !== null && startsWith(answer.blocks, given))) return answer
    if (answer !== null) this.#without(new SeatError("solo", "the answer changed after a part of it was shown"))
    return part
  }

  /**
   * Has read what is whole of a turn that is still being written: each spoken line, the scene once it is `closed`, and the
   * lines of the plan once the act is `told`. Nothing is decided here: `#standing` asks for the same again when it has it all.
   * `from`: the first block that nobody was asked about yet, when the host gets each as it comes. The scene is then read up to
   * each of these, and what comes back gives a block as the host gets it, or null while it is not sure that it stands: then the end of the turn decides, with the whole answer in hand.
   */
  #readAhead(w: World, text: string, part: Solo, { closed, told, from }: { closed: boolean; told: boolean; from: number | null }, ahead: Ahead): (n: number) => Promise<Block | null> {
    const none = (): Promise<null> => Promise.resolve(null)
    if (part.heard === "question-to-gm" || part.travel !== null) return none
    const raw = planOf(w, part, s => idOf(w, s), text)
    const { plan, vetted } = this.#allowed(w, raw, MOST_SPEAKERS.together)
    const d = new Draft(structuredClone(w))
    const open = this.#opening(d, plan, text, this.#hostLines(plan))
    open.act(d, open.seenWith(open.sure), open.sure)
    for (const l of this.#toRead(d.world, part.blocks, open.near, text, ahead.had)) if (l.job !== null) ahead.start(l.job)
    const read = new Set(ahead.lines.flat())
    const free = open.free.filter(l => l.trim() !== "" && !read.has(l))
    if (told && free.length > 0) {
      ahead.lines.push(free)
      ahead.start(this.#planRead(d.world, free, text, open.aloof).job)
    }
    const upTo = (n: number): Script["blocks"] => part.blocks.slice(0, n + 1)
    if (from !== null) for (const n of part.blocks.keys()) if (n >= from) ahead.start(this.#sceneRead(d.world, upTo(n), text).job)
    if (closed && part.blocks.length > 0) ahead.start(this.#sceneRead(d.world, part.blocks, text).job)
    if (from === null || apartFrom(d.world, part.blocks, withIds(w, raw), vetted) !== null) return none
    const now = [open.seenWith(open.sure) ?? UNCLEAR, ...(open.by.length === 0 ? [] : [HUSHED]), ...dueHere(w), ...plan.happens.filter(h => !open.sure.includes(h))]
    return async n => {
      // With no prose, what happened is told first, and that is not all there yet.
      if (!upTo(n).some(b => !b.who && b.prose?.trim())) return null
      const scene: ToRead = { blocks: upTo(n), mine: this.#tellable(d.world, plan.speakers), told: [], leans: [] }
      const [leaks, slips] = await Promise.all([
        this.#leaks(d.world, [], text, [], null, scene, ahead, true),
        this.#slips(d.world, upTo(n), upTo(n).slice(-1), open.near, text, ahead.had, ahead, true),
      ])
      if (leaks === null || leaks.length + slips.out.length + slips.unread.length > 0 || leaning(scene, []).length > 0) return null
      const { acted } = await this.#trial(d.world, upTo(n), plan.speakers, now, open.near, 0, scene.told)
      // Each block before it stands too, or this one would not be asked for.
      const last = acted.written?.blocks.at(-1)
      if (acted.stopped.length > 0 || last === undefined || acted.written!.blocks.length !== n + 1) return null
      if (last.line === null) return { kind: "prose", text: last.prose! }
      const line = acted.lines[last.line - 1]!
      return { kind: "line", by: line.by, name: acted.written!.names![last.line - 1]!, text: line.says! }
    }
  }

  /** Plays a scene on a copy of the world. The first `given` blocks are shown already: no wall stops them. `told`: what the warden found that its lines tell. */
  async #trial(w: World, blocks: Script["blocks"], cues: readonly Cue[], now: readonly string[], near: readonly Id[], given = 0, told: readonly ToldFact[] = []) {
    const trial = new Draft(structuredClone(w))
    const acted: Acted = { stopped: [], lines: [], shows: [], unsure: [], troubles: [] }
    const script: ToPlay = { job: null, answer: { blocks }, given, told, sealed: [], held: Object.values(w.facts), minds: present(w).map(p => p.id) }
    return { trial, acted, left: await this.#scene(trial, acted, script, cues, now, near) }
  }

  /** The facts that each of those who speak may tell. */
  #tellable(w: World, cues: readonly Cue[]): (who: Id) => Id[] {
    const gives = new Map(cues.map(c => [c.who, c.gives]))
    return who => {
      const back = keptBack(w, w.people[who]!, gives.get(who))
      return [...factsOf(w, who).map(f => f.id).filter(f => !back.includes(f)), ...(gives.get(who) ?? [])]
    }
  }

  /**
   * Whether the scene that was written with the plan can be shown: it tells the plan as it was allowed, every block
   * passes the walls, and neither the warden nor the keeper finds anything. A spoken line that can not stand is left out,
   * or asked for again when it was the answer. `kept`: its lines and what they did. `read`: what the warden stopped
   * among the free lines of the plan, when it was asked.
   */
  async #standing(
    w: World, whole: Script["blocks"], asked: Plan, plan: Plan, cues: readonly Cue[], now: readonly string[], near: readonly Id[], player: string, ahead: Ahead,
    warden: (scene: ToRead, first: boolean) => Promise<string[] | null>,
  ): Promise<{ kept?: { acted: Acted; events: Event[] }; read?: string[] | null }> {
    const tell = (what: string): void => { this.options.onTrouble?.(new SeatError("solo", what)) }
    let given = ahead.given.length
    let shown = whole.slice(0, given)
    const told: ToldFact[] = []
    const play = (written: Script["blocks"]) => this.#trial(w, written, cues, now, near, given, told)
    /** The scene has to be written again. Not when a part of it was shown: then it ends with what can stand of `rest`, and nobody is asked. */
    const no = async (why: string, read?: string[] | null, rest: Script["blocks"] = shown) => {
      ahead.shut = true
      tell(given === 0 ? `the scene is written again: ${why}` : `the scene is shown already and stays short: ${why}`)
      if (given === 0) return read === undefined ? {} : { read }
      const long = await play(rest)
      const { trial, acted } = long.acted.stopped.length === 0 ? long : await play(shown)
      return { kept: { acted, events: trial.events }, ...(read === undefined ? {} : { read }) }
    }
    const why = apartFrom(w, whole, asked, plan)
    if (why !== null) {
      if (given === 0) return no(why)
      // The plan goes on without what was refused. The words of the scene are read for themselves.
      tell(`the scene is shown already and stays: ${why}`)
    }
    const mine = this.#tellable(w, cues)
    const textOf = (b: Script["blocks"][number]): string => (b.who ? b.says : b.prose)?.trim() ?? ""
    /** What can not stand of these blocks, by its text. Null: somebody failed to read them. */
    const stopped = async (written: Script["blocks"], first: Awaited<ReturnType<typeof play>>, only: Script["blocks"] = written) => {
      let walls = first.acted.stopped.map(t => t.trim())
      const scene: ToRead = { blocks: only, mine, told: [], leans: [] }
      const [read, slips] = await Promise.all([warden(scene, only === written), this.#slips(w, written, only.filter(b => !walls.includes(textOf(b))), near, player, only === written ? ahead.had : null, ahead)])
      told.push(...scene.told)
      // A wall reads words. That somebody tells the same thing in other words, only the warden can say.
      if (walls.length > 0 && scene.told.length > 0) walls = (await play(written)).acted.stopped.map(t => t.trim())
      const out = [...walls, ...(read ?? []), ...slips.out]
      return { read, bad: read === null || slips.unread.length > 0 ? null : [...new Set([...out, ...leaning(scene, out)])].filter(l => written.some(b => textOf(b) === l || (!b.who && sentencesOf(textOf(b)).some(s => s.trim() === l)))) }
    }

    /** Without the prose that leaned on the words of a line that is gone. */
    const stand = async (written: Script["blocks"]) => {
      const one = await play(written)
      const off = one.acted.stopped.map(t => t.trim())
      const rest = written.filter(b => b.who || !off.includes(textOf(b)))
      return rest.length === written.length || rest.length === 0 ? one : play(rest)
    }

    let first = await play(whole)
    // A stopped line of the plan is only left out of what is kept: the scene was read for itself.
    const { read, bad: all } = await stopped(whole, first)
    // Blocks were shown up to now. From here on the scene is settled.
    ahead.shut = true
    given = ahead.given.length
    shown = whole.slice(0, given)
    if (first.acted.stopped.length > 0) first = await play(whole)
    if (all === null) return no("it was not read", read)
    const late = all.filter(l => shown.some(b => textOf(b) === l || (!b.who && sentencesOf(textOf(b)).some(s => s.trim() === l))))
    for (const l of late) tell(`it was stopped after it was shown: "${l}"`)
    const found = all.filter(l => !late.includes(l))
    if (found.length === 0) {
      if (first.left === null) return no("a wall stopped it", read)
      return { kept: { acted: first.acted, events: first.trial.events }, read }
    }
    const lost = whole.find(b => b.who && found.includes(textOf(b)) && !cues.some(c => c.who === idOf(w, b.who!)))
    if (lost !== undefined && given === 0) return no(`"${textOf(lost)}" was stopped`, read)
    const mended = await this.#mended(w, whole, found, now.filter(l => l !== HUSHED && !(read ?? []).includes(l)), player, async b => (await play(b)).acted.stopped.map(t => t.trim()))
    if (mended.why !== undefined) {
      if (given === 0 && mended.blocks.length === 0) return no(mended.why, read)
      tell(`the scene ${given === 0 ? "" : "is shown already and "}stays short: ${mended.why}`)
    }
    const { blocks } = mended
    const bad = found.filter(l => blocks.some(b => b.who && textOf(b) === l))
    if (bad.length === 0) {
      const { trial, acted, left } = await stand(blocks)
      if (left === null || acted.stopped.length > 0) return no(`it does not stand without "${mended.gone}"`, read)
      tell(`a sentence was ${mended.filled ? "written again" : "left out"}: "${mended.gone}"`)
      return { kept: { acted, events: trial.events }, read }
    }
    /** Whoever was asked, or had something to give, still has to say something. */
    const asks = (who: Id): boolean => who === askedFirst(w, player) || cues.some(c => c.who === who && c.gives.length > 0)
    // What repeats the words of a stopped line goes with it.
    const out = blocks.filter((b, i) => bad.includes(textOf(b)) || (b.who && blocks.slice(0, i).some((x, at) => bad.includes(textOf(x))
      && sharedWords(textOf(b), [textOf(x)], [...inSight(w), player, ...blocks.slice(0, at).map(textOf)]).some(t => t.length >= 5))))
    // So does the next line, when it names who now has said nothing: it would answer to nothing.
    const at = blocks.indexOf(out[0]!)
    const mute = idOf(w, out[0]!.who!)
    const next = blocks.slice(at + 1).find(b => b.who)
    if (next !== undefined && !out.includes(next) && saysName(w, textOf(next), mute) && ![mute, idOf(w, next.who!)].some(asks)
      && !blocks.slice(0, at).some(b => b.who && idOf(w, b.who) === mute)) out.push(next)
    const rest = blocks.filter(b => !out.includes(b))
    const speaks = (who: Id): boolean => rest.some(b => b.who && idOf(w, b.who) === who)
    // So has somebody when nobody is left.
    const owed = cues.filter(c => out.some(b => idOf(w, b.who!) === c.who) && !speaks(c.who) && asks(c.who))
    // And whoever was asked something, when their first line is gone: it was the answer, whatever they say after it.
    const answer = ASKS.test(player) ? blocks.find(b => b.who && idOf(w, b.who) === askedFirst(w, player)) : undefined
    const unanswered = answer === undefined || !out.includes(answer) ? undefined : cues.find(c => c.who === idOf(w, answer.who!) && speaks(c.who))
    if (owed.length === 0 && unanswered !== undefined) owed.push(unanswered)
    const silent = rest.some(b => b.who) ? undefined : cues.find(c => c.who === idOf(w, out[0]!.who!))
    const [cue, more] = owed.length > 0 ? owed : silent === undefined ? [] : [silent]
    if (more !== undefined && given === 0) return no("two of its answers were stopped", read)
    let written = rest
    let fresh: Script["blocks"] = []
    if (cue !== undefined) {
      const at = blocks.findIndex(b => out.includes(b) && idOf(w, b.who!) === cue.who)
      const hears = near.includes(cue.who)
      const heard = hears ? rest.filter(b => b.who && blocks.indexOf(b) < at).map(b => `${called(w, cue.who, idOf(w, b.who!))}: "${textOf(b)}"`) : []
      // The second time as a dodge, unless they have something to give: that costs less than the whole scene.
      const ways: Cue[] = cue.gives.length > 0 ? [cue] : [cue, { ...cue, does: "dodges" }]
      for (const [i, way] of ways.entries()) {
        const line = await this.#as(w, cue.who, actorJob(w, way, [...(hears ? now : now.slice(1)), ...heard], false), cue.gives).catch((e: unknown) => { if (!(e instanceof SeatError)) throw e; return null })
        // Somebody who has more to say can do without it, and so can a scene where others speak and nothing was asked.
        const spare = speaks(cue.who) || (cue.gives.length === 0 && !ASKS.test(player) && rest.some(b => b.who))
        if (!line?.says?.trim()) {
          if (spare) { fresh = []; written = rest; break }
          return no(`"${textOf(blocks[at]!)}" was stopped, and nothing came for it`, read, rest)
        }
        fresh = [{ who: cue.who, says: line.says, lying: line.lying, tells: line.tells, stance: line.stance }]
        written = blocks.flatMap((b, i) => (i === at ? fresh : out.includes(b) ? [] : [b]))
        const tried = await play(written)
        // What code stops needs no reader.
        const bad = tried.acted.stopped.length > 0 ? tried.acted.stopped
          : this.#nearer(w, blocks[at]!, fresh[0]!, near, player) ? [textOf(fresh[0]!)] : (await stopped(written, tried, fresh)).bad
        if (bad?.length === 0) break
        if (spare && (bad === null || i === ways.length - 1)) { fresh = []; written = rest; break }
        if (bad === null || i === ways.length - 1) return no(`"${textOf(fresh[0]!)}" was stopped too`, read, rest)
      }
    }
    const second = await stand(written)
    if (second.left === null || second.acted.stopped.length > 0) return no(`it does not stand without "${textOf(out[0]!)}"`, read)
    if (mended.gone !== "") tell(`a sentence was ${mended.filled ? "written again" : "left out"}: "${mended.gone}"`)
    tell(`${fresh.length > 0 ? "a line was asked for again" : "a line was left out"}: "${textOf(out[0]!)}"`)
    return { kept: { acted: second.acted, events: second.trial.events }, read }
  }

  /**
   * The scene without the sentences of its prose that can not stand. Code says when what is left reads as if nothing was
   * cut. When it does not, that one gap is filled by the narrator, who has the hero's eyes, so its words need no reader but
   * the walls. `now`: what the turn put before the hero. `walls`: what code stops of a scene. `why`: it does not read on
   * without them, and nothing stands for them. Then what hangs on them is gone too.
   */
  async #mended(
    w: World, blocks: Script["blocks"], bad: readonly string[], now: readonly string[], player: string, walls: (blocks: Script["blocks"]) => Promise<string[]>,
  ): Promise<{ blocks: Script["blocks"]; gone: string; filled: boolean; why?: string }> {
    const cut = blocks.map(b => (b.who ? [] : sentencesOf(b.prose?.trim() ?? "").map(text => ({ text, gone: bad.includes(text.trim()) }))))
    const left = (sentences: (typeof cut)[number]): string => sentences.filter(s => !s.gone).map(s => s.text).join("").trim()
    const over = (i: number): boolean => cut[i]!.length > 0 && bad.includes(blocks[i]!.prose!.trim())
    if (blocks.some((_, i) => over(i))) {
      // A wall read the whole block: which of its sentences does it stop alone? None, or not only that: then all of it goes.
      const alone = await walls(blocks.flatMap((b, i) => (b.who ? [b] : cut[i]!.map(s => ({ prose: s.text })))))
      cut.forEach((c, i) => { if (over(i)) for (const s of c) s.gone ||= alone.includes(s.text.trim()) })
      const still = await walls(blocks.map((b, i) => (b.who ? b : { prose: left(cut[i]!) })))
      cut.forEach((c, i) => { if (over(i) && still.includes(left(c))) for (const s of c) s.gone = true })
    }
    const gone = cut.flat().find(s => s.gone)?.text.trim() ?? ""
    if (gone === "") return { blocks, gone, filled: false }

    const opens = cut.findIndex(c => c.length > 0)
    const spoken = (i: number): string => (blocks[i]!.who && !bad.includes(blocks[i]!.says?.trim() ?? "") ? blocks[i]!.says?.trim() ?? "" : "")
    const textAt = (i: number): string => (blocks[i]!.who ? spoken(i) : left(cut[i]!))
    const all = blocks.map((_, i) => textAt(i))
    const names = (text: string): Id[] => present(w).filter(p => saysName(w, text, p.id) || (p.called !== "" && holds(text, p.called))).map(p => p.id)
    const takesUp = (text: string, lost: string, told: readonly string[]): boolean => sharedWords(text, [lost], [...inSight(w), player, ...told]).some(t => t.length >= 5)
    /** The runs of sentences that are gone and that the scene can not do without. */
    const gaps = cut.flatMap((c, i) => c.flatMap((s, from) => {
      if (!s.gone || c[from - 1]?.gone) return []
      const to = c.findIndex((x, n) => n > from && !x.gone)
      const lost = c.slice(from, to < 0 ? c.length : to).map(x => x.text).join("")
      const [before, after] = [c.slice(0, from), to < 0 ? [] : c.slice(to)]
      const told = [...all.slice(0, i), left(before)]
      const needed = (i === opens && from === 0 && !sharedWords(left(after), [player], []).some(t => t.length >= 5))
        || (after[0] !== undefined && hangs(after[0].text, lost, before.at(-1)?.text ?? "", names))
        || [left(after), ...all.slice(i + 1)].some(t => takesUp(t, lost, told))
        || now.slice(1).some(t => takesUp(t, lost, all))
      return needed ? [{ i, from, to: to < 0 ? c.length : to }] : []
    }))
    const [gap, more] = gaps
    const whole = (): Script["blocks"] => blocks.flatMap((b, i) => (b.who || cut[i]!.length === 0 ? [b] : left(cut[i]!) === "" ? [] : [{ prose: left(cut[i]!) }]))
    // One sentence is not worth another scene: it goes, with the ones after it that say "it" of what only it had.
    const short = (why: string) => {
      for (const c of cut) for (const [n, s] of c.entries()) if (!s.gone && c[n - 1]?.gone && hangs(s.text, c[n - 1]!.text, c.slice(0, n).findLast(x => !x.gone)?.text ?? "", names)) s.gone = true
      return { blocks: whole(), gone, filled: false, why }
    }
    if (more !== undefined) return short(`more than one sentence is missed, as "${gone}"`)
    let filled = ""
    if (gap !== undefined) {
      const { i, from, to } = gap
      const scene = blocks.map((b, n) => (b.who ? (all[n] === "" ? "" : `${called(w, HERO, idOf(w, b.who))}: "${all[n]}"`)
        : inTheirWords(w, HERO, n === i ? [left(cut[n]!.slice(0, from)), "[...]", left(cut[n]!.slice(to))].join(" ").trim() : all[n]!))).filter(t => t !== "")
      const told = await this.#as(w, HERO, gapJob(w, { player, happened: now, scene })).catch((e: unknown) => { if (!(e instanceof SeatError)) throw e; return null })
      filled = told?.blocks.map(b => b.prose?.trim() ?? "").filter(t => t !== "").join(" ") ?? ""
      if (filled === "") return short(`"${gone}" was stopped, and nothing came for it`)
      const lost = cut[i]!.splice(from, to - from, { text: `${filled} `, gone: false })
      if ((await walls(whole())).includes(left(cut[i]!))) {
        cut[i]!.splice(from, 1, ...lost)
        return short(`"${gone}" was stopped, and so was "${filled}"`)
      }
    }
    return { blocks: whole(), gone, filled: filled !== "" }
  }

  /** What the keeper has to read of each spoken line of a scene. `named`: code found the fault. No job and no fault: it can let nothing out. `had`: the turns that its writer was given something of, or null when its speaker wrote it alone. */
  #toRead(w: World, blocks: Script["blocks"], near: readonly Id[], player: string, had: ReadonlySet<number> | null) {
    const all = confidences(w)
    if (all.length === 0) return []
    const aloud = saidAloud(w, player)
    const opened = openedBy(w, aloud)
    const spoken = blocks.flatMap((b): (Spoken & { block: Script["blocks"][number] })[] => { const text = b.says?.trim(); return b.who && text ? [{ who: idOf(w, b.who), text, block: b }] : [] })
    return spoken.map((line, i) => {
      const ears = near.includes(line.who) ? near : present(w).map(p => p.id)
      const risk = atRisk(w, all, line, ears, aloud, had ?? theirOwn(w, [line.who], player), opened)
      const before = spoken.slice(0, i)
      const named = risk.length > 0 && namesIt(w, risk, line, ears, [aloud, ...before.map(b => b.text)])
      return { line, risk, named, job: named || risk.length === 0 ? null : keeperJob(w, risk, line, ears, aloud, before) }
    })
  }

  /** Whether the new line has more words of a confidence that it could let out than the line it stands for: then it is no better, whoever reads it. */
  #nearer(w: World, old: Script["blocks"][number], fresh: Script["blocks"][number], near: readonly Id[], player: string): boolean {
    const allowed = [...inSight(w), player]
    return this.#toRead(w, [fresh], near, player, null).some(({ risk }) =>
      risk.some(c => sharedWords(fresh.says ?? "", [c.text], allowed).length > sharedWords(old.says ?? "", [c.text], allowed).length))
  }

  /** The spoken lines among `only` that let a confidence out, in the scene `blocks`, and those that could not be read. Each is read by itself, all at once. */
  async #slips(w: World, blocks: Script["blocks"], only: Script["blocks"], near: readonly Id[], player: string, had: ReadonlySet<number> | null, ahead: Ahead | null = null, early = false): Promise<{ out: string[]; unread: string[] }> {
    const out: string[] = []
    const unread: string[] = []
    await Promise.all(this.#toRead(w, blocks, near, player, had).map(async ({ line, risk, named, job }) => {
      if (!only.includes(line.block)) return
      if (named) out.push(line.text)
      if (job === null) return
      const answer = await this.#read(job, ahead, early)
      if (answer === null) unread.push(line.text)
      else if (letsOut(risk, answer)) out.push(line.text)
    }))
    return { out, unread }
  }

  /** The same for a scene that was not written in one call, at a table where the keeper reads: only the last line, or all. One that could not be read counts. */
  async #letOut(w: World, blocks: Script["blocks"], near: readonly Id[], last = false): Promise<string[]> {
    if (!this.#solo) return []
    const act = w.entries.findLast(e => e.by === HERO && e.kind === "did" && e.turn === w.turn)
    const player = act?.typed ?? act?.text ?? ""
    // The director saw everything, and one call may have written for all of them.
    const { out, unread } = await this.#slips(w, blocks, last ? blocks.slice(-1) : blocks, near, player, theirOwn(w, present(w).map(p => p.id), player))
    return [...out, ...unread]
  }

  async #travel(d: Draft, to: { to: Id | null; somewhereNew: string | null }): Promise<void> {
    const w = d.world
    if (to.to !== null) { d.put({ k: "travel", to: to.to }); return }
    const draft = await ask(architectJob(w, to.somewhereNew!), this.#ask)
    const seed = toSeed(draft)
    const problems = placeProblems(seed, w)
    // A place that does not hold together is worse than a turn to send again.
    if (problems.length > 0) throw new SeatError("architect", `the new place does not hold together: ${problems.join("; ")}`)
    d.put({ k: "place", seed }, { k: "travel", to: seed.place.id })
  }

  /** What a reader says, or null when it failed. `early`: only what was asked while the turn was being written, and a failure is no trouble yet. */
  #read<T>(job: Job<T>, ahead: Ahead | null, early: boolean): Promise<T | null> {
    if (early) return ahead!.early(job)
    return (ahead?.ask(job) ?? ask(job, this.#ask)).catch((e: unknown) => { this.#without(e); return null })
  }

  /** The scene that one call wrote, for the warden, with who speaks. Its prose is read by the sentence, so that one can be left out. */
  #sceneRead(w: World, blocks: Script["blocks"], player: string | null): Read {
    const told = blocks.flatMap((b): Read["lines"] => {
      const text = (b.who ? b.says : b.prose)?.trim()
      if (!text) return []
      return b.who ? [{ text, who: idOf(w, b.who), scene: true }] : sentencesOf(text).map(s => ({ text: s.trim(), who: null, scene: true }))
    })
    return { lines: told, aside: null, job: wardenJob(w, told.map(b => b.text), hiddenFacts(w), player, null, told.map(b => b.who && w.people[b.who]!.name)) }
  }

  /** Lines of its plan, for the warden, apart from the scene. */
  #planRead(w: World, lines: readonly string[], player: string | null, aside: Aside | null): Read {
    const own = aside !== null && lines.includes(aside.line) ? aside : null
    return { lines: lines.map(text => ({ text, who: null, scene: false })), aside: own, job: wardenJob(w, lines, hiddenFacts(w), player, own, lines.map(() => null)) }
  }

  /**
   * The lines among these that tell the hero something they have not learned. Null: the warden failed to read them.
   * The line of `aside` is stopped too unless the warden says that it holds only what could be watched.
   */
  async #leaks(
    w: World, lines: readonly string[], player: string | null = null, echoes: readonly string[] = [], aside: Aside | null = null,
    scene: ToRead | null = null, ahead: Ahead | null = null, early = false,
  ): Promise<string[] | null> {
    const hidden = hiddenFacts(w)
    const free = lines.filter(l => l.trim() !== "")
    // A scene that was written with every secret in sight is read whole. What a speaker may tell is no leak in their mouth.
    const whole = scene === null ? null : this.#sceneRead(w, scene.blocks, player)
    if (free.length + (whole?.lines.length ?? 0) === 0 || (hidden.length === 0 && aside === null)) return []
    const plain = plainStops(hidden, free, player, echoes)
    const reads: Read[] = []
    if (whole !== null && ahead?.has(whole.job)) {
      // It was read while the plan was still written: what is left is the plan, as far as that was not read too.
      reads.push(whole)
      let left = free
      for (const some of ahead.lines) {
        const read = this.#planRead(w, some, player, aside)
        if (!some.every(l => left.includes(l)) || !ahead.has(read.job)) continue
        reads.push(read)
        left = left.filter(l => !some.includes(l))
      }
      if (left.length > 0) reads.push(this.#planRead(w, left, player, aside))
    } else {
      const all = [...free.map(text => ({ text, who: null, scene: false })), ...(whole?.lines ?? [])]
      reads.push({ lines: all, aside, job: wardenJob(w, all.map(l => l.text), hidden, player, aside, whole && all.map(l => l.who && w.people[l.who]!.name)) })
    }
    const answers = await Promise.all(reads.map(async r => {
      const answer = await this.#read(r.job, ahead, early)
      return answer === null ? null : {
        watched: r.aside === null || answer.apartGivesAway === false ? [] : [r.aside.line],
        leaks: answer.leaks.filter(gives).flatMap(l => { const line = r.lines[l.line - 1]; return line === undefined ? [] : [{ ...line, fact: l.fact }] }),
      }
    }))
    if (answers.includes(null)) return null
    const leaks = answers.flatMap(a => a!.leaks)
    // A small model at times gives the words of a fact for its id.
    const factOf = (said: string): Id | undefined => hidden.find(f => f.id === said || f.text === said)?.id
    const may = (who: Id | null, fact: Id | undefined): boolean => fact !== undefined && who !== null && scene!.mine(who).includes(fact)
    // In a scene where somebody who may says it, the rest gives nothing away.
    const theirs = (l: Read["lines"][number] & { fact: string }): boolean => l.scene && leaks.some(x => (x.fact === l.fact || x.fact === factOf(l.fact)) && may(x.who, factOf(l.fact)))
    if (scene !== null) for (const l of leaks.filter(l => l.scene)) {
      const fact = factOf(l.fact)
      if (fact === undefined) continue
      if (!may(l.who, fact)) { if (theirs(l)) scene.leans.push({ fact, line: l.text }) }
      else if (!scene.blocks.some(b => b.who && b.lying && b.says?.trim() === l.text)) scene.told.push({ fact, line: l.text })
    }
    return [...plain, ...answers.flatMap(a => a!.watched), ...leaks.filter(l => !theirs(l)).map(l => l.text)]
  }

  /** The line for those who watched, asked for again, twice at most, and read as the first was. Failing that, the one there is. */
  async #watched(w: World, entry: Entry, job: (refused: string | null) => ReturnType<typeof watcherJob>, refused: string | null, player: string, act: readonly string[], fits: (line: string) => boolean): Promise<Entry> {
    try {
      for (let tries = 0; tries < 2; tries++) {
        const line = (await ask(job(refused), this.#ask)).line?.trim() ?? ""
        if (line === "") break
        if (fits(line)) {
          const bad = await this.#leaks(w, [line], player, [], { line, act })
          if (bad !== null && bad.length === 0) return { ...entry, text: line }
        }
        refused = line
      }
    } catch (e) {
      this.#without(e)
    }
    return entry
  }

  /** Those whose scene the cast writes: with its seat, the speakers who hear. None: each gets a call of their own. */
  #together(cues: readonly Cue[], near: readonly Id[]): Cue[] {
    return this.#cast ? cues.filter(c => near.includes(c.who)) : []
  }

  /**
   * `script`: the call for those who speak together, or null. Should it fail for good, everybody is asked alone.
   * `outside`: what somebody who can not hear gets instead of `now`.
   */
  async #speakers(d: Draft, script: CastJob | null, cues: readonly Cue[], now: readonly string[], near: readonly Id[] | null, outside: readonly string[] = now.slice(1), gate?: Promise<boolean>): Promise<Acted> {
    const acted: Acted = { stopped: [], lines: [], shows: [], unsure: [], troubles: [] }
    const w = d.world
    const heard = near === null ? present(w).map(p => p.id) : near
    const alone = (cue: Cue, input: readonly string[]) => this.#as(w, cue.who, actorJob(w, cue, input, this.options.linesLast === true), cue.gives)
      // Without an actor the others still speak, and what was to be given is still shown.
      .catch((e: unknown) => {
        if (!(e instanceof SeatError)) throw e
        acted.troubles.push(e)
        return null
      })
    /** A line that lets a confidence out is asked for once more, as a dodge, and left out when that one does too. */
    const kept = async (cue: Cue, answer: Line | null, input: readonly string[]): Promise<Line | null> => {
      for (const [i, line] of [answer, null].entries()) {
        const now = i === 0 ? line : await alone({ ...cue, does: cue.gives.length > 0 ? cue.does : "dodges" }, input)
        if (!now?.says?.trim()) return now
        const before = acted.lines.flatMap(l => (l.says === null ? [] : [{ who: l.by, says: l.says }]))
        if ((await this.#letOut(w, [...before, { who: cue.who, says: now.says }], heard, true)).length === 0) return now
      }
      acted.troubles.push(new SeatError("actor", "a line was left out: it let a confidence out", { as: cue.who }))
      return null
    }
    const take = (cue: Cue, answer: Line | null): void => {
      const line = answer === null ? null : trimmed(answer)
      const ears = [...new Set([cue.who, ...heard])]
      if (line !== null) this.#speak(d, acted, cue.who, line, ears)
      this.#handOver(d, acted, cue, line === null ? [] : [line], ears)
    }

    let rest = cues
    // Answers that were asked for before their turn to be taken.
    const ahead = new Map<Cue, Promise<Line | null>>()
    if (script !== null) {
      const together = cues.filter(c => heard.includes(c.who))
      // Out of earshot, nothing of the scene is needed: those calls run beside it.
      const others = cues.filter(c => !heard.includes(c.who))
      for (const c of others) ahead.set(c, alone(c, outside))
      const left = await this.#scene(d, acted, script, together, now, heard, gate)
      if (left !== null) {
        // Whoever the scene left out, also when asked again, is asked alone.
        rest = left
        for (const cue of others) take(cue, await kept(cue, await ahead.get(cue)!, outside))
      }
    }
    for (const cue of rest) {
      const p = w.people[cue.who]!
      // One after the other: the second has heard the first. Somebody out of earshot sees only that something goes on.
      const aware = heard.includes(p.id)
      const before = acted.lines.flatMap(l => (l.says === null || !aware ? [] : [`${called(w, p.id, l.by)}: "${l.says}"`]))
      const input = aware ? [...now, ...before] : outside
      take(cue, await kept(cue, await (ahead.get(cue) ?? alone(cue, input)), input))
    }
    // The player reads "does" as it is written, or the narrator tells it: it can not say more than the hero has by now.
    const hidden = hiddenFacts(w)
    for (const l of acted.lines) if (l.does !== null && hidden.some(f => carries(l.does!, f))) l.does = null
    return acted
  }

  /**
   * Plays the scene that one call writes. Gives those it has no line of, or null when it gave no scene. With `onBlock`, each block is played and handed over as
   * soon as it is written, once `gate` says that this run is the one that is kept.
   */
  async #scene(d: Draft, acted: Acted, script: ToPlay, cues: readonly Cue[], now: readonly string[], heard: readonly Id[], gate?: Promise<boolean>): Promise<Cue[] | null> {
    const w = d.world
    const { job, sealed, held } = script
    for (const piece of sealed) seal(w, piece.mind, piece.text, piece.allowed)
    const blocks: Telling["blocks"] = []
    const said = new Map<Id, Line[]>()
    const names: string[] = []
    let count = 0
    let proses = 0
    const remembered = [...new Set([HERO, ...(script.job === null ? script.minds : cues.map(c => c.who))].flatMap(mind => heardBy(w, mind)))]
    // What this turn has put before the hero already: <happened> may be told by the prose.
    const happened = heardBy(w, HERO).filter(e => e.turn === w.turn && e.kind === "seen").map(e => e.text)
    // A scene that is shown at once may show a thing before somebody says it: a line that may not say it stops the scene.
    const whole = script.job === null ? script.answer.blocks.flatMap(b => (b.who && b.says ? [b.says] : [])) : []
    const told = script.job === null ? (script.told ?? []).filter(t => whole.some(l => l.trim() === t.line)).map(t => t.fact) : []
    // The prose was written with every part in sight: it can not say more than the hero has by the point where it stands.
    const hides = (text: string): boolean => {
      const had = [...happened, ...[...said.values()].flat().map(l => l.says!), ...whole]
      const theirs = remembered.filter(e => !e.heard.includes(HERO)).map(e => e.text)
      return [...hiddenFacts(w), ...held.filter(f => !knows(w, HERO, f.id))].some(f => !told.includes(f.id) && carries(text, f) && !had.some(t => carries(t, f)))
        || repeats(text, theirs, [...heardBy(w, HERO).map(e => e.text), ...had])
    }
    // With the names that the hero has by this point of the scene.
    const prose = (b: Told): string => inTheirWords(w, HERO, b.prose?.trim() ?? "")
    // Read as written, and again with the names put in: a name put in can break up the words of a fact.
    const blocked = (b: Told): boolean => hides(b.prose?.trim() ?? "") || hides(prose(b))
    const cueOf = (b: Told): Cue | undefined => cues.find(c => c.who === idOf(w, b.who!))
    /** `sure`: it was shown, so no wall stops it any more. */
    const line = (b: Told, long: boolean, sure = false): { by: Id; text: string } | null => {
      const cue = cueOf(b) ?? (sure ? { who: idOf(w, b.who!), does: "answers" as const, gives: [] } : undefined)
      const line = trimmed({ says: b.says ?? null, does: null, lying: b.lying ?? false, tells: b.tells ?? [], stance: b.stance ?? null })
      if (cue === undefined || line.says === null || count === MOST_LINES || (!long && line.says.length > 500)) return null
      // One prompt held everybody's part: a line may not give what only another one has, unless it was said by now.
      const p = w.people[cue.who]!
      const back = keptBack(w, p, cue.gives)
      const has = new Set([...factsOf(w, p.id).map(f => f.id).filter(id => !back.includes(id)), ...cue.gives])
      // Somebody who can not hear the act may still say something aloud. What they answer to is not the act.
      const far = job === null && !heard.includes(p.id)
      const out = [...(far ? [] : now), ...heardBy(w, p.id).map(e => e.text)]
      if (!sure && held.some(f => !has.has(f.id) && carries(line.says!, f) && !out.some(t => carries(t, f)))) return null
      // Nor what only the others remember, the hero's side of a journey with them.
      const others = remembered.filter(e => !e.heard.includes(p.id)).map(e => e.text)
      if (!sure && repeats(line.says, others, [...out, ...[...has].flatMap(id => [w.facts[id]!.text, ...w.facts[id]!.tells])])) return null
      this.#speak(d, acted, p.id, line, far ? present(w).map(x => x.id) : heard)
      said.set(p.id, [...(said.get(p.id) ?? []), line])
      blocks.push({ prose: null, line: ++count })
      names.push(called(w, HERO, p.id))
      return { by: p.id, text: line.says }
    }

    // What has been played while the answer is still written, in the order it was written.
    const played: Script["blocks"] = []
    let live = false
    let open = gate === undefined
    let broken: unknown
    let latest = ""
    /** A block that can be read, on top of all the walls, goes to the host at once. */
    const play = (b: Told): void => {
      played.push(b)
      if (b.who) {
        const spoken = line(b, false)
        if (spoken !== null) this.#hand(d, { kind: "line", by: spoken.by, name: called(w, HERO, spoken.by), text: spoken.text })
        return
      }
      const text = prose(b)
      if (text === "" || proses === MOST_PROSE || blocked(b)) return
      proses++
      blocks.push({ prose: text, line: null })
      this.#hand(d, { kind: "prose", text })
    }
    const same = (a: Script["blocks"][number], b: Told): boolean => a.prose === b.prose && a.who === b.who && a.says === b.says
    /** Plays what is new among the blocks that are whole. Nothing is played before a first block of prose that passes. */
    const pump = (written: Script["blocks"]): void => {
      if (broken !== undefined) return
      if (!live) {
        const first = written[0]
        if (first === undefined || first.who || prose(first) === "" || blocked(first)) return
        live = true
      }
      // A text that is not the one shown, as after a second try of the provider: nothing more of it is taken.
      if (played.some((b, i) => written[i] === undefined || !same(b, written[i]!))) { broken = new SeatError("cast", "the answer changed after a part of it was shown"); return }
      for (const b of written.slice(played.length)) play(b)
    }
    let done = false
    const read = (): void => {
      try { if (open && !done) pump(partsOf(latest).blocks) } catch (e) { broken = e }
    }
    const stream = (soFar: string): void => { latest = soFar; read() }
    void gate?.then(kept => { open = kept; read() })

    // Where the keeper reads, nothing is handed over before it has.
    const streams = this.options.onBlock !== undefined && !this.#solo
    let answer: Script | null = script.job === null ? script.answer : null
    let failed: SeatError | null = null
    if (job !== null) try {
      answer = await ask({ ...job, ...(streams ? { onText: stream, shown: () => live } : {}) }, this.#ask)
      const out = await this.#letOut(w, answer.blocks, heard)
      if (out.length > 0) {
        answer = { blocks: answer.blocks.filter(b => !b.who || !out.includes(b.says?.trim() ?? "")) }
        acted.troubles.push(new SeatError("cast", `a line was left out: "${out[0]}"`))
      }
    } catch (e) {
      if (!(e instanceof SeatError)) throw e
      failed = e
    } finally { done = true }
    const shows = job !== null && streams && (gate === undefined || await gate)
    if (broken !== undefined && !(broken instanceof SeatError)) throw broken
    // A scene with no line to it is not started on: it may still be told the other way.
    const spoken = (b: Told): boolean => !!b.says?.trim() && !!b.who && cueOf(b) !== undefined
    if (answer !== null && shows && (live || answer.blocks.some(spoken))) pump(answer.blocks)
    const died = failed ?? (broken as SeatError | undefined) ?? null
    if (died !== null) {
      acted.troubles.push(died)
      if (!live) return null
    }
    // Nothing was played on the way: the whole answer at once, with what it gives by its end allowed in its prose.
    if (!live) {
      for (const [i, b] of answer!.blocks.entries()) {
        const sure = script.job === null && i < (script.given ?? 0)
        if (b.who) { if (count < MOST_LINES && line(b, true, sure) === null) acted.stopped.push(b.says ?? "") }
        else if (b.prose?.trim() && (sure || !blocked(b))) blocks.push({ prose: prose(b), line: null })
        else if (b.prose?.trim()) acted.stopped.push(b.prose)
      }
    }
    // No line that counts: no scene, and nothing of the call is kept. What the host has already is not taken back.
    if (count === 0 && d.handed.length === 0 && (job !== null || blocks.length === 0)) {
      if (died === null) acted.troubles.push(new SeatError("cast", "no line of the scene could be used"))
      return null
    }
    // A line that a wall stopped was written: that one is not asked again.
    const wrote = new Set((answer?.blocks ?? played).flatMap(b => (spoken(b) ? [cueOf(b)!] : [])))
    for (const cue of cues) if (wrote.has(cue)) this.#handOver(d, acted, cue, said.get(cue.who) ?? [], heard)
    acted.written = { blocks, names, ...(script.job === null ? { all: true } : {}), ...(live ? { cut: died !== null } : {}) }
    return cues.filter(c => !wrote.has(c))
  }

  /** Gives a block to the host. A host that throws does not take the turn with it. */
  #hand(d: Draft, block: Block): void { this.#give(d.handed, block) }

  #give(handed: Block[], block: Block): void {
    handed.push(block)
    try { this.options.onBlock!(structuredClone(block)) } catch (e) { this.options.onTrouble?.(e) }
  }

  /** One line, as it is heard. */
  #speak(d: Draft, acted: Acted, by: Id, line: Line, ears: readonly Id[]): void {
    const w = d.world
    const { says, does } = line
    if (says !== null) {
      d.put({ k: "entry", entry: { ...this.#entry(w, "said", by, says, ears), ...(line.lying ? { lie: true as const } : {}) } })
      for (const x of present(w)) if (saysName(w, says, x.id)) d.put(...[HERO, ...ears].map((mind): Event => ({ k: "name", mind, of: x.id })))
    }
    acted.lines.push({ by, says, does })
  }

  /** What one of them gave away or had to give, over all their lines, and how they stand after it. */
  #handOver(d: Draft, acted: Acted, cue: Cue, lines: readonly Line[], ears: readonly Id[]): void {
    const w = d.world
    const p = w.people[cue.who]!
    // Listing a fact is not telling it: the words must carry it, or else the chronicler reads them.
    const mine = new Set(factsOf(w, p.id).map(f => f.id))
    const back = keptBack(w, p, cue.gives)
    // A fact said is a fact told, listed or not: the words are what was heard.
    const inWords = [...new Set([...mine, ...cue.gives])].filter(f => !back.includes(f) && lines.some(l => !l.lying && l.says !== null && carries(l.says, w.facts[f]!)))
    for (const f of inWords) for (const mind of [HERO, ...ears]) this.#learn(d, mind, f, "told", p.id)
    for (const f of new Set([...lines.flatMap(l => l.tells), ...cue.gives].filter(f => !inWords.includes(f)))) {
      const given = cue.gives.includes(f)
      if (!given && (!mine.has(f) || back.includes(f))) continue
      const listed = lines.filter(l => !l.lying && l.tells.includes(f))
      const meant = listed.filter(l => l.says !== null)
      // What somebody hands over in what they do is handed over, like what they say.
      if (meant.some(l => carries(l.says!, w.facts[f]!)) || lines.some(l => l.does !== null && (given || listed.includes(l)) && carries(l.does, w.facts[f]!))) for (const mind of [HERO, ...ears]) this.#learn(d, mind, f, "told", p.id)
      else if (meant.length > 0) acted.unsure.push({ fact: f, by: p.id, ears: [...ears] })
      // What the director had them give reaches the player all the same, and nobody else.
      else if (given && !knows(w, HERO, f) && truth(w, f) !== "false") {
        this.#learn(d, HERO, f, "found", p.id)
        acted.shows.push(w.facts[f]!.text)
      }
    }
    const stance = lines.findLast(l => l.stance !== null)?.stance
    if (stance !== undefined && stance !== null && stance !== p.stance) d.put({ k: "stance", who: p.id, to: oneStep(p.stance, stance) })
  }

  /** Takes a run of the actors as the one that happened. */
  #keep(d: Draft, acted: Acted): Acted {
    d.unsure.push(...acted.unsure)
    for (const e of acted.troubles) this.#without(e)
    return acted
  }

  /** Goes on after a seat that failed. Anything else is a fault, and fails the turn. */
  #without(e: unknown): void {
    if (!(e instanceof SeatError)) throw e
    this.options.onTrouble?.(e)
  }

  #learn(d: Draft, mind: Id, fact: Id, how: "told" | "found", from: Id | null): void {
    if (truth(d.world, fact) !== "false" && d.world.knows[mind]?.[fact] === undefined) d.put({ k: "learn", mind, fact, how, from })
  }

  #findClues(d: Draft, ids: readonly Id[]): string[] {
    return ids.flatMap(id => {
      const c = d.world.clues[id]
      // An earlier clue of this very turn may have ruled this one out.
      if (c === undefined || c.found || !c.fits.some(f => truth(d.world, f) !== "false")) return []
      const fact: Fact = { id: `${id}.seen`, text: c.text, tells: [], about: [c.at] }
      d.put({ k: "clue", clue: id }, { k: "fact", fact, knownBy: [HERO], how: "found" })
      return [c.text]
    })
  }

  #entry(w: World, kind: Entry["kind"], by: Id | null, text: string, heard: readonly Id[]): Entry {
    return { turn: w.turn, time: w.time, place: w.here, kind, by, text, heard: [...new Set([HERO, ...heard])] }
  }
  #witness(d: Draft, lines: readonly string[], near = present(d.world).map(p => p.id)): void {
    const w = d.world
    d.put(...lines.map((text): Event => ({ k: "entry", entry: this.#entry(w, "seen", null, text, near) })))
  }

  /** The prompt is built and sealed now, on the world as it is, and the answer is awaited later. */
  #call(w: World, job: Job<Telling>): Bet {
    const answer = (async () => this.#as(w, HERO, job))()
    return { job, answer: answer.then(told => ({ told, failed: undefined }), (failed: unknown) => ({ told: null, failed })) }
  }

  /**
   * `seen`: the director's account of the act, once the warden has passed it. It is shown when there is nothing else.
   * `bet`: the narrator that was started beside the actors. `written`: the scene that the cast wrote, which needs no narrator.
   */
  async #tell(d: Draft, scene: Scene, roll: string | null = null, seen: string | null = null, bet: Bet | null = null, written?: Written): Promise<Beat> {
    const w = d.world
    let { told, failed } = written === undefined ? await (bet ?? this.#call(w, narratorJob(w, scene))).answer : { told: written, failed: undefined }
    const line = (i: number): Beat["blocks"] => {
      const l = scene.lines[i]
      if (l === undefined) return []
      const name = written?.names?.[i] ?? called(w, HERO, l.by)
      // With the lines last the narrator never had what they do, and no narrator reads the cast: code tells it, where their line is.
      const act: Beat["blocks"] = (this.options.linesLast === true || written !== undefined) && l.does !== null ? [{ kind: "prose", text: acts(name, inTheirWords(w, HERO, l.does)) }] : []
      return l.says === null ? act : [...act, { kind: "line", by: l.by, name, text: l.says }]
    }
    const used = new Set<number>()
    // Without a narrator, what happened is the prose: those lines passed the warden already.
    const plain = scene.happened.map(t => ({ prose: inTheirWords(w, HERO, t), line: null }))
    // A scene whose prose was all dropped still has to tell what happened.
    const prose = told === null ? plain : written === undefined || told.blocks.some(b => b.prose !== null) ? told.blocks : [...plain, ...told.blocks]
    // What was handed over comes first, as it was given. Lines that were not in it follow.
    const blocks: Block[] = d.handed.length > 0 && written?.all !== true ? [] : prose.flatMap((b): Block[] => {
      const prose = b.prose?.trim() ? [{ kind: "prose" as const, text: b.prose.trim() }] : []
      // Beside the actors there is no line to place.
      if (b.line === null || used.has(b.line) || bet !== null) return prose
      used.add(b.line)
      return [...prose, ...line(b.line - 1)]
    })
    if (d.handed.length > 0 && written?.all !== true) {
      blocks.push(...d.handed)
      // The lines that were handed over are the first of the scene.
      d.handed.filter(b => b.kind === "line").forEach((_, i) => used.add(i + 1))
      // A scene that broke off may not have told what happened: it follows, unless its words are shown.
      if (written?.cut === true) blocks.push(...plain.flatMap((p): Block[] => (d.handed.some(b => holds(b.text, p.prose)) ? [] : [{ kind: "prose", text: p.prose }])))
    }
    // A line that somebody said is heard, even when the narrator forgot it.
    scene.lines.forEach((_, i) => { if (!used.has(i + 1)) blocks.push(...line(i)) })
    // A clue or a moment this turn opened is something to show, too.
    if (blocks.length === 0 && scene.clues.length === 0 && scene.stopsAt === null) {
      failed ??= new SeatError("narrator", "nothing was told")
      if (seen === null) throw failed
      blocks.push({ kind: "prose", text: inTheirWords(w, HERO, seen) })
    }
    if (failed !== undefined) this.#without(failed)
    if (this.options.onBlock !== undefined) for (const b of blocks.slice(d.handed.length)) this.#hand(d, b)
    const beat: Beat = { turn: w.turn, blocks, answer: null, clues: scene.clues, roll, pending: shownPending(w.pending) }
    d.put({ k: "beat", beat })
    return beat
  }

  #tellUnsure(d: Draft, told: readonly Unsure[]): void {
    for (const u of told) for (const mind of [HERO, ...u.ears]) this.#learn(d, mind, u.fact, "told", u.by)
  }

  async #chronicle(d: Draft, beat: Beat, player: string | null, only: readonly Id[] | null, unsure: readonly Unsure[]): Promise<void> {
    const w = d.world
    // Only what somebody who heard it could still learn.
    const open = unsure.filter(u => truth(w, u.fact) !== "false" && [HERO, ...u.ears].some(mind => !knows(w, mind, u.fact)))
    const perhaps = open.map(u => ({ id: u.fact, by: u.by, text: inTheirWords(w, HERO, w.facts[u.fact]!.text) }))
    const c = await this.#as(w, HERO, chroniclerJob(w, beat, player, perhaps), perhaps.map(p => p.id))
    this.#tellUnsure(d, open.filter(u => c.told.includes(u.fact)))
    // What the chronicler was asked about is kept as that fact or not at all.
    const unsaid = open.map(u => u.fact)
    // A new fact of this turn can hold one that was not told, in other words.
    const untold = unsaid.some(u => !c.told.includes(u))
    const ids = new Set([...Object.keys(w.people), ...Object.keys(w.places), HERO, ...w.places[w.here]!.landmarks.map(l => l.id)])
    const known = Object.values(w.facts)
    const fresh = c.facts.slice(0, 3).filter(f => f.text.trim() !== "" && !known.some(k => holds(k.text, f.text))
      && !unsaid.some(u => [w.facts[u]!.text, ...w.facts[u]!.tells].some(t => holds(f.text, t))))
    // Who was there for all of it: a whisper or an unseen act stays with those who got it. On a journey, somebody who came
    // along had to get both ends, and somebody met on arrival only gets what is about
    // something there, and nothing else but the hero.
    const turn = w.entries.filter(e => e.turn === w.turn && !e.apart && !e.before)
    const here = turn.filter(e => e.place === w.here)
    const travelled = here.length < turn.length
    const there = new Set([w.here, ...w.places[w.here]!.landmarks.map(l => l.id), ...present(w).filter(p => !p.follows).map(p => p.id)])
    // What passed between the hero and somebody and stands as from before, a note's words for one: it tells nothing about who
    // was there, but a fact in its words is not for who only saw the paper go by.
    const now = w.entries.filter(e => e.turn === w.turn)
    const notTheirs = (id: Id, text: string): boolean => now.some(e => e.before && !e.heard.includes(id)
      && sharedWords(text, [e.text], [...inSight(w), ...now.filter(x => x.heard.includes(id)).map(x => x.text)]).length > 0)
    const witnesses = (about: readonly Id[]): Id[] => present(w)
      .filter(p => (travelled && p.follows ? turn : here).every(e => e.heard.includes(p.id)) && (only === null || only.includes(p.id)))
      .filter(p => !travelled || p.follows || (about.some(a => there.has(a)) && about.every(a => a === HERO || there.has(a))))
      .map(p => p.id)
    d.put(...fresh.map((f, i): Event => {
      const about = f.about.filter(a => ids.has(a))
      // With clues or an untold fact in the beat, what it shows may be theirs alone: only the hero is known to have it.
      let others = beat.clues.length > 0 || untold ? [] : witnesses(about).filter(id => !notTheirs(id, f.text))
      if (this.#quotes(w, f.text, others)) others = []
      return { k: "fact", how: "saw", knownBy: [HERO, ...others], fact: { id: `turn${w.turn}.${i + 1}`, text: f.text.trim(), tells: [], about } }
    }))
    const met = present(w).map(p => p.id)
    d.put(...c.claims.slice(0, 2).filter(x => met.includes(x.by) && x.text.trim() !== "").map((x): Event => ({ k: "claim", by: x.by, text: x.text.trim() })))
    // Only words that the player did write, and short, so that a model that writes at length cannot fill the save.
    const selves = [...new Set(c.self.map(s => s.trim()))].filter(s => player !== null && s.length <= 160 && holds(player, s))
    d.put(...selves.slice(0, 2).map((text): Event => ({ k: "self", text })))
    const lost = c.lost.filter(i => w.hero.items.includes(i))
    if (c.gained.length + lost.length > 0) d.put({ k: "items", gained: c.gained, lost })
  }

  /** Whether a text quotes what one of these people, or a faction they report to, does not have: that would break the seal on each later turn. */
  #quotes(w: World, text: string, people: readonly Id[]): boolean {
    const theirs = Object.values(w.factions).filter(x => x.members.some(m => people.includes(m))).map(x => x.id)
    return [...people, ...theirs].some(who => {
      const person = w.people[who]
      const back = person === undefined ? [] : keptBack(w, person)
      // A faction gets the new text after its report: by then it has all that its members have to report now.
      const then = { ...w, time: w.time + (w.factions[who]?.report ?? 0) }
      const has = new Set(factsOf(then, who).map(k => k.id).filter(id => !back.includes(id)))
      return Object.values(w.facts).some(k => !has.has(k.id) && [k.text, ...k.tells].some(t => holds(text, t)))
    })
  }

  async #factions(d: Draft): Promise<void> {
    const w = d.world
    for (const { id, members } of Object.values(w.factions)) {
      if (members.length > 0 && members.every(m => ["dead", "gone"].includes(w.people[m]!.state))) continue
      for (;;) {
        const { scheme, report } = w.factions[id]!
        if (scheme.at >= scheme.steps.length || w.time - scheme.last < scheme.every) break
        const m = await this.#as(w, id, factionJob(w, id))
        if (m.move === "spread" && m.rumour !== null && m.place !== null && w.places[m.place] !== undefined) {
          const next = scheme.steps[scheme.at]!
          const plain = [next.does, ...next.tells].some(t => holds(m.rumour!, t))
          if (!plain && (await this.#leaks(w, [m.rumour]))?.length === 0) d.put({ k: "rumour", rumour: { by: id, text: m.rumour, place: m.place, arrives: w.time + report } })
        }
        d.put({ k: "scheme", faction: id, advanced: m.move === "advance" })
      }
    }
  }
}

export function replay(seed: Seed, events: readonly Event[]): World {
  const w = found(seed)
  for (const e of structuredClone(events)) applyTo(w, e)
  return w
}

const dueHere = (w: World): string[] => w.due.filter(x => x.place === w.here && x.quiet !== true).map(x => x.text)
const quietHere = (w: World): string[] => w.due.filter(x => x.place === w.here && x.quiet === true).map(x => x.text)

/** The plain line for an act apart, true whether or not anybody moved. A name that one of them has not heard is left out. */
function wentApart(w: World, near: readonly Id[], by: readonly Id[]): string {
  const them = near.map(id => (by.every(b => called(w, b, id) === w.people[id]!.name) ? w.people[id]!.name : w.people[id]!.called))
  const place = w.places[w.here]!.name
  if (/^fr/i.test(w.language)) return `Ici (${place}), il se passe entre l'inconnu et ${them.join(" et ")} quelque chose que les autres ne peuvent ni entendre ni comprendre.`
  return `At ${place}, something passes between the stranger and ${them.join(" and ")} that the others cannot hear or make out.`
}

/** "The tall watchman spits over the rail.", out of what an actor does. */
function acts(name: string, does: string): string {
  const what = does.replace(/[\s.]+$/, "")
  const whole = what.toLowerCase().startsWith(name.toLowerCase()) ? what : `${name} ${what.charAt(0).toLowerCase()}${what.slice(1)}`
  return `${whole.charAt(0).toUpperCase()}${whole.slice(1)}${/[!?…]$/.test(whole) ? "" : "."}`
}

/** The narrator's job when it starts before the actors have answered: it is told who will speak, and no more. */
const besideJob = (w: World, scene: Scene, cues: readonly Cue[]): Job<Telling> => narratorJob(w, { ...scene, speaking: cues.map(c => c.who) })

const trimmed = (l: Line): Line => ({ says: l.says?.trim() || null, does: l.does?.trim() || null, lying: l.lying, tells: l.tells, stance: l.stance })

const oneStep = (from: Stance, to: Stance): Stance => STANCES[STANCES.indexOf(from) + Math.sign(STANCES.indexOf(to) - STANCES.indexOf(from))]!

function shownPending(p: Pending | null): PublicPending | null {
  if (p === null) return null
  return p.kind === "check" ? { kind: "check", tries: p.tries, why: p.why, trait: p.trait, skill: p.skill } : { ...p }
}
