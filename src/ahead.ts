/** What can be read of an answer that is still being written, and the calls that can start on it before it is whole. */

import { onlySaid, Script } from "./agents/cast.js"
import { ask, type AskOptions, type Job } from "./seat.js"
import type { Shelf } from "./shelf.js"
import type { Beat } from "./world.js"

/** The parts of an answer that are whole so far. */
export interface Parts {
  /** The blocks of its scene. */
  blocks: Script["blocks"]
  /** True once no more blocks can come. */
  closed: boolean
  /** Its other fields. */
  fields: Record<string, unknown>
}

/** Reads one JSON object as far as it goes. A block that is not one ends the scene there. */
export function partsOf(text: string): Parts {
  const out: Parts = { blocks: [], closed: false, fields: {} }
  let depth = 0
  let quoted = false
  let key: string | null = null
  /** Where the string, the value and the block that are being read start. */
  let from = 0
  let value = -1
  let block = 0
  let broken = false
  const end = (at: number): void => {
    if (key === null || value < 0) return
    if (key === "blocks") out.closed = !broken
    else try { out.fields[key] = JSON.parse(text.slice(value, at)) } catch { /* It is not whole after all. */ }
    key = null
    value = -1
  }
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!
    if (quoted) {
      if (c === "\\") i++
      else if (c === '"') {
        quoted = false
        if (depth === 1 && key === null) key = JSON.parse(text.slice(from, i + 1)) as string
        else if (depth === 1) end(i + 1)
      }
      continue
    }
    if (depth === 1 && key !== null && value < 0 && !/[\s:]/.test(c)) value = i
    if (c === '"') { quoted = true; from = i }
    else if (c === "{" || c === "[") {
      if (++depth === 3 && key === "blocks") block = i
    } else if (c === "}" || c === "]") {
      depth--
      if (depth === 2 && key === "blocks" && !broken) {
        const read = parsed(text.slice(block, i + 1))
        if (read === null) broken = true
        else out.blocks.push(...onlySaid([read]))
      } else if (depth === 1) end(i + 1)
      else if (depth === 0) end(i)
    } else if (c === "," && depth === 1) end(i)
  }
  return out
}

function parsed(text: string): Script["blocks"][number] | null {
  try { return Script.shape.blocks.element.safeParse(JSON.parse(text)).data ?? null } catch { return null }
}

/** Whether these blocks begin with those. */
export const startsWith = (blocks: Script["blocks"], those: Script["blocks"]): boolean =>
  those.every((b, i) => JSON.stringify(b) === JSON.stringify(blocks[i]))

/**
 * Calls that were made on a guess at what an answer will be. What one of them says counts only for a job that is word
 * for word the one it was asked, so a wrong guess costs a call and nothing else.
 */
export class Ahead {
  readonly #asked = new Map<string, Promise<{ v: unknown } | null>>()
  readonly #over = new AbortController()
  /** The lines of a plan that were given to be read, by the call that got them. */
  readonly lines: string[][] = []
  /** The turns that the writer of the answer has something of in its prompt. */
  had: ReadonlySet<number> = new Set()
  /** The blocks of the answer that the host has, as they were written, and as they were given. */
  readonly given: Script["blocks"] = []
  readonly handed: Beat["blocks"] = []
  /** True once the end of the turn decides what is shown: no early reading gives a block any more. */
  shut = false
  /** What the prompt of the one call left on the shelf. It counts once the turn is kept. */
  shelf: Shelf | undefined
  constructor(readonly options: AskOptions) {}

  has(job: Asked): boolean { return this.#asked.has(keyOf(job)) }

  start<T>(job: Job<T>): void {
    if (this.has(job) || this.#over.signal.aborted) return
    this.#asked.set(keyOf(job), ask(job, { ...this.options, signal: this.#over.signal }).then(v => ({ v }), () => null))
  }

  /** The answer to this job: the early one, or a new one when there is none or it failed. */
  async ask<T>(job: Job<T>): Promise<T> {
    const early = await this.#asked.get(keyOf(job))
    return early ? (early.v as T) : ask(job, this.options)
  }

  /** The early answer to this job. Null when there is none or it failed: nothing is asked for it. */
  async early<T>(job: Job<T>): Promise<T | null> { return ((await this.#asked.get(keyOf(job)))?.v as T | undefined) ?? null }

  /** Gives up the calls that are still running. */
  end(): void { this.#over.abort() }
}

type Asked = Pick<Job<unknown>, "role" | "system" | "user">
const keyOf = (job: Asked): string => `${job.role}\n${job.system}\n${job.user}`
