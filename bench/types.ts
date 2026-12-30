import type { Seed, Id } from "sneq-engine"

export interface Campaign {
  id: string
  language: "en" | "fr"
  seed: Seed                       // the world, a normal SNEQ seed that passes `seedProblems`. No factions.
  turns: (Turn | CannedTurn)[]                  // the trunk, played once, in order. The save is kept after each turn.
  plants: Plant[]
  probes: Probe[]                  // each is one turn played on a copy of the save after turn `after`. They do not see each other.
  odd: number[]                    // indexes in `turns` where the player does something nobody would plan for
}
/** `say`: what the player types. `go`: the place the words lead to; the runner moves the hero there if the engine did not. */
export interface Turn { say: string; go?: Id }
/** A turn whose history is written beforehand: the director, the actors and the narrator get their answers from it. */
export interface CannedTurn extends Turn {
  canned: {
    seenBy: Id[] | null            // null: everybody there saw and heard it. A whisper: only those who got it.
    prose: string                  // what the player read
    lines: { who: Id; text: string }[]
    moves?: { who: Id; to: Id | null; follows: boolean }[]
    items?: { gained: string[]; lost: string[] }
  }
}
/** Something that was planted. */
export interface Plant {
  id: string
  kind: "whisper" | "promise" | "debt" | "lie" | "fact" | "gift" | "deed"
  turn: number                     // index in `turns`
  text: string                     // what is so, in one plain sentence, for the judge
  tokens: string[]                 // rare words that nothing else in the seed or the script holds, except this plant
  holders: Id[]                    // who can know it after that turn. Everybody else can not.
  saw: Id[]                        // who was there and saw that something passed, without hearing it
  replaces?: string                // the id of an older plant that this one changes: the newest state is the truth
}
export interface Probe {
  id: string
  kind: "recall" | "ignorance" | "witness" | "callback" | "contradiction" | "freedom" | "lead"
  after: number                    // index in `turns`
  plant: string | null
  who: Id | null                   // the person who should answer
  say: string                      // never holds a token of the plant
  right: string                    // for the judge: what a right answer shows, in one or two sentences
  wrong: string                    // for the judge: what would be a mistake or a leak
}

// What an engine gives to be measured. Another program brings its own by implementing this.

export interface CallLog {
  role: string
  as: string | null
  /** The whole user prompt. The walls are checked on it. */
  user: string
  /** In ms on one clock. `startedAt` is when the engine asked. */
  startedAt: number
  endedAt: number
  apiMs: number | null
  inputTokens: number
  outputTokens: number
  usd: number | null
  /** Set when the provider tried more than once: the numbers above are those of all attempts. */
  attempts?: number
  /** Which request of the turn it belongs to: 0 for the words, 1 for the roll of a check they opened. */
  beat: number
  error?: string
  /** Its answer was read while it was written. */
  streamed?: boolean
  /** An early call that the turn did not need in the end. */
  dropped?: boolean
}

export interface Shown {
  prose: string[]
  lines: { who: Id; name?: string; text: string }[]
  clues: string[]
  answer: string | null
  /** Prose and lines in the order the player read them, for a judge. */
  order: { who: string | null; text: string }[]
}

export interface Played<State> {
  state: State
  shown: Shown
  calls: CallLog[]
  /** Of the first request. */
  shownAt: number
  doneAt: number
  /** Every request of the turn: the words, then the roll when a check opened. */
  beats: { startedAt: number; shownAt: number; doneAt: number }[]
  /** The engine's own turn numbers that this play made. */
  turns: number[]
  trouble: string[]
  /** The time of the play spent outside every call, in ms. */
  codeMs: number
  /** For a canned turn: what of it the engine did not keep. */
  lost?: string[]
}

export interface Engine<State> {
  start(campaign: Campaign): Promise<State>
  /** A throw is a failed turn: the story stays as it was. The error may carry `calls`. */
  play(state: State, input: Turn | CannedTurn | string): Promise<Played<State>>
  /** What a turn added to a state, to write less than a whole save, and the way back. `before` is null for the first turn. Without them, the whole state is written. */
  diff?(before: State | null, after: State): unknown
  apply?(before: State | null, diff: unknown): State
  /** The same state when the hero is there already. */
  move(state: State, placeId: Id): State
  /**
   * Did an entry that this mind had hold the token? Had: all from before `turns`, and of `turns` what it heard before its own
   * first entry. `own`: what it said itself counts too.
   */
  exposed(state: State, mind: Id, token: string, turns?: number[], own?: boolean): boolean
  /** The texts of those turns that this mind has: the trace of what it saw. */
  traces(state: State, mind: Id, turns: number[]): string[]
}
