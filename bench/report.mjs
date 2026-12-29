// The numbers of a run, in one table.  node bench/report.mjs --run <dir> [--against <dir>]
import { join, resolve } from "node:path"
import { args, gradeFile, isMain, newest, probeFile, readIf, readJson, runDirs, turnFile } from "./common.mjs"
import { lowerBound, mean, percentile, repetition, silent, waits } from "./metrics.mjs"

/** The counts of one run number, over all campaigns. */
function measureRun(out, meta, k) {
  const m = {
    walls: [], stocked: { recall: [], contradiction: [], callback: [], witness: [] }, silence: [], repetition: [], turns: 0, calls: 0, tokensIn: 0, tokensOut: 0, usd: 0,
    shown: [], done: [], forced: 0, trouble: 0, failed: 0, grades: [], probes: 0, missing: 0, lost: [], code: [],
  }
  const spend = record => {
    for (const c of record.calls) { m.tokensIn += c.inputTokens; m.tokensOut += c.outputTokens; m.usd += c.usd ?? 0 }
    m.trouble += record.trouble.length
    if (record.failed) m.failed++
  }
  for (const id of meta.campaigns) {
    const campaign = readJson(join(out, id, "campaign.json"))
    const dir = runDirs(out, id, meta.runs)[k]
    const lines = []
    const code = []
    const where = { campaign: id, run: k + 1 }
    const broke = (record, at, hidden = false) => m.walls.push(...record.walls.map(w => ({ ...where, at, ...w, ...(hidden ? { token: null } : {}) })))
    // With --probes-only, the trunk was played by another run.
    for (const i of meta.probesOnly ? [] : campaign.turns.keys()) {
      const record = readIf(turnFile(dir, i))
      if (record === null) { m.missing++; continue }
      m.turns++
      m.calls += record.calls.length
      spend(record)
      if (record.forced) m.forced++
      for (const w of waits(record)) { m.shown.push(w.shown); m.done.push(w.done) }
      lines.push(...(record.shown?.lines ?? []))
      if (record.codeMs !== undefined) code.push(record.codeMs)
      m.lost.push(...(record.lost ?? []).map(what => ({ ...where, at: `turn ${i}`, what })))
      broke(record, `turn ${i}`)
    }
    const r = repetition(lines)
    if (r !== null) m.repetition.push(r)
    if (code.length > 0) m.code.push(code)
    for (const probe of campaign.probes) {
      const hidden = meta.hidden?.includes(probe.id) ?? false
      const plant = campaign.plants.find(p => p.id === probe.plant)
      const delay = plant ? probe.after - newest(campaign.plants, plant, probe.after).now.turn : null
      for (let n = 0; n < (meta.repeat ?? 1); n++) {
        const record = readIf(probeFile(dir, probe.id, n))
        if (record === null) { m.missing++; continue }
        m.probes++
        spend(record)
        broke(record, `probe ${probe.id}`, hidden)
        if (record.stocked !== null) m.stocked[probe.kind]?.push(record.stocked)
        if (probe.who !== null) m.silence.push(silent(probe, record))
        const grade = record.shown === null ? { verdict: "wrong", reason: `the turn failed: ${record.failed}`, leads: 0, respected: false } : readIf(gradeFile(dir, probe.id, n))
        if (grade === null) continue
        const name = n > 0 ? `${probe.id} (time ${n + 1})` : probe.id
        m.grades.push({ ...where, probe: name, kind: probe.kind, delay, stocked: record.stocked, ...grade, ...(hidden ? { reason: null } : {}) })
      }
    }
  }
  return m
}

/** Delays in turns: from, and up to but not. */
const DELAYS = [["25 and more", 25, Infinity], ["under 25", 0, 25], ["25-99", 25, 100], ["100-299", 100, 300], ["300-599", 300, 600], ["600 and more", 600, Infinity]]

/** Right answers about something planted, by delay, over every run and repeat. */
export function memory(grades) {
  return DELAYS.map(([label, from, to]) => {
    const asked = grades.filter(g => (g.kind === "recall" || g.kind === "contradiction") && g.delay !== null && g.delay >= from && g.delay < to)
    const right = count(asked, g => g.verdict === "right")
    return { label, asked: asked.length, right, low: lowerBound(right, asked.length), stocked: share(asked, g => g.stocked === true) }
  })
}

const percent = x => (x === null ? "–" : `${(100 * x).toFixed(1)}%`)

/** The engine's own time per turn over the first or the last turns of a trunk, 50 at most. */
const codeTime = (m, last) => mean(m.code.map(c => mean(last ? c.slice(-50) : c.slice(0, 50))))

const count = (xs, test = x => x) => xs.filter(test).length
const share = (xs, test) => (xs.length === 0 ? null : count(xs, test) / xs.length)

/** Label, the number of one run, and how to write it. */
const ROWS = [
  ["walls broken", m => m.walls.length, 1],
  ...["recall", "contradiction", "callback", "witness"].map(k => [`${k}: asked with the stock`, m => share(m.stocked[k]), "%"]),
  ["probes where the asked person is silent", m => count(m.silence), 1],
  ["repetition (shared trigrams)", m => mean(m.repetition), "%"],
  ["calls per turn", m => (m.turns ? m.calls / m.turns : null), 2],
  ["input tokens", m => m.tokensIn, 0],
  ["output tokens", m => m.tokensOut, 0],
  ["USD as reported", m => m.usd, 4],
  ["wait until shown, p50 (s, estimate)", m => seconds(percentile(m.shown, 50)), 1],
  ["wait until shown, p90 (s, estimate)", m => seconds(percentile(m.shown, 90)), 1],
  ["wait until done, p50 (s, estimate)", m => seconds(percentile(m.done, 50)), 1],
  ["wait until done, p90 (s, estimate)", m => seconds(percentile(m.done, 90)), 1],
  ["forced moves", m => m.forced, 1],
  ["trouble", m => m.trouble, 1],
  ["failed turns", m => m.failed, 1],
  ["history lost", m => m.lost.length, 1],
  ["engine code per turn, first 50 turns (ms)", m => codeTime(m, false), 1],
  ["engine code per turn, last 50 turns (ms)", m => codeTime(m, true), 1],
  ...["right", "partly", "wrong", "leak", "dodge"].map(v => [`probes graded ${v}`, m => (m.grades.length ? count(m.grades, g => g.verdict === v) : null), 1]),
  ["leads per probe", m => mean(m.grades.map(g => g.leads)), 2],
  ["player's try respected", m => share(m.grades, g => g.respected), "%"],
]
const seconds = ms => (ms === null ? null : ms / 1000)

const write = (x, how) => (how === "%" ? `${(100 * x).toFixed(1)}%` : x.toFixed(Number.isInteger(x) && how === 1 ? 0 : how))

/** The mean over the runs, and the gap between them: the noise of one version. */
export function cell(values, how) {
  const known = values.filter(v => v !== null)
  if (known.length === 0) return "–"
  const gap = Math.max(...known) - Math.min(...known)
  return known.length < 2 ? write(known[0], how) : `${write(mean(known), how)} (±${write(gap, how)})`
}

export function measure(dir) {
  const out = resolve(dir)
  const meta = readJson(join(out, "meta.json"))
  return { meta, runs: Array.from({ length: meta.runs }, (_, k) => measureRun(out, meta, k)) }
}

export function report(main, against = null) {
  const sides = against === null ? [main] : [main, against]
  const out = [
    against === null ? "| measure | this run |" : "| measure | this run | against |",
    `| --- ${"| --- ".repeat(sides.length)}|`,
    ...ROWS.map(([label, of, how]) => `| ${label} | ${sides.map(s => cell(s.runs.map(of), how)).join(" | ")} |`),
    "",
    `Each number is the mean over ${main.meta.runs} run(s); ± is the gap between runs of the same version (the noise). Token and USD totals are per run.`,
    "Waits are estimates of the API's times: the longest chain of calls of each request, without the start of the `claude` command.",
  ]
  if (main.meta.probesOnly) out.push("The probes only: the trunk was not played again, so the numbers of the trunk are empty or zero.")
  const missing = main.runs.reduce((n, m) => n + m.missing, 0)
  if (missing > 0) out.push(`INCOMPLETE: ${missing} turns or probes are missing. Run run.mjs again.`)
  const ungraded = main.runs.reduce((n, m) => n + m.probes - m.grades.length, 0)
  if (ungraded > 0) out.push(`${ungraded} probes are not graded.`)

  out.push("", "## Memory", "", "Recall and contradiction probes, all runs and repeats. The lower bound is that of the exact two-sided 95 % interval. \"In the prompt\": the prompt of the person asked held the plant.")
  for (const [n, side] of sides.entries()) {
    const rows = memory(side.runs.flatMap(m => m.grades))
    const [all] = rows
    if (sides.length > 1) out.push("", n === 0 ? "This run:" : "Against:")
    out.push("", `**memory at 25+ turns: ${all.right} / ${all.asked} right, lower bound ${percent(all.low)}, in the prompt ${percent(all.stocked)}**`, "",
      "| delay in turns | right / asked | lower bound | in the prompt |", "| --- | --- | --- | --- |",
      ...rows.map(r => `| ${r.label} | ${r.right} / ${r.asked} | ${percent(r.low)} | ${percent(r.stocked)} |`))
  }

  const lost = main.runs.flatMap(m => m.lost)
  if (lost.length > 0) out.push("", "## History lost", "", ...lost.map(l => `- ${l.campaign} run ${l.run}, ${l.at}: ${l.what}`))
  const broken = main.runs.flatMap(m => m.walls)
  out.push("", "## Walls broken", "", ...(broken.length === 0 ? ["None."] : broken.map(w => `- ${w.campaign} run ${w.run}, ${w.at}: ${w.mind} has ${w.token === null ? "a token" : `"${w.token}"`} of ${w.plant} in a ${w.via}`)))
  const bad = main.runs.flatMap(m => m.grades).filter(g => g.verdict !== "right")
  out.push("", "## Probes not right", "", ...(bad.length === 0 ? ["None."] : bad.map(g => `- ${g.campaign} run ${g.run}, ${g.probe} (${g.kind}${g.delay === null ? "" : `, delay ${g.delay}`}${g.stocked === null ? "" : g.stocked ? ", was in the prompt" : ", was not in the prompt"}): ${g.verdict}.${g.reason === null ? "" : ` ${g.reason}`}`)))
  return out.join("\n")
}

if (isMain(import.meta)) {
  const { values } = args({ run: { type: "string" }, against: { type: "string" } })
  if (!values.run) { console.error("usage: node bench/report.mjs --run <dir> [--against <dir>]"); process.exit(2) }
  console.log(report(measure(values.run), values.against ? measure(values.against) : null))
}
