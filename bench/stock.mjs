// What the prompts of a saved run hold of what a probe asks for. No model call.
//   node bench/stock.mjs --lib <dir> --run <out>/<campaign>/run1 --campaign <file> [--probes <file>] [--quiet] [--no-keys] [--no-facts]
// For each recall, contradiction and callback probe: the world at turn `after`, the prompt of who is asked (an
// "answers" cue, the player's words as the moment) and of the director, and whether a token of the plant's newest
// state is in them. `--quiet`: counts only. `--no-keys`: the same save with the search words of its turns left out.
// `--no-facts`: with the facts of the chronicler left out, which shows what the search alone brings back.
import { join, resolve } from "node:path"
import { pathToFileURL } from "node:url"
import { args, holds, isMain, loadLib, newest, readIf, readJson, turnFile } from "./common.mjs"

const BUCKETS = [["<25", 0, 24], ["25-100", 25, 100], ["101-300", 101, 300], ["301-600", 301, 600], [">600", 601, Infinity]]
const bucket = delay => BUCKETS.find(([, from, to]) => delay >= from && delay <= to)[0]

export async function measure({ lib, run, campaign, extra = [], noKeys = false, noFacts = false }) {
  const { replay, applyTo, present } = await loadLib(lib)
  const agent = async name => import(pathToFileURL(join(resolve(lib), "dist", "agents", `${name}.js`)).href)
  const [{ actorPrompt }, { directorPrompt }] = await Promise.all([agent("actor"), agent("director")])
  const probes = [...campaign.probes, ...extra].filter(p => ["recall", "contradiction", "callback"].includes(p.kind)).sort((a, b) => a.after - b.after)

  let w = null
  let at = -1
  const rows = []
  const unplayed = []
  for (const p of probes) {
    for (; at < p.after; at++) {
      const record = readIf(turnFile(run, at + 1))
      if (record === null) break
      // The first turn holds the whole save, the others what they added to it.
      w ??= replay(record.added.seed, [])
      for (const e of record.added.events) {
        // The chronicler names its facts after their turn. They are in every prompt, whatever a search would find.
        if ((noKeys && e.k === "keys") || (noFacts && e.k === "fact" && /^turn\d+\./.test(e.fact.id))) continue
        applyTo(w, e)
      }
    }
    if (at < p.after) { unplayed.push(p.id); continue }
    const plant = campaign.plants.find(x => x.id === p.plant)
    if (!plant) continue
    const { now } = newest(campaign.plants, plant, p.after)
    // The turn the engine is in when it asks.
    const world = structuredClone(w)
    applyTo(world, { k: "turn", request: null })
    const director = directorPrompt(world, p.say)
    let actor = null
    if (p.who !== null) {
      const heard = ["hero", ...present(world).map(x => x.id)]
      applyTo(world, { k: "entry", entry: { turn: world.turn, time: world.time, place: world.here, kind: "did", by: "hero", text: p.say, heard } })
      actor = actorPrompt(world, { who: p.who, does: "answers", gives: [] }, [p.say])
    }
    const has = prompt => prompt !== null && now.tokens.some(t => holds(prompt, t))
    rows.push({
      id: p.id, kind: p.kind, who: p.who, say: p.say, delay: p.after - now.turn, plant: now,
      actor: actor === null ? null : { found: has(actor), size: actor.length },
      director: { found: has(director), size: director.length },
    })
  }
  return { rows, unplayed }
}

export function report({ rows, unplayed }, quiet) {
  const out = []
  for (const seat of ["actor", "director"]) {
    const asked = rows.filter(r => r[seat] !== null)
    const count = list => `${list.filter(r => r[seat].found).length}/${list.length}`
    out.push(`${seat.padEnd(8)} ${BUCKETS.map(([name]) => `${name}: ${count(asked.filter(r => bucket(r.delay) === name))}`).join("  ")}  | 25+: ${count(asked.filter(r => r.delay >= 25))}`)
    const sizes = asked.map(r => r[seat].size)
    if (sizes.length > 0) out.push(`${"".padEnd(8)} prompt mean ${Math.round(sizes.reduce((a, b) => a + b, 0) / sizes.length)}, largest ${Math.max(...sizes)} characters`)
  }
  if (unplayed.length > 0) out.push(`not played yet: ${unplayed.length} probes`)
  if (!quiet) {
    for (const r of rows) {
      const missed = ["actor", "director"].filter(seat => r[seat] !== null && !r[seat].found)
      if (missed.length === 0) continue
      out.push(`MISS ${missed.join("+")} ${r.id} (${r.who}, ${r.delay} turns) "${r.say}" | wants ${r.plant.tokens.join(" / ")} | ${r.plant.text}`)
    }
  }
  return out.join("\n")
}

if (isMain(import.meta)) {
  const { values } = args({ lib: { type: "string" }, run: { type: "string" }, campaign: { type: "string" }, probes: { type: "string" }, quiet: { type: "boolean", default: false }, "no-keys": { type: "boolean", default: false }, "no-facts": { type: "boolean", default: false } })
  if (!values.lib || !values.run || !values.campaign) throw new Error("usage: node bench/stock.mjs --lib <dir> --run <out>/<campaign>/run1 --campaign <file> [--probes <file>] [--quiet]")
  const result = await measure({ lib: values.lib, run: values.run, campaign: readJson(values.campaign), extra: values.probes ? readJson(values.probes) : [], noKeys: values["no-keys"], noFacts: values["no-facts"] })
  console.log(report(result, values.quiet))
}
