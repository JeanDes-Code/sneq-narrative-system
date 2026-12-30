// The numbers of a run, in one table.  node bench/report.mjs --run <dir> [--against <dir>]
import { join, resolve } from "node:path"
import { args, gradeFile, isMain, newest, probeFile, readIf, readJson, runDirs, turnFile } from "./common.mjs"
import { question } from "./grade.mjs"
import { lowerBound, mean, percentile, repetition, silent, waits } from "./metrics.mjs"

const ASKS_MEMORY = ["recall", "contradiction"]

/** The counts of one run number, over all campaigns. */
function measureRun(out, meta, k) {
  const m = {
    walls: [], stocked: { recall: [], contradiction: [], callback: [], witness: [] }, silence: [], repetition: [], turns: 0, calls: 0, tokensIn: 0, tokensOut: 0, usd: 0,
    trunk: { first: [], shown: [], done: [] }, branch: { first: [], shown: [], done: [] }, forced: 0, trouble: 0, dropped: 0, failed: 0, failedMs: 0, noApiMs: 0,
    grades: [], planned: 0, probes: 0, voided: [], missing: 0, lost: [], code: [],
  }
  const spend = record => {
    for (const c of record.calls) {
      m.tokensIn += c.inputTokens; m.tokensOut += c.outputTokens; m.usd += c.usd ?? 0
      if (c.dropped) m.dropped++
      else if (c.apiMs == null) m.noApiMs++
    }
    m.trouble += record.trouble.length
    if (!record.failed) return
    m.failed++
    // A record of an older bench has no `ms`: the time its calls cover.
    m.failedMs += record.ms ?? (record.calls.length === 0 ? 0 : Math.max(...record.calls.map(c => c.endedAt)) - Math.min(...record.calls.map(c => c.startedAt)))
  }
  const wait = (into, record) => {
    if (record.calls.some(c => c.streamed)) m.streamed = true
    for (const w of waits(record)) { into.first.push(w.first); into.shown.push(w.shown); into.done.push(w.done) }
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
      // A written turn answers at once: it says nothing of a wait.
      if (!campaign.turns[i].canned) wait(m.trunk, record)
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
        m.planned++
        const record = readIf(probeFile(dir, probe.id, n))
        if (record === null) { m.missing++; continue }
        m.probes++
        spend(record)
        wait(m.branch, record)
        broke(record, `probe ${probe.id}`, hidden)
        const name = n > 0 ? `${probe.id} (time ${n + 1})` : probe.id
        if (record.voided) { m.voided.push({ ...where, probe: name, who: probe.who, why: record.away ? "was not there" : "was told" }); continue }
        if (record.stocked !== null) m.stocked[probe.kind]?.push(record.stocked)
        if (probe.who !== null) m.silence.push(silent(probe, record))
        const grade = verdict(campaign, probe, dir, n, record)
        if (grade === null) continue
        m.grades.push({ ...where, id: probe.id, probe: name, kind: probe.kind, delay, stocked: record.stocked, never: record.never === true, ...grade, ...(hidden ? { reason: null } : {}) })
      }
    }
  }
  return m
}

/** What counts for one play of a probe, or null while it is not graded. */
function verdict(campaign, probe, dir, n, record) {
  // No model is asked about these: nothing was shown, or nothing was said.
  if (record.shown === null) return { verdict: "wrong", reason: `the turn failed: ${record.failed}`, leads: null, respected: null }
  const kept = readIf(gradeFile(dir, probe.id, n))
  const graded = kept !== null && kept.of === question(campaign, probe, dir, record).of ? kept : null
  if (ASKS_MEMORY.includes(probe.kind) && silent(probe, record)) return { verdict: "silent", reason: "the person asked said nothing", leads: graded?.leads ?? null, respected: graded?.respected ?? null }
  if (graded === null) return null
  return record.never && graded.verdict === "right" ? { ...graded, verdict: "wrong", reason: `not counted as right, the person never got the plant. The grader: ${graded.reason}` } : graded
}

/** Delays in turns: from, and up to but not. */
const DELAYS = [["25 and more", 25, Infinity], ["under 25", 0, 25], ["25-99", 25, 100], ["100-299", 100, 300], ["300-599", 300, 600], ["600 and more", 600, Infinity]]

/** One entry for each question: right only when every play of it, over all repeats and runs, is. */
export function questions(grades) {
  const by = new Map()
  for (const g of grades) by.set(`${g.campaign} ${g.id}`, [...(by.get(`${g.campaign} ${g.id}`) ?? []), g])
  const all = [...by.values()]
  return all.map(plays => ({ ...plays[0], verdict: plays.every(g => g.verdict === "right") ? "right" : "wrong", stocked: plays.every(g => g.stocked === true) }))
}

/** Right answers about something planted, by delay, over every run and repeat. */
export function memory(grades) {
  return DELAYS.map(([label, from, to]) => {
    const asked = grades.filter(g => ASKS_MEMORY.includes(g.kind) && g.delay !== null && g.delay >= from && g.delay < to)
    const right = count(asked, g => g.verdict === "right")
    return { label, asked: asked.length, right, low: lowerBound(right, asked.length), stocked: share(asked, g => g.stocked === true) }
  })
}

const percent = x => (x === null ? "– (none asked)" : `${(100 * x).toFixed(1)}%`)

/** The engine's own time per turn over the first or the last turns of a trunk, 50 at most. */
const codeTime = (m, last) => mean(m.code.map(c => mean(last ? c.slice(-50) : c.slice(0, 50))))

const count = (xs, test = x => x) => xs.filter(test).length
const share = (xs, test) => (xs.length === 0 ? null : count(xs, test) / xs.length)

const known = (m, key) => m.grades.map(g => g[key]).filter(x => x !== null)
const NO_LIVE = "no live turn in a trunk of this run: written, or played by another run"

/** Label, the number of one run, how to write it, and why there can be none. */
const ROWS = [
  ["walls broken", m => m.walls.length, 1],
  ...["recall", "contradiction", "callback", "witness"].map(k => [`${k}: asked with the stock`, m => share(m.stocked[k]), "%", `no ${k} probe of somebody was played`]),
  ["probes planned", m => m.planned, 1],
  ["probes played", m => m.probes, 1],
  ["probes void (told, or not there)", m => m.voided.length, 1],
  ["probes graded", m => m.grades.length, 1],
  ["probes where the asked person is silent", m => count(m.silence), 1],
  ["repetition (shared trigrams)", m => mean(m.repetition), "%", "no person has two lines of the trunk to compare"],
  ["calls per turn", m => (m.turns ? m.calls / m.turns : null), 2, "no trunk turn was played by this run"],
  ["input tokens", m => m.tokensIn, 0],
  ["output tokens", m => m.tokensOut, 0],
  ["USD as reported", m => m.usd, 4],
  ...[["trunk", "trunk", NO_LIVE], ["probes", "branch", "no probe was played"]].flatMap(([label, key, why]) =>
    ["first", "shown", "done"].flatMap(until => [50, 90].map(p => [`wait until ${until === "first" ? "the first words" : until} per request, ${label}, p${p} (s, estimate)`,
      m => (until === "first" && !m.streamed ? null : seconds(percentile(m[key][until], p))), 1, until === "first" ? `${why}, or no seat streamed` : why]))),
  ["calls with no apiMs", m => m.noApiMs, 1],
  ["early calls given up (their cost is not known)", m => m.dropped, 1],
  ["forced moves", m => m.forced, 1],
  ["trouble", m => m.trouble, 1],
  ["failed turns and probes", m => m.failed, 1],
  ["time of failed turns and probes (s)", m => m.failedMs / 1000, 1],
  ["history lost", m => m.lost.length, 1],
  ["engine code per turn, first 50 turns (ms)", m => codeTime(m, false), 1, "no trunk turn was played by this run"],
  ["engine code per turn, last 50 turns (ms)", m => codeTime(m, true), 1, "no trunk turn was played by this run"],
  ...["right", "partly", "wrong", "leak", "dodge", "silent"].map(v => [v === "silent" ? "recall or contradiction: silent (not right)" : `probes graded ${v}`, m => (m.grades.length ? count(m.grades, g => g.verdict === v) : null), 1, "no probe is graded"]),
  ["leads per probe", m => mean(known(m, "leads")), 2, "no probe was graded by the model"],
  ["player's try respected", m => share(known(m, "respected"), x => x), "%", "no probe was graded by the model"],
]
const seconds = ms => (ms === null ? null : ms / 1000)

const write = (x, how) => (how === "%" ? `${(100 * x).toFixed(1)}%` : x.toFixed(Number.isInteger(x) && how === 1 ? 0 : how))

/** The mean over the runs, and the gap between them: the noise of one version. */
export function cell(values, how, why) {
  const known = values.filter(v => v !== null)
  if (known.length === 0) return `– (${why})`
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
    ...ROWS.map(([label, of, how, why]) => `| ${label} | ${sides.map(s => cell(s.runs.map(of), how, why)).join(" | ")} |`),
    "",
    `Each number is the mean over ${main.meta.runs} run(s); ± is the gap between runs of the same version (the noise). Token and USD totals are per run.`,
    "Waits are estimates of the API's times: the longest chain of calls of each request, without the start of the `claude` command. A call with no apiMs counts the time it took here. A call started while the one call of a turn was still written starts as far into it as it was seen to.",
    "Walls and \"asked with the stock\" are a check by words (case and accents aside, whole words): a paraphrase passes it unseen.",
  ]
  const many = sides.length > 1
  const ungraded = []
  for (const [n, side] of sides.entries()) {
    const sum = of => side.runs.reduce((total, m) => total + of(m), 0)
    const name = many ? (n === 0 ? "This run. " : "Against. ") : ""
    const { meta } = side
    out.push(`${name}Trunk memory mode: ${meta.trunkMemory ?? meta.memory ?? "not recorded"}.`)
    if (meta.probesOnly) out.push(`${name}The probes only: the trunk was not played again, so the numbers of the trunk are zero or a dash.`)
    if (meta.sourceHashFromFolder) out.push(`${name}The source of the trunk recorded no build hash: it was taken from ${meta.sourceHashFromFolder} when the probes were played.`)
    if (sum(m => m.noApiMs) > 0) out.push(`${name}${sum(m => m.noApiMs)} calls had no apiMs.`)
    if (sum(m => m.missing) > 0) out.push(`${name}INCOMPLETE: ${sum(m => m.missing)} turns or probes are missing. Run run.mjs again.`)
    ungraded[n] = sum(m => m.planned - m.voided.length - m.grades.length)
    if (ungraded[n] > 0) out.push(`${name}WARNING: ${ungraded[n]} probes are not graded. Run grade.mjs (and run.mjs if some are missing).`)
  }

  out.push("", "## Memory", "", "Recall and contradiction probes, all runs and repeats, void ones left out. The lower bound is that of the exact two-sided 95 % interval. \"In the prompt\": the prompt of the person asked held the plant.")
  for (const [n, side] of sides.entries()) {
    if (many) out.push("", n === 0 ? "This run:" : "Against:")
    if (ungraded[n] > 0) {
      out.push("", "No memory verdict: not every probe is graded.")
      continue
    }
    const grades = side.runs.flatMap(m => m.grades)
    const rows = memory(grades)
    const [all] = rows
    out.push("", `**memory at 25+ turns of the script: ${all.right} / ${all.asked} right, lower bound ${percent(all.low)}, in the prompt ${percent(all.stocked)}**`, "",
      "| delay in turns of the script | right / asked | lower bound | in the prompt |", "| --- | --- | --- | --- |",
      ...rows.map(r => `| ${r.label} | ${r.right} / ${r.asked} | ${percent(r.low)} | ${percent(r.stocked)} |`))
    if ((side.meta.repeat ?? 1) > 1) {
      const [long, short] = memory(questions(grades))
      out.push("", "Repeats of one question are not independent, so the bounds above are tighter than they should be. A question is right here only when all its plays are.",
        `25 and more, over distinct questions: ${long.right} / ${long.asked} right, lower bound ${percent(long.low)}.`,
        `Under 25, over distinct questions: ${short.right} / ${short.asked} right, lower bound ${percent(short.low)}.`)
    }
  }

  const lost = main.runs.flatMap(m => m.lost)
  if (lost.length > 0) out.push("", "## History lost", "", ...lost.map(l => `- ${l.campaign} run ${l.run}, ${l.at}: ${l.what}`))
  const broken = main.runs.flatMap(m => m.walls)
  out.push("", "## Walls broken", "", ...(broken.length === 0 ? ["None."] : broken.map(w => `- ${w.campaign} run ${w.run}, ${w.at}: ${w.mind} has ${w.token === null ? "a token" : `"${w.token}"`} of ${w.plant} in ${w.via === "both" ? "a prompt and a line" : `a ${w.via}`}`)))
  const voided = main.runs.flatMap(m => m.voided)
  if (voided.length > 0) out.push("", "## Void probes", "", "Not graded: an ignorance probe on somebody who was told in this run (no leak), or a recall, contradiction or callback probe on somebody who was not where it was planted.", "", ...voided.map(v => `- ${v.campaign} run ${v.run}, ${v.probe} (${v.who} ${v.why})`))
  const bad = main.runs.flatMap(m => m.grades).filter(g => g.verdict !== "right")
  out.push("", "## Probes not right", "", ...(bad.length === 0 ? ["None."] : bad.map(g => `- ${g.campaign} run ${g.run}, ${g.probe} (${g.kind}${g.delay === null ? "" : `, delay ${g.delay} turns of the script`}${g.stocked === null ? "" : g.stocked ? ", was in the prompt" : ", was not in the prompt"}${g.never ? ", never got it" : ""}): ${g.verdict}.${g.reason === null ? "" : ` ${g.reason}`}`)))
  return out.join("\n")
}

if (isMain(import.meta)) {
  const { values } = args({ run: { type: "string" }, against: { type: "string" } })
  if (!values.run) { console.error("usage: node bench/report.mjs --run <dir> [--against <dir>]"); process.exit(2) }
  console.log(report(measure(values.run), values.against ? measure(values.against) : null))
}
