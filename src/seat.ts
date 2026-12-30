/**
 * A seat is a chair at the table: one job, filled by one agent. What fills it is a function, so a seat can be a Claude
 * model, a scripted answer in a test, another agent, or a person.
 */

import { z } from "zod"

export const ROLES = ["director", "solo", "actor", "cast", "warden", "narrator", "chronicler", "faction", "architect"] as const
export type Role = (typeof ROLES)[number]

export interface Call {
  role: Role
  /** Who the seat plays, for an actor or a faction. */
  as: string | null
  system: string
  user: string
  /**
   * Places in `user`, in order, where a part ends that later calls of this seat are likely to start with again, letter for
   * letter. For a provider that can read the start of a prompt from a cache. Another one leaves it aside: `user` is whole.
   */
  stable?: readonly number[]
  /** JSON Schema of the answer. */
  schema: Record<string, unknown>
  signal: AbortSignal
  /**
   * Given when the answer can be used while it is written: a provider that can stream calls it with the text so far. A
   * provider that does not know it changes nothing.
   */
  onText?: (soFar: string) => void
}
export interface Usage { model: string; inputTokens: number; outputTokens: number; usd: number | null; /** Time spent in the model's API, when the provider knows it. */ apiMs?: number }
export interface Answer { value: unknown; usage?: Usage }
export type Provider = (call: Call) => Promise<Answer>

/**
 * Who sits where. `actor:corl` seats somebody for one character only, and wins over `actor`. A `cast` seat is taken up
 * only when it is named: it writes the lines of all who speak in one call. So is a `solo` seat, which decides the turn and
 * writes its scene in one call.
 */
export type Seats = Provider | ({ default: Provider } & { [seat: string]: Provider })

export interface Job<T> {
  role: Role; as: string | null; system: string; user: string; schema: z.ZodType<T>
  /** As in `Call`. */
  stable?: readonly number[]
  /** What an answer means by a field it leaves out. These fields of an object are not required of the model. */
  empty?: Record<string, unknown>
  /** Fields of `empty` that are asked for all the same: only required ones are sure to come in the order of the schema. */
  first?: readonly string[]
  /** Puts an answer in the form in which it is read, before anything else is done with it. */
  tidy?: (value: T) => T
  /** Problems the answer has, in words its writer can act on. None: it is taken. */
  check?: (value: T) => string[]
  onText?: (soFar: string) => void
  /** True once a part of an answer was shown to the player: the call is then not made again. */
  shown?: () => boolean
}
export interface CallRecord { role: Role; as: string | null; ms: number; attempt: 1 | 2; problems: string[]; usage: Usage | null }

export const DEFAULT_TIMEOUT = 90_000
/** Why the signal of a call fires when nobody waits for its answer any more. */
export const NOT_NEEDED = "no longer needed"

export class SeatError extends Error {
  /** Whose seat it was, for an actor or a faction. */
  readonly as: string | null
  constructor(readonly role: Role, message: string, options?: { cause?: unknown; as?: string | null }) {
    const as = options?.as ?? null
    super(`${as === null ? role : `${role}:${as}`}: ${message}`, options)
    this.as = as
    this.name = "SeatError"
  }
}

export function seatFor(seats: Seats, role: Role, as: string | null): Provider {
  if (typeof seats === "function") return seats
  return (as === null ? undefined : seats[`${role}:${as}`]) ?? seats[role] ?? seats.default
}

/** How long one call may take: the same for every seat, or by role, with `default` for the others. */
export type Timeouts = number | (Partial<Record<Role, number>> & { default?: number })

export interface AskOptions { seats: Seats; timeoutMs: Timeouts; onCall?: ((r: CallRecord) => void) | undefined; /** Gives the call up: it was made on a guess. */ signal?: AbortSignal }

/**
 * Asks once, and once more with the problems when there are some. The second answer is taken as it is if its shape is
 * right: the caller drops what is still not allowed, so a stubborn model costs one more call and never a turn.
 */
export async function ask<T>(job: Job<T>, { seats, timeoutMs, onCall, signal }: AskOptions): Promise<T> {
  const provider = seatFor(seats, job.role, job.as)
  const ms = typeof timeoutMs === "number" ? timeoutMs : (timeoutMs[job.role] ?? timeoutMs.default ?? DEFAULT_TIMEOUT)
  const schema = z.toJSONSchema(job.schema) as Record<string, unknown>
  delete schema["$schema"]
  const { empty } = job
  if (empty !== undefined) schema["required"] = (schema["required"] as string[]).filter(k => !(k in empty) || job.first?.includes(k))
  const whole = (value: unknown): unknown => (empty !== undefined && typeof value === "object" && value !== null && !Array.isArray(value) ? { ...empty, ...value } : value)
  let user = job.user
  let kept: { value: T } | null = null
  for (const attempt of [1, 2] as const) {
    const started = Date.now()
    const abort = new AbortController()
    let timer: ReturnType<typeof setTimeout> | undefined
    let answer: Answer
    let quit: (() => void) | undefined
    try {
      signal?.throwIfAborted()
      answer = await Promise.race([
        provider({ role: job.role, as: job.as, system: job.system, user, schema, signal: abort.signal, ...(job.stable === undefined ? {} : { stable: job.stable }), ...(job.onText === undefined ? {} : { onText: job.onText }) }),
        new Promise<never>((_, reject) => {
          const stop = (why: Error): void => { abort.abort(why); reject(why) }
          timer = setTimeout(() => stop(new Error(`no answer in ${ms} ms`)), ms)
          quit = () => stop(new Error(NOT_NEEDED))
          signal?.addEventListener("abort", quit)
        }),
      ])
    } catch (e) {
      // A first answer that only had problems is still an answer.
      if (kept !== null) return kept.value
      throw new SeatError(job.role, e instanceof Error ? e.message : String(e), { cause: e, as: job.as })
    } finally {
      clearTimeout(timer)
      if (quit !== undefined) signal?.removeEventListener("abort", quit)
    }
    const parsed = job.schema.safeParse(whole(answer.value))
    if (parsed.success && job.tidy !== undefined) parsed.data = job.tidy(parsed.data)
    const problems = parsed.success ? (job.check?.(parsed.data) ?? []) : [`the answer does not follow the schema: ${z.prettifyError(parsed.error)}`]
    onCall?.({ role: job.role, as: job.as, ms: Date.now() - started, attempt, problems, usage: answer.usage ?? null })
    if (parsed.success) {
      if (problems.length === 0) return parsed.data
      kept = { value: parsed.data }
    }
    // What was shown can not be written again.
    if (job.shown?.()) {
      if (kept !== null) return kept.value
      throw new SeatError(job.role, problems.join("; "), { as: job.as })
    }
    user = `${job.user}\n\n<check>\nYour last answer was not taken. Write the whole answer again without these faults:\n${problems.map(p => `- ${p}`).join("\n")}\n</check>`
  }
  if (kept !== null) return kept.value
  throw new SeatError(job.role, "two answers did not follow the schema", { as: job.as })
}
