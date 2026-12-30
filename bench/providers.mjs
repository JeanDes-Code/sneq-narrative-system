// What fills the seats of a run, and the judges. The same for every version of the library under test.
import { spawn } from "node:child_process"
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { join, resolve } from "node:path"
import { pathToFileURL } from "node:url"
import { fit } from "./canned.mjs"
import { semaphore } from "./common.mjs"

const SONNET = "claude-sonnet-5-6"
const HAIKU = "claude-haiku-5-5"
const OPUS = "claude-opus-5-6"
/** A copy of DEFAULT_SEATS in src/providers/anthropic.ts, which needs the SDK to be imported. */
export const SEATS = {
  director: { model: SONNET, effort: "low" },
  solo: { model: SONNET, effort: "low" },
  architect: { model: SONNET, effort: "medium" },
  actor: { model: SONNET, effort: "low" },
  cast: { model: SONNET, effort: "low" },
  narrator: { model: SONNET, effort: "low" },
  warden: { model: HAIKU, effort: "low" },
  chronicler: { model: HAIKU, effort: "low" },
  faction: { model: HAIKU, effort: "low" },
}

/** The seats of a run: `soloModel` changes the model of the one that writes the turn. */
const seatsWith = soloModel => (soloModel === undefined ? SEATS : { ...SEATS, solo: { ...SEATS.solo, model: soloModel } })

/** Runs a command with `input` on stdin, and gives its stdout. `onLine` gets each whole line as it comes. */
function run(command, argv, { input, cwd, signal, onLine }) {
  return new Promise((done, fail) => {
    const child = spawn(command, argv, { cwd, signal, stdio: ["pipe", "pipe", "pipe"] })
    let out = ""
    let err = ""
    let from = 0
    child.stdout.setEncoding("utf8").on("data", s => {
      out += s
      if (onLine) for (let end; (end = out.indexOf("\n", from)) >= 0; from = end + 1) onLine(out.slice(from, end))
    })
    child.stderr.setEncoding("utf8").on("data", s => { err += s })
    child.on("error", fail)
    child.on("close", code => done({ out, err, code }))
    child.stdin.on("error", () => undefined).end(input)
  })
}

/** What the lines of a `stream-json` output add to the answer, for `onText`. The answer is the input of the one tool there is. */
export function follower(onText) {
  let soFar = ""
  return line => {
    let e
    try { e = JSON.parse(line).event } catch { return }
    if (e?.type === "content_block_start" && e.content_block?.type === "tool_use") onText(soFar = "")
    else if (e?.delta?.type === "input_json_delta") onText(soFar += e.delta.partial_json ?? "")
  }
}

/** The last word of a `stream-json` output, as text. Its keys come in any order. */
export const resultIn = out => out.split("\n").findLast(l => { try { return JSON.parse(l).type === "result" } catch { return false } })

async function once(job) {
  const argv = [
    "-p", "--safe-mode", "--no-chrome", "--permission-mode", "default", "--disable-slash-commands", "--setting-sources", "",
    "--strict-mcp-config", "--no-session-persistence", "--tools", "", "--settings", JSON.stringify({ outputStyle: "default" }),
    ...(job.onText ? ["--output-format", "stream-json", "--include-partial-messages", "--verbose"] : ["--output-format", "json"]), "--json-schema", JSON.stringify(job.schema), "--system-prompt", job.system, "--model", job.model, "--effort", job.effort,
  ]
  const { out, err, code } = await run("claude", argv, { input: job.user, cwd: job.cwd, signal: job.signal, ...(job.onText ? { onLine: follower(job.onText) } : {}) })
  let r
  // The command can print other lines before its answer.
  try { r = JSON.parse(job.onText ? resultIn(out) : out.slice(Math.max(0, out.search(/^\{"/m)))) }
  catch { throw new Error(`the claude command gave no answer (exit ${code}): ${(err || out).slice(0, 300)}`) }
  const u = r.usage ?? {}
  const usage = {
    model: job.model, usd: r.total_cost_usd ?? null, outputTokens: u.output_tokens ?? 0,
    inputTokens: (u.input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0),
    ...(r.duration_api_ms === undefined ? {} : { apiMs: r.duration_api_ms }),
  }
  try {
    if (r.is_error) throw new Error(r.result ?? "the claude command failed")
    return { value: r.structured_output ?? JSON.parse(r.result ?? ""), usage }
  } catch (e) { throw Object.assign(e, { usage }) }
}

/** What all the attempts of one call spent. No `apiMs` when one had none: then the time taken here is what counts. */
function total(attempts) {
  if (attempts.length === 1) return attempts[0]
  const all = attempts.map(u => u ?? {})
  const sum = key => all.reduce((n, u) => n + (u[key] ?? 0), 0)
  return {
    model: all.findLast(u => u.model)?.model, attempts: all.length, inputTokens: sum("inputTokens"), outputTokens: sum("outputTokens"),
    usd: all.every(u => u.usd == null) ? null : sum("usd"),
    ...(all.every(u => u.apiMs !== undefined) ? { apiMs: sum("apiMs") } : {}),
  }
}

/** One `claude` process for each call, at most `jobs` at once, and one more try when a process fails. */
export function claudeRunner({ jobs, cwd, attempt = once }) {
  mkdirSync(cwd, { recursive: true })
  const slot = semaphore(jobs)
  return job => slot(async () => {
    const spent = []
    for (;;) {
      try {
        const answer = await attempt({ ...job, cwd })
        return { ...answer, usage: total([...spent, answer.usage]) }
      } catch (e) {
        spent.push(e.usage)
        if (spent.length > 1 || job.signal?.aborted) throw Object.assign(e, { usage: total(spent) })
      }
    }
  })
}

export function claude({ soloModel, ...options }) {
  const ask = claudeRunner(options)
  const seats = seatsWith(soloModel)
  // Only the call that others are started from while it is written is followed.
  return call => ask({ ...seats[call.role], system: call.system, user: call.user, schema: call.schema, signal: call.signal, ...(call.role === "solo" && call.onText ? { onText: call.onText } : {}) })
}

export class BudgetError extends Error { name = "BudgetError" }

/** USD for a million tokens, input and output, as in src/providers/anthropic.ts. */
const PRICES = { [SONNET]: [2, 10], [HAIKU]: [0.1, 0.5], [OPUS]: [4, 20] }
const MAX_OUTPUT = 16_000

/** The library's API provider. It stops before a call that could take the total past `maxUsd`. */
export async function api({ lib, maxUsd, jobs, provider, soloModel }) {
  const seats = seatsWith(soloModel)
  const inner = provider ?? (await import(pathToFileURL(join(resolve(lib), "dist", "providers", "anthropic.js")).href)).anthropic({ seats })
  const slot = semaphore(jobs)
  const money = { spent: 0, held: 0, stopped: false }
  const call = c => slot(async () => {
    const [input, output] = PRICES[seats[c.role].model]
    // Two characters a token is more than any text takes.
    const worst = (((c.system.length + c.user.length + JSON.stringify(c.schema).length) / 2) * input + MAX_OUTPUT * output) / 1e6
    if (money.stopped || money.spent + money.held + worst > maxUsd) {
      money.stopped = true
      throw new BudgetError(`the next call could pass --max-usd ${maxUsd}: ${money.spent.toFixed(4)} spent`)
    }
    money.held += worst
    try {
      const from = performance.now()
      const answer = await inner(c)
      money.spent += answer.usage?.usd ?? worst
      // The wait for a free place in the bench is not the API's.
      return { ...answer, usage: { ...answer.usage, apiMs: performance.now() - from } }
    } catch (e) {
      // A call that failed may have been billed.
      money.spent += worst
      throw e
    } finally { money.held -= worst }
  })
  return Object.assign(call, { money })
}

const block = (text, tag) => new RegExp(`<${tag}>\\n([\\s\\S]*?)\\n</${tag}>`).exec(text)?.[1] ?? ""

/**
 * Canned answers, for tests of the bench. People named in the player's words answer. With "whisper" in those words, only
 * the first one named hears, and the chronicler then writes the words down as a fact. Each answer takes the shape of the
 * schema the engine sends, so that a new field of the library does not get it refused. `replies` are given as they are.
 */
export function fake(replies = {}) {
  const canned = {
    director: c => {
      const said = block(c.user, "player")
      const named = [...block(c.user, "people").matchAll(/^([\w.-]+): ([^,]+),/gm)].filter(m => said.includes(m[2]))
        .sort((a, b) => said.indexOf(a[2]) - said.indexOf(b[2])).map(m => m[1])
      const whisper = /whisper/i.test(said)
      return {
        heard: "story", answer: null, seen: `The stranger says: "${said}"`, seenBy: whisper ? named.slice(0, 1) : null, realises: [], happens: [], clues: [],
        speakers: named.slice(0, whisper ? 1 : 2).map(who => ({ who, does: "answers", gives: [] })), dropsCheck: false, check: null, handoff: null,
        travel: null, moves: [], harmed: [], items: { gained: [], lost: [] }, hours: 0,
      }
    },
    actor: () => ({ says: "Ask me again when the tide turns.", does: null, lying: false, tells: [], stance: null }),
    solo: c => {
      const { speakers, ...rest } = canned.director({ user: c.user.replace(/<person id="([^"]+)">\n([^.\n]+)\.[^\n]*\n/g, "<people>\n$1: $2,\n</people>\n") })
      return { blocks: [{ prose: "The fog moves." }, ...speakers.map(s => ({ who: s.who, says: "Ask me again when the tide turns." }))], ...rest, speakers: [] }
    },
    cast: c => ({ blocks: [{ prose: "The fog moves." }, ...[...c.user.matchAll(/^<speaker id="([^"]+)">$/gm)].map(m => ({ who: m[1], says: "Ask me again when the tide turns." }))] }),
    warden: () => ({ leaks: [] }),
    narrator: c => ({
      blocks: [{ prose: "The fog moves.", line: null }, ...[...block(c.user, "lines").matchAll(/^(\d+)\. (.*)$/gm)].filter(m => !m[2].includes("(says nothing")).map(m => ({ prose: null, line: Number(m[1]) }))],
    }),
    chronicler: c => {
      const said = block(c.user, "player")
      return { facts: /whisper/i.test(said) ? [{ text: `The stranger said quietly: ${said}`, about: [] }] : [], claims: [], gained: [], lost: [] }
    },
    faction: () => ({ move: "advance", rumour: null, place: null }),
  }
  return async call => {
    const reply = replies[call.role] ?? canned[call.role]
    if (!reply) throw new Error(`the fake has no answer for the ${call.role}`)
    const value = replies[call.role] || !call.schema ? reply(call) : fit(call.schema, reply(call))
    return { value, usage: { model: "fake", inputTokens: Math.ceil(call.user.length / 4), outputTokens: 10, usd: 0, apiMs: 10 } }
  }
}

/** A judge: one prompt, one JSON answer. Gives `ask({ system, user, schema }) -> value`. */
export function judge(kind, { jobs, cwd }) {
  if (kind === "claude") {
    const run = claudeRunner({ jobs, cwd })
    return async job => (await run({ ...job, model: "claude-opus-5-6", effort: "low", signal: AbortSignal.timeout(600_000) })).value
  }
  if (kind !== "codex") throw new Error(`there is no judge called "${kind}": claude or codex`)
  mkdirSync(cwd, { recursive: true })
  const slot = semaphore(jobs)
  const exec = async ({ system, user, schema }) => {
    const dir = mkdtempSync(join(cwd, "codex-"))
    try {
      writeFileSync(join(dir, "schema.json"), JSON.stringify(schema))
      const answer = join(dir, "answer.json")
      const { out, err, code } = await run("codex", [
        "exec", "--sandbox", "read-only", "--skip-git-repo-check", "--ephemeral", "--ignore-user-config", "--ignore-rules",
        "--model", "gpt-6.2-sol", "--output-schema", join(dir, "schema.json"), "--output-last-message", answer, "-",
      ], { input: `${system}\n\n${user}`, cwd: dir, signal: AbortSignal.timeout(600_000) })
      if (code !== 0) throw new Error(`codex failed (exit ${code}): ${(err || out).slice(-300)}`)
      return JSON.parse(readFileSync(answer, "utf8"))
    } finally { rmSync(dir, { recursive: true, force: true }) }
  }
  return job => slot(() => exec(job).catch(() => exec(job)))
}
