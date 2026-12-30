// Plays campaigns on one version of the library.
//   node bench/run.mjs --lib <dir> --campaign <file>... --out <dir> [--runs 2] [--jobs 8] [--probes-only <earlier out>]
//                      [--provider claude|fake] [--api --max-usd N] [--memory none|real] [--answers <file>] [--aparts <file>]
//                      [--probes <file>]
//                      [--hide-probes] [--repeat N] [--lines-last] [--cast] [--solo [--solo-model <id>] [--solo-at-once]]
import { createHash } from "node:crypto"
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs"
import { join, resolve } from "node:path"
import { campaignProblems } from "./check.mjs"
import { args, isMain, loadLib, newest, probeFile, readIf, readJson, ROOT, runDirs, turnFile, writeJson } from "./common.mjs"
import { sneqEngine } from "./engine.mjs"
import { stock, walls } from "./metrics.mjs"
import { api, claude, fake } from "./providers.mjs"

/** What is kept of a turn that threw. */
const lost = (e, turn) => ({
  shown: null, calls: e.calls ?? [], beats: [], turns: [], trouble: e.trouble ?? [], failed: e.message,
  ...(turn?.canned ? { lost: ["the whole turn"] } : {}),
})

/** The build of a library: a hash of every file of its `dist/`. */
export function libHash(dir) {
  const dist = join(resolve(dir), "dist")
  const hash = createHash("sha256")
  for (const name of readdirSync(dist, { recursive: true }).sort()) {
    if (statSync(join(dist, name)).isFile()) hash.update(`${name}\0`).update(readFileSync(join(dist, name))).update("\0")
  }
  return hash.digest("hex")
}

/** The build a meta.json was played with. An older bench did not write it: then it is that of its lib folder now. */
export function buildOf(meta, say = console.log) {
  if (meta.libHash) return meta.libHash
  if (!existsSync(join(meta.lib, "dist"))) return null
  say(`meta.json has no build hash: taken from ${meta.lib} as that folder is now`)
  return libHash(meta.lib)
}

const holdsTurns = out => existsSync(out) && readdirSync(out, { recursive: true }).some(f => /(^|\/)(turn-\d+|probe-[^/]+)\.json$/.test(f))

/** Why `next` can not go on in this --out. */
export function otherRun(out, next) {
  const earlier = readIf(join(out, "meta.json"))
  if (earlier === null || !holdsTurns(out)) return []
  return [
    ...(buildOf(earlier) !== next.libHash ? ["another build of the library"] : []),
    ...(earlier.provider !== next.provider ? [`--provider ${earlier.provider}`] : []),
    ...(earlier.memory !== next.memory ? [`--memory ${earlier.memory}`] : []),
    ...((earlier.linesLast ?? false) !== (next.linesLast ?? false) ? ["--lines-last being given or not"] : []),
    ...((earlier.cast ?? false) !== (next.cast ?? false) ? ["--cast being given or not"] : []),
    ...((earlier.solo ?? false) !== (next.solo ?? false) ? ["--solo being given or not"] : []),
    ...((earlier.soloModel ?? null) !== (next.soloModel ?? null) ? ["another --solo-model"] : []),
    ...((earlier.soloAtOnce ?? false) !== (next.soloAtOnce ?? false) ? ["--solo-at-once being given or not"] : []),
    ...((earlier.answers?.hash ?? null) !== (next.answers?.hash ?? null) ? ["other --answers"] : []),
    ...((earlier.aparts?.hash ?? null) !== (next.aparts?.hash ?? null) ? ["other --aparts"] : []),
    ...(earlier.probesOnly !== next.probesOnly || (earlier.sourceHash ?? null) !== (next.sourceHash ?? null) ? ["another --probes-only source"] : []),
  ]
}

/** What hangs on turn `i` or a later one is of a story that is gone. */
function dropFrom(dir, i) {
  for (const name of readdirSync(dir)) {
    const turn = /^turn-(\d+)\.json$/.exec(name)
    if (turn && Number(turn[1]) >= i) rmSync(join(dir, name))
    if (!/^probe-.*\.json$/.test(name) || readJson(join(dir, name)).after < i) continue
    rmSync(join(dir, name))
    rmSync(join(dir, name.replace(/^probe-/, "grade-")), { force: true })
  }
}

/**
 * One run of one campaign. Every turn is written when it ends, and what is on disk is not played again. A turn is written
 * with what it added to the save, not the whole save. `from`: a run whose saves the probes are played on, instead of a
 * trunk. `repeat`: how often each probe is played. `halted`: throws when the whole run has to stop.
 */
export async function playRun({ engine, campaign, dir, from = null, repeat = 1, halted = () => {} }) {
  mkdirSync(dir, { recursive: true })
  const diff = (before, after) => (engine.diff ? engine.diff(before, after) : after)
  const apply = (before, added) => (engine.apply ? engine.apply(before, added) : added)
  const { plants } = campaign
  const broke = (record, at, state) => walls({ plants, record, at, exposed: (mind, token) => engine.exposed(state, mind, token, record.turns) })
  /** Whether each written turn of the script was kept. */
  const dropped = []
  /** The engine's turn numbers of each turn of the script. */
  const made = []
  const probing = []
  /** Who was in the hero's place on each turn of the script, at its start or at its end. */
  const around = []
  /** A question to somebody about what was planted where they were not. Being there and left out stays a failure. */
  const away = (p, asked) => ["recall", "contradiction", "callback"].includes(p.kind) && p.who !== null && asked
    && around[asked.turn] !== undefined && !around[asked.turn].includes(p.who)
  const probe = (p, state) => {
    for (let n = 0; n < repeat; n++) {
      if (readIf(probeFile(dir, p.id, n)) !== null) continue
      probing.push((async () => {
        let record
        let after = state
        const began = Date.now()
        try {
          const { state: s, ...played } = await engine.play(state, p.say)
          after = s
          record = { ...played, added: diff(state, s) }
        } catch (e) { record = lost(e) }
        record.ms = Date.now() - began
        halted()
        const plant = plants.find(x => x.id === p.plant)
        // A witness saw one state pass. Everybody else is asked for the newest one.
        const asked = plant && (p.kind === "witness" ? plant : newest(plants, plant, p.after).now)
        const traces = () => engine.traces(after, p.who, made[plant.turn] ?? [])
        const told = (of, own) => p.who !== null && of.tokens.some(t => engine.exposed(after, p.who, t, record.turns, own))
        writeJson(probeFile(dir, p.id, n), {
          id: p.id, after: p.after, say: p.say, ...record,
          // What the run itself did to the question: the person was told what they should not know, or never got it.
          ...(p.kind === "ignorance" && plant && told(plant) ? { voided: true } : {}),
          ...(away(p, asked) ? { voided: true, away: true } : {}),
          ...(p.kind === "recall" && p.who !== null && asked && (dropped[asked.turn] || !told(asked, true)) ? { never: true } : {}),
          walls: broke(record, p.after, after), stocked: stock({ probe: p, plant: asked, record, traces }),
        })
      })())
    }
  }

  let state = null
  let playing = false
  for (const [i, turn] of campaign.turns.entries()) {
    const earlier = !engine.around ? [] : state !== null ? engine.around(state)
      : campaign.seed.places.find(p => p.place.id === campaign.seed.start).people.filter(p => !p.absent).map(p => p.id)
    let record = playing ? null : readIf(turnFile(from ?? dir, i))
    if (from !== null) {
      if (record === null) throw new Error(`${from} has no turn ${i}: the earlier run did not finish`)
      // The source was played again since the last go.
      if (existsSync(turnFile(dir, i)) && readFileSync(turnFile(dir, i), "utf8") !== readFileSync(turnFile(from, i), "utf8")) dropFrom(dir, i)
      copyFileSync(turnFile(from, i), turnFile(dir, i))
      state = apply(state, record.added)
    } else if (record !== null) {
      state = apply(state, record.added)
    } else {
      if (!playing) dropFrom(dir, i)
      playing = true
      const before = state
      state ??= await engine.start(campaign)
      let played
      const began = Date.now()
      try { played = await engine.play(state, turn) }
      catch (e) { played = { ...lost(e, turn), state } }
      halted()
      let { state: after, ...rest } = played
      let forced = false
      if (turn.go !== undefined) {
        const moved = engine.move(after, turn.go)
        forced = moved !== after
        after = moved
      }
      record = { i, say: turn.say, go: turn.go ?? null, forced, ms: Date.now() - began, ...rest, walls: broke(rest, i, after), added: diff(before, after) }
      writeJson(turnFile(dir, i), record)
      state = after
      // Written turns answer at once: let the probes that run beside them be heard.
      await new Promise(setImmediate)
    }
    made[i] = record.turns
    if (engine.around) around[i] = [...earlier, ...engine.around(state)]
    dropped[i] = record.lost?.length > 0
    for (const p of campaign.probes) if (p.after === i) probe(p, state)
  }
  await Promise.all(probing)
}

export async function seatsOf({ lib, provider, jobs, out, maxUsd, soloModel }) {
  return provider === "fake" ? fake()
    : provider === "api" ? await api({ lib, maxUsd, jobs, soloModel })
    : claude({ jobs, soloModel, cwd: join(resolve(out), ".cwd") })
}

export async function makeEngine({ lib, provider, jobs, out, maxUsd, memory, kept, aparts, linesLast, cast, solo, soloModel, soloAtOnce }) {
  const library = await loadLib(lib)
  const seats = await seatsOf({ lib, provider, jobs, out, maxUsd, soloModel })
  const halted = () => { if (seats.money?.stopped) throw new Error(`stopped at --max-usd ${maxUsd}: ${seats.money.spent.toFixed(4)} USD spent`) }
  return { library, engine: sneqEngine({ lib: library, provider: seats, memory, kept, aparts, linesLast, cast, solo, soloAtOnce }), halted }
}

async function main() {
  const { values } = args({
    lib: { type: "string", default: ROOT }, campaign: { type: "string", multiple: true }, out: { type: "string" },
    runs: { type: "string", default: "2" }, jobs: { type: "string", default: "8" }, "probes-only": { type: "string" },
    provider: { type: "string", default: "claude" }, api: { type: "boolean", default: false }, "max-usd": { type: "string" },
    memory: { type: "string", default: "none" }, probes: { type: "string" }, "hide-probes": { type: "boolean", default: false },
    repeat: { type: "string", default: "1" }, "lines-last": { type: "boolean", default: false }, cast: { type: "boolean", default: false }, solo: { type: "boolean", default: false }, "solo-model": { type: "string" }, "solo-at-once": { type: "boolean", default: false }, answers: { type: "string" }, aparts: { type: "string" },
  })
  const provider = values.api ? "api" : values.provider
  if (!values.out || !values.campaign) throw new Error("usage: node bench/run.mjs --lib <dir> --campaign <file>... --out <dir>")
  if (!["claude", "fake", "api"].includes(provider)) throw new Error(`there is no provider called "${provider}"`)
  const maxUsd = Number(values["max-usd"])
  if (provider === "api" && !(values.api && maxUsd > 0)) throw new Error("the API costs money: give --api and --max-usd N")

  if (!["none", "real"].includes(values.memory)) throw new Error(`--memory is none or real, not "${values.memory}"`)
  const repeat = Number(values.repeat)
  if (!Number.isInteger(repeat) || repeat < 1) throw new Error("--repeat takes a whole number, 1 or more")
  if (values.probes && values.campaign.length !== 1) throw new Error("--probes goes with one --campaign")
  if (values["hide-probes"] && !values.probes) throw new Error("--hide-probes hides the probes of --probes: give it")
  const extra = values.probes ? readJson(values.probes) : []
  if (!Array.isArray(extra)) throw new Error("--probes takes a file that holds an array of probes")
  const hidden = values["hide-probes"] ? extra.map(p => p.id) : []
  const linesLast = values["lines-last"]
  const { cast, solo } = values
  const soloModel = values["solo-model"]
  if (soloModel !== undefined && (!solo || !soloModel.startsWith("claude-"))) throw new Error("--solo-model takes the whole id of a Claude model, and goes with --solo")
  const soloAtOnce = values["solo-at-once"]
  if (soloAtOnce && !solo) throw new Error("--solo-at-once goes with --solo")
  // An older library would take the option in silence, and meta.json would say what was not played.
  if (soloAtOnce && !readFileSync(join(resolve(values.lib), "dist", "table.js"), "utf8").includes("soloAtOnce")) throw new Error(`${values.lib} does not have soloAtOnce`)
  const from = values["probes-only"] === undefined ? null : resolve(values["probes-only"])
  const out = resolve(values.out)
  if (from === out) throw new Error("--out must be another folder than --probes-only")
  const runs = from === null ? Number(values.runs) : readJson(join(from, "meta.json")).runs
  // What the chronicler answered before (memory.mjs), for the written turns of one campaign.
  if (values.answers && (values.campaign.length !== 1 || values.memory !== "none" || from !== null)) throw new Error("--answers goes with one --campaign, and without --memory and --probes-only")
  // What the director would have said of the written private turns (apart.mjs).
  if (values.aparts && (values.campaign.length !== 1 || from !== null)) throw new Error("--aparts goes with one --campaign, and without --probes-only")
  const asked = values.aparts ? readJson(values.aparts) : null
  const apartsOf = new Map()
  const aparts = asked === null ? null : { file: resolve(values.aparts), hash: createHash("sha256").update(readFileSync(values.aparts)).digest("hex") }
  const answered = values.answers ? readJson(values.answers) : null
  const answersOf = new Map()
  const memory = answered === null ? values.memory : "kept"
  const answers = answered === null ? null : {
    file: resolve(values.answers), provider: answered.provider, turns: Object.keys(answered.answers).length,
    hash: createHash("sha256").update(readFileSync(values.answers)).digest("hex"),
  }
  const { library, engine, halted } = await makeEngine({ lib: values.lib, provider, jobs: Number(values.jobs), out, maxUsd, memory, kept: answersOf, aparts: apartsOf, linesLast, cast, solo, soloModel, soloAtOnce })

  const source = from === null ? null : readJson(join(from, "meta.json"))
  const meta = {
    lib: resolve(values.lib), libHash: libHash(values.lib), provider, runs, memory, ...(linesLast ? { linesLast } : {}), ...(cast ? { cast } : {}), ...(solo ? { solo } : {}), ...(soloModel === undefined ? {} : { soloModel }), ...(soloAtOnce ? { soloAtOnce } : {}), ...(answers === null ? {} : { answers }), ...(aparts === null ? {} : { aparts }), repeat, hidden, probesOnly: from,
    // The memory mode and the build the trunk was played with.
    trunkMemory: source === null ? memory : source.trunkMemory ?? source.memory,
    ...(source === null ? {} : { sourceHash: buildOf(source), ...(source.libHash ? {} : { sourceHashFromFolder: source.lib }) }),
  }
  const other = otherRun(out, meta)
  if (other.length > 0) throw new Error(`${out} holds turns of ${other.join(", ")}: take a new --out`)
  const campaigns = values.campaign.map(file => {
    const campaign = readJson(file)
    if (extra.length > 0) campaign.probes = [...campaign.probes, ...extra]
    let { problems } = campaignProblems(campaign, library.seedProblems)
    // A problem of a hidden probe can quote it: say which one, and no more.
    if (hidden.length > 0) problems = [...new Set(problems.map(p => {
      const id = hidden.find(id => p.startsWith(`probe ${id}:`))
      return id !== undefined ? `probe ${id}: it is hidden, and it has a problem` : p.startsWith("probes.") ? "a probe has a shape problem (hidden)" : p
    }))]
    if (problems.length > 0) throw new Error(`${file}:\n- ${problems.join("\n- ")}`)
    const kept = readIf(join(out, campaign.id, "campaign.json"))
    if (kept !== null && JSON.stringify(kept) !== JSON.stringify(campaign)) throw new Error(`${out} holds another version of ${campaign.id}: take a new --out`)
    if (from !== null) {
      const earlier = readIf(join(from, campaign.id, "campaign.json"))
      const trunk = c => JSON.stringify([c?.seed, c?.turns])
      if (trunk(earlier) !== trunk(campaign)) throw new Error(`${from} did not play this trunk of ${campaign.id}`)
    }
    writeJson(join(out, campaign.id, "campaign.json"), campaign)
    if (asked !== null) {
      if (asked.campaign !== campaign.id) throw new Error(`${values.aparts} holds the lines of ${asked.campaign}`)
      campaign.turns.forEach((t, i) => apartsOf.set(t, asked.answers[i]?.value))
    }
    if (answered !== null) {
      if (answered.campaign !== campaign.id) throw new Error(`${values.answers} holds the answers of ${answered.campaign}`)
      const without = campaign.turns.flatMap((t, i) => (t.canned && answered.answers[i] === undefined ? [i] : []))
      if (without.length > 0) throw new Error(`${values.answers} has no answer for ${without.length} turns, such as ${without.slice(0, 5).join(", ")}`)
      campaign.turns.forEach((t, i) => answersOf.set(t, answered.answers[i]?.value))
    }
    return campaign
  })
  const ids = [...new Set([...(readIf(join(out, "meta.json"))?.campaigns ?? []), ...campaigns.map(c => c.id)])]
  writeJson(join(out, "meta.json"), { ...meta, campaigns: ids })

  const started = Date.now()
  const results = await Promise.allSettled(campaigns.flatMap(campaign => runDirs(out, campaign.id, runs).map(async (dir, k) => {
    await playRun({ engine, campaign, dir, halted, repeat, from: from === null ? null : runDirs(from, campaign.id, runs)[k] })
    console.log(`${campaign.id} run ${k + 1}: done after ${Math.round((Date.now() - started) / 1000)} s`)
  })))
  if (answers !== null) {
    // Turns whose kept answer was refused and given again without what failed.
    const cut = campaigns.flatMap(c => runDirs(out, c.id, runs).flatMap(dir => c.turns.map((_, i) => readIf(turnFile(dir, i)))))
      .filter(record => record?.calls.some(call => call.role === "chronicler" && call.user.includes("\n\n<check>\n"))).length
    writeJson(join(out, "meta.json"), { ...meta, answers: { ...answers, cut }, campaigns: ids })
    console.log(`${cut} kept answers were given again without what failed their check`)
  }
  const failed = results.filter(r => r.status === "rejected")
  for (const f of failed) console.error(f.reason.message)
  process.exit(failed.length > 0 ? 1 : 0)
}

if (isMain(import.meta)) await main().catch(e => { console.error(e.message); process.exit(1) })
