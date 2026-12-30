/**
 * What the prompt of the one call keeps from turn to turn, in the order it was put there. A provider reads the start of
 * a prompt from its cache for a small part of the price, as long as not one letter of it has changed. So a line that is
 * given stays where it is while it is true and wanted, new ones go after it, and what changes each turn comes last.
 *
 * It is plain JSON, and nothing depends on it but the price: a lost shelf is only filled again.
 */
export interface Shelf {
  /** What stands before the lines. When it changes, all that follows is written again. */
  head: string
  /** Each part as it was sent, and the lines in it: which one, where it begins in `text` and how long it is. */
  parts: { text: string; lines: Place[] }[]
  /** What stands after the lines. It is written again each time that lines are added. */
  foot: string
  /** Which lines the last turn wanted. */
  wanted: string[]
  /** Characters given beside the shelf since the last part was put there, that would have been read from it. */
  owed: number
}
/** `id`: the fact or the entry. `text`: how the line reads. */
export interface Shelved { id: string; text: string }
type Place = [id: string, at: number, length: number]

export const emptyShelf = (): Shelf => ({ head: "", parts: [], foot: "", wanted: [], owed: 0 })

/** Characters of lines that nobody asked for this turn and that may stay. They cost next to nothing there, but they are more to read. */
const IDLE = 12_000
/** New lines wait until they have cost this many times the length of the foot. Between 1 and 4 the price hardly moves. */
const WAIT = 2.5

/** Whether this build can read what is there. An older one kept the words of each line a second time. */
const readable = (shelf: Shelf): boolean => shelf.parts.every(p => p.lines.every(l => Array.isArray(l)))
const linesOf = (parts: Shelf["parts"]): Shelved[] => parts.flatMap(p => p.lines.map(([id, at, length]) => ({ id, text: p.text.slice(at, at + length) })))
const chars = (lines: readonly Shelved[]): number => lines.reduce((sum, l) => sum + l.text.length + 1, 0)

/**
 * Puts the lines of this turn on the shelf, and gives back the ids that stand there now. `wanted`: the lines that may
 * stand there, in order, with `sure` for one that will be wanted again. `now`: how a line would read at this moment, or
 * null when it may not be given. `write`: a part from its lines, with the words of
 * each as they are.
 *
 * A line has a place once it is wanted for the second turn running, or is `sure`: one that comes up once would only be in
 * the way. Lines that wait are given beside the shelf, by the caller. One that `shifts` may soon read otherwise: it goes
 * in a part after the others, so that they stay where they are when it does.
 */
export function shelve(shelf: Shelf, head: string, foot: string, wanted: readonly (Shelved & { sure: boolean; shifts?: boolean })[], now: (id: string) => string | null, write: (lines: readonly Shelved[]) => string): Set<string> {
  if (!readable(shelf)) Object.assign(shelf, emptyShelf())
  const ids = new Set(wanted.map(l => l.id))
  const before = new Set(shelf.wanted)
  const part = (lines: readonly Shelved[]): Shelf["parts"][number] => {
    const text = write(lines)
    return { text, lines: lines.map(l => [l.id, text.indexOf(l.text), l.text.length]) }
  }
  const fresh = shelf.head !== head || shelf.parts.length === 0
  if (fresh) shelf.parts = []
  shelf.head = head

  // What is not true any more goes at once. What is only not wanted goes when there is enough of it.
  const idle = chars(linesOf(shelf.parts).filter(l => !ids.has(l.id)))
  const wrong = shelf.parts.findIndex(p => linesOf([p]).some(l => now(l.id) !== l.text))
  const from = idle > IDLE ? 0 : wrong < 0 ? shelf.parts.length : wrong
  const loose = new Set(linesOf(shelf.parts.splice(from)).map(l => l.id))
  const kept = new Set(linesOf(shelf.parts).map(l => l.id))
  const added = wanted.filter(l => !kept.has(l.id) && (fresh || l.sure || loose.has(l.id) || before.has(l.id)))
  shelf.owed += chars(added)
  const waits = !fresh && loose.size === 0 && shelf.foot === foot && shelf.owed < foot.length * WAIT
  if (waits) added.length = 0
  else shelf.owed = 0
  for (const lines of [added.filter(l => !l.shifts), added.filter(l => l.shifts)]) if (lines.length > 0) shelf.parts.push(part(lines))
  shelf.foot = foot
  shelf.wanted = [...ids]
  return new Set([...kept, ...added.map(l => l.id)])
}
