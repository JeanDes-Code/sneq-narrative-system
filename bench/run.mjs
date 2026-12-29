// Plays campaigns on one version of the library.
//   node bench/run.mjs --lib <dir> --campaign <file>... --out <dir> [--runs 2] [--jobs 8] [--probes-only <earlier out>]
//                      [--provider claude|fake] [--api --max-usd N]
import { copyFileSync, mkdirSync } from "node:fs"
import { join, resolve } from "node:path"
import { campaignProblems } from "./check.mjs"
import { args, isMain, loadLib, probeFile, readIf, readJson, ROOT, runDirs, turnFile, writeJson } from "./common.mjs"
import { sneqEngine } from "./engine.mjs"
import { api, claude, fake } from "./providers.mjs"

/** What is kept of a turn that threw. */
const lost = e => ({ shown: null, calls: e.calls ?? [], beats: [], turns: [], trouble: e.trouble ?? [], failed: e.message })

/**
 * One run of one campaign. Every turn is written when it ends, and what is on disk is not played again. `from`: a run
 * whose saves the probes are played on, instead of a trunk. `halted`: throws when the whole run has to stop.
 */
export async function playRun({ engine, campaign, dir, from = null, halted = () => {} }) {
  mkdirSync(dir, { recursive: true })
  const probing = []
  const probe = (p, state) => {
    if (readIf(probeFile(dir, p.id)) !== null) return
    probing.push((async () => {
      let record
      try {
        const { state: after, ...played } = await engine.play(state, p.say)
        record = { ...played, state: after }
      } catch (e) { record = lost(e) }
      halted()
      writeJson(probeFile(dir, p.id), { id: p.id, after: p.after, say: p.say, ...record })
    })())
  }

  let state = null
  let playing = false
  for (const [i, turn] of campaign.turns.entries()) {
    let record = playing ? null : readIf(turnFile(from ?? dir, i))
    if (from !== null) {
      if (record === null) throw new Error(`${from} has no turn ${i}: the earlier run did not finish`)
      copyFileSync(turnFile(from, i), turnFile(dir, i))
    } else if (record === null) {
      playing = true
      if (state === null) state = await engine.start(campaign)
      try { record = await engine.play(state, turn) }
      catch (e) { record = { ...lost(e), state } }
      halted()
      record = { i, say: turn.say, go: turn.go ?? null, forced: false, ...record }
      if (turn.go !== undefined) {
        const moved = engine.move(record.state, turn.go)
        record.forced = moved !== record.state
        record.state = moved
      }
      writeJson(turnFile(dir, i), record)
    }
    state = record.state
    for (const p of campaign.probes) if (p.after === i) probe(p, state)
  }
  await Promise.all(probing)
}

export async function makeEngine({ lib, provider, jobs, out, maxUsd }) {
  const library = await loadLib(lib)
  const seats = provider === "fake" ? fake()
    : provider === "api" ? await api({ lib, maxUsd, jobs })
    : claude({ jobs, cwd: join(resolve(out), ".cwd") })
  const halted = () => { if (seats.money?.stopped) throw new Error(`stopped at --max-usd ${maxUsd}: ${seats.money.spent.toFixed(4)} USD spent`) }
  return { library, engine: sneqEngine({ lib: library, provider: seats }), halted }
}

async function main() {
  const { values } = args({
    lib: { type: "string", default: ROOT }, campaign: { type: "string", multiple: true }, out: { type: "string" },
    runs: { type: "string", default: "2" }, jobs: { type: "string", default: "8" }, "probes-only": { type: "string" },
    provider: { type: "string", default: "claude" }, api: { type: "boolean", default: false }, "max-usd": { type: "string" },
  })
  const provider = values.api ? "api" : values.provider
  if (!values.out || !values.campaign) throw new Error("usage: node bench/run.mjs --lib <dir> --campaign <file>... --out <dir>")
  if (!["claude", "fake", "api"].includes(provider)) throw new Error(`there is no provider called "${provider}"`)
  const maxUsd = Number(values["max-usd"])
  if (provider === "api" && !(values.api && maxUsd > 0)) throw new Error("the API costs money: give --api and --max-usd N")

  const from = values["probes-only"] ?? null
  const out = resolve(values.out)
  if (from !== null && resolve(from) === out) throw new Error("--out must be another folder than --probes-only")
  const runs = from === null ? Number(values.runs) : readJson(join(from, "meta.json")).runs
  const { library, engine, halted } = await makeEngine({ lib: values.lib, provider, jobs: Number(values.jobs), out, maxUsd })

  const campaigns = values.campaign.map(file => {
    const campaign = readJson(file)
    const { problems } = campaignProblems(campaign, library.seedProblems)
    if (problems.length > 0) throw new Error(`${file}:\n- ${problems.join("\n- ")}`)
    const kept = readIf(join(out, campaign.id, "campaign.json"))
    if (kept !== null && JSON.stringify(kept) !== JSON.stringify(campaign)) throw new Error(`${out} holds another version of ${campaign.id}: take a new --out`)
    if (from !== null) {
      const earlier = readIf(join(from, campaign.id, "campaign.json"))
      const trunk = c => JSON.stringify([c?.seed, c?.turns])
      if (trunk(earlier) !== trunk(campaign)) throw new Error(`${from} did not play this trunk of ${campaign.id}`)
    }
    writeJson(join(out, campaign.id, "campaign.json"), campaign)
    return campaign
  })
  const ids = [...new Set([...(readIf(join(out, "meta.json"))?.campaigns ?? []), ...campaigns.map(c => c.id)])]
  writeJson(join(out, "meta.json"), { lib: resolve(values.lib), provider, runs, campaigns: ids, probesOnly: from === null ? null : resolve(from) })

  const started = Date.now()
  const results = await Promise.allSettled(campaigns.flatMap(campaign => runDirs(out, campaign.id, runs).map(async (dir, k) => {
    await playRun({ engine, campaign, dir, halted, from: from === null ? null : runDirs(from, campaign.id, runs)[k] })
    console.log(`${campaign.id} run ${k + 1}: done after ${Math.round((Date.now() - started) / 1000)} s`)
  })))
  const failed = results.filter(r => r.status === "rejected")
  for (const f of failed) console.error(f.reason.message)
  process.exit(failed.length > 0 ? 1 : 0)
}

if (isMain(import.meta)) await main().catch(e => { console.error(e.message); process.exit(1) })
