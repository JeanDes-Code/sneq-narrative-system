// Asks the chronicler about the written turns of a campaign, many at a time, and keeps what it answered. run.mjs then
// plays the trunk again with those answers in the chronicler's seat (--answers), at no cost.
//   node bench/memory.mjs --lib <dir> --campaign <file> --from <out of a --memory none run> --out <file.json>
//                         [--jobs 8] [--turns 3,8,21] [--provider claude|fake] [--api --max-usd N]
// Each turn is played on the saved state that the earlier run had before it. What is in --out is not asked again, so the
// same command goes on after a stop.
import { createHash } from "node:crypto"
import { join, resolve } from "node:path"
import { blank } from "./canned.mjs"
import { args, isMain, loadLib, readIf, readJson, runDirs, semaphore, turnFile, writeJson } from "./common.mjs"
import { sneqEngine } from "./engine.mjs"
import { seatsOf } from "./run.mjs"

/**
 * `seats`: who answers the chronicler. `from`: the run dir whose saves the turns are played on. `answers`: what is kept
 * already, by turn of the script. `save` is called after each new answer. Gives the turns that got no answer.
 */
export async function ask({ library, seats, campaign, from, answers, turns, jobs, save, halted = () => {} }) {
  const records = []
  for (let i = 0; i < campaign.turns.length; i++) {
    const record = readIf(turnFile(from, i))
    if (record === null) throw new Error(`${from} has no turn ${i}: the earlier run did not finish`)
    records.push(record)
  }
  // The first turn holds the whole save, the others what they added to it.
  const { seed, events } = records[0].added
  const all = [...events]
  const ends = [null]
  for (const record of records.slice(1)) {
    ends.push(all.length)
    all.push(...record.added.events)
  }

  const wanted = turns ?? campaign.turns.flatMap((t, i) => (t.canned ? [i] : []))
  const without = []
  const slot = semaphore(jobs)
  await Promise.all(wanted.filter(i => answers[i] === undefined).map(i => slot(async () => {
    halted()
    let got = null
    const spent = { calls: 0, inputTokens: 0, outputTokens: 0, usd: 0, apiMs: 0 }
    const provider = async call => {
      if (call.role !== "chronicler") return { value: blank(call.schema) }
      const answer = await seats(call)
      got = answer.value
      spent.calls++
      for (const key of ["inputTokens", "outputTokens", "usd", "apiMs"]) spent[key] += answer.usage?.[key] ?? 0
      return answer
    }
    const engine = sneqEngine({ lib: library, provider, memory: "real" })
    let state
    if (i === 0) {
      state = await engine.start(campaign)
      // The opening scene was read too: it is no turn of the script.
      got = null
      for (const key of Object.keys(spent)) spent[key] = 0
    } else state = { ...records[0].added, seed, events: all.slice(0, ends[i]) }
    const { trouble } = await engine.play(state, campaign.turns[i])
    if (got === null) { without.push({ turn: i, why: trouble.join("; ") || "no record was asked for" }); return }
    answers[i] = { value: got, ...spent }
    save()
  })))
  return without
}

async function main() {
  const { values } = args({
    lib: { type: "string" }, campaign: { type: "string" }, from: { type: "string" }, out: { type: "string" }, jobs: { type: "string", default: "8" },
    turns: { type: "string" }, provider: { type: "string", default: "claude" }, api: { type: "boolean", default: false }, "max-usd": { type: "string" },
  })
  if (!values.lib || !values.campaign || !values.from || !values.out) throw new Error("usage: node bench/memory.mjs --lib <dir> --campaign <file> --from <out> --out <file.json>")
  const provider = values.api ? "api" : values.provider
  if (!["claude", "fake", "api"].includes(provider)) throw new Error(`there is no provider called "${provider}"`)
  const maxUsd = Number(values["max-usd"])
  if (provider === "api" && !(values.api && maxUsd > 0)) throw new Error("the API costs money: give --api and --max-usd N")
  const out = resolve(values.out)
  const campaign = readJson(values.campaign)
  const library = await loadLib(values.lib)
  const { CHRONICLER_SYSTEM } = await import(join(resolve(values.lib), "dist", "agents", "chronicler.js"))
  const made = { campaign: campaign.id, provider, prompt: createHash("sha256").update(CHRONICLER_SYSTEM).digest("hex") }
  const kept = readIf(out) ?? { ...made, answers: {} }
  for (const [key, value] of Object.entries(made)) if (kept[key] !== value) throw new Error(`${out} holds answers of another ${key}: take a new --out`)
  const jobs = Number(values.jobs)
  const seats = await seatsOf({ lib: values.lib, provider, jobs, out: `${out}.d`, maxUsd })
  const halted = () => { if (seats.money?.stopped) throw new Error(`stopped at --max-usd ${maxUsd}: ${seats.money.spent.toFixed(4)} USD spent`) }
  const started = Date.now()
  const without = await ask({
    library, seats, campaign, from: runDirs(resolve(values.from), campaign.id, 1)[0], answers: kept.answers, jobs, halted,
    turns: values.turns?.split(",").map(Number), save: () => writeJson(out, kept),
  })
  const sum = key => Object.values(kept.answers).reduce((n, a) => n + a[key], 0)
  console.log(`${Object.keys(kept.answers).length} turns answered, ${sum("calls")} calls, ${sum("inputTokens")} tokens in, ${sum("outputTokens")} out, ${sum("usd").toFixed(4)} USD, ${Math.round((Date.now() - started) / 1000)} s`)
  if (seats.money) console.log(`this run spent ${seats.money.spent.toFixed(4)} USD`)
  for (const w of without.slice(0, 5)) console.error(`turn ${w.turn}: ${w.why}`)
  if (without.length > 0) { console.error(`${without.length} turns have no answer: run the same command again`); process.exitCode = 1 }
}

if (isMain(import.meta)) await main().catch(e => { console.error(e.message); process.exit(1) })
