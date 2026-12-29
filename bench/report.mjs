// The numbers of a run, in one table.  node bench/report.mjs --run <dir> [--against <dir>]
import { join, resolve } from "node:path"
import { args, gradeFile, isMain, loadLib, probeFile, readIf, readJson, ROOT, runDirs, turnFile } from "./common.mjs"
import { sneqEngine } from "./engine.mjs"
import { mean, percentile, repetition, silent, stock, waits, walls } from "./metrics.mjs"

/** The counts of one run number, over all campaigns. */
function measureRun(out, meta, k, engine) {
  const m = {
    walls: [], stocked: { recall: [], callback: [], witness: [] }, silence: [], repetition: [], turns: 0, calls: 0, tokensIn: 0, tokensOut: 0, usd: 0,
    shown: [], done: [], forced: 0, trouble: 0, failed: 0, grades: [], verdicts: [], probes: 0, missing: 0,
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
    const trunk = []
    const where = { campaign: id, run: k + 1 }
    const broke = (record, at, label, state) => {
      for (const w of walls({ plants: campaign.plants, record, at, exposed: (mind, token) => engine.exposed(state, mind, token) })) m.walls.push({ ...where, at: label, ...w })
    }
    for (const i of campaign.turns.keys()) {
      const record = readIf(turnFile(dir, i))
      trunk.push(record)
      // With --probes-only, the trunk was played by another run.
      if (meta.probesOnly) continue
      if (record === null) { m.missing++; continue }
      m.turns++
      m.calls += record.calls.length
      spend(record)
      if (record.forced) m.forced++
      for (const w of waits(record)) { m.shown.push(w.shown); m.done.push(w.done) }
      lines.push(...(record.shown?.lines ?? []))
      broke(record, i, `turn ${i}`, record.state)
    }
    const r = repetition(lines)
    if (r !== null) m.repetition.push(r)
    for (const probe of campaign.probes) {
      const record = readIf(probeFile(dir, probe.id))
      if (record === null) { m.missing++; continue }
      m.probes++
      spend(record)
      const state = record.state ?? trunk[probe.after]?.state
      broke(record, probe.after, `probe ${probe.id}`, state)
      const plant = campaign.plants.find(p => p.id === probe.plant)
      const traces = () => engine.traces(state, probe.who, trunk[plant.turn]?.turns ?? [])
      const stocked = stock({ probe, plant, record, traces })
      if (stocked !== null) m.stocked[probe.kind].push(stocked)
      if (probe.who !== null) m.silence.push(silent(probe, record))
      const grade = record.shown === null ? { verdict: "wrong", reason: `the turn failed: ${record.failed}`, leads: 0, respected: false } : readIf(gradeFile(dir, probe.id))
      if (grade !== null) m.grades.push({ ...where, probe: probe.id, kind: probe.kind, ...grade })
    }
  }
  return m
}

const count = (xs, test = x => x) => xs.filter(test).length
const share = (xs, test) => (xs.length === 0 ? null : count(xs, test) / xs.length)

/** Label, the number of one run, and how to write it. */
const ROWS = [
  ["walls broken", m => m.walls.length, 1],
  ...["recall", "callback", "witness"].map(k => [`${k}: asked with the stock`, m => share(m.stocked[k]), "%"]),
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

export async function measure(dir) {
  const out = resolve(dir)
  const meta = readJson(join(out, "meta.json"))
  // Reading a save back needs a library. This one reads the saves of every version of it.
  const engine = sneqEngine({ lib: await loadLib(meta.lib).catch(() => loadLib(ROOT)), provider: null })
  return { meta, runs: Array.from({ length: meta.runs }, (_, k) => measureRun(out, meta, k, engine)) }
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

  const broken = main.runs.flatMap(m => m.walls)
  out.push("", "## Walls broken", "", ...(broken.length === 0 ? ["None."] : broken.map(w => `- ${w.campaign} run ${w.run}, ${w.at}: ${w.mind} has "${w.token}" of ${w.plant} in a ${w.via}`)))
  const bad = main.runs.flatMap(m => m.grades).filter(g => g.verdict !== "right")
  out.push("", "## Probes not right", "", ...(bad.length === 0 ? ["None."] : bad.map(g => `- ${g.campaign} run ${g.run}, ${g.probe} (${g.kind}): ${g.verdict}. ${g.reason}`)))
  return out.join("\n")
}

if (isMain(import.meta)) {
  const { values } = args({ run: { type: "string" }, against: { type: "string" } })
  if (!values.run) { console.error("usage: node bench/report.mjs --run <dir> [--against <dir>]"); process.exit(2) }
  console.log(report(await measure(values.run), values.against ? await measure(values.against) : null))
}
