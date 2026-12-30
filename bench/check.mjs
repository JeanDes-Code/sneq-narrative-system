// Validates a campaign file. Usage: node bench/check.mjs <file>... [--lib <folder with dist/>]
import { z } from "zod"
import { args, holds, isMain, loadLib, readJson, ROOT } from "./common.mjs"

const id = z.string().min(1)
const Canned = z.strictObject({
  seenBy: z.array(id).nullable(), prose: z.string().min(1), lines: z.array(z.strictObject({ who: id, text: z.string().min(1) })),
  moves: z.array(z.strictObject({ who: id, to: id.nullable(), follows: z.boolean() })).optional(),
  items: z.strictObject({ gained: z.array(z.string()), lost: z.array(z.string()) }).optional(),
})
const Campaign = z.strictObject({
  id: z.string().regex(/^[\w.-]+$/, "letters, digits, dots and dashes: it names a folder"),
  language: z.enum(["en", "fr"]),
  seed: z.looseObject({ factions: z.array(z.unknown()).max(0, "no factions"), places: z.array(z.unknown()).min(1) }),
  turns: z.array(z.strictObject({ say: z.string().min(1), go: id.optional(), canned: Canned.optional() })).min(1),
  plants: z.array(z.strictObject({
    id, kind: z.enum(["whisper", "promise", "debt", "lie", "fact", "gift", "deed"]), turn: z.number().int(),
    text: z.string().min(1), tokens: z.array(z.string().min(3)).min(1), holders: z.array(id), saw: z.array(id), replaces: id.optional(),
  })),
  probes: z.array(z.strictObject({
    id: z.string().regex(/^[\w.-]+$/, "letters, digits, dots and dashes: it names a file"),
    kind: z.enum(["recall", "ignorance", "witness", "callback", "contradiction", "freedom", "lead"]),
    after: z.number().int(), plant: id.nullable(), who: id.nullable(), say: z.string().min(1), right: z.string().min(1), wrong: z.string().min(1),
  })),
  odd: z.array(z.number().int()),
})

/** `seedProblems`: the one of the library. Returns what is wrong, and what is only strange. */
export function campaignProblems(campaign, seedProblems) {
  const shape = Campaign.safeParse(campaign)
  if (!shape.success) return { problems: shape.error.issues.map(i => `${i.path.join(".") || "campaign"}: ${i.message}`), warnings: [] }
  const { seed, turns, plants, probes, odd } = campaign
  const warnings = []
  let problems
  try { problems = seedProblems(seed).map(p => `seed: ${p}`) }
  catch (e) { return { problems: [`seed: it is not a seed (${e.message})`], warnings } }

  const places = new Set(seed.places.map(p => p.place.id))
  const people = new Set(seed.places.flatMap(p => p.people.map(x => x.id)))
  const minds = new Set([...people, "hero"])
  const index = (n, what) => { if (n < 0 || n >= turns.length) problems.push(`${what}: there is no turn ${n}`) }
  for (const [list, what] of [[plants, "plant"], [probes, "probe"]]) {
    const ids = list.map(x => x.id)
    for (const x of new Set(ids)) if (ids.indexOf(x) !== ids.lastIndexOf(x)) problems.push(`two ${what}s are called "${x}"`)
  }
  turns.forEach((t, i) => { if (t.go !== undefined && !places.has(t.go)) problems.push(`turn ${i}: "go" is no place: "${t.go}"`) })
  odd.forEach(n => index(n, "odd"))
  turns.forEach((t, i) => {
    const c = t.canned
    if (c === undefined) return
    for (const m of [...(c.seenBy ?? []), ...c.lines.map(l => l.who), ...(c.moves ?? []).map(m => m.who)]) if (!minds.has(m)) problems.push(`turn ${i}: there is nobody called "${m}"`)
    for (const m of c.moves ?? []) if (m.to !== null && !places.has(m.to)) problems.push(`turn ${i}: a move to no place: "${m.to}"`)
  })
  // Everything the history holds of one turn.
  const written = turns.map(t => [t.say, t.canned?.prose ?? "", ...(t.canned?.lines.map(l => l.text) ?? [])].join("\n"))

  // Every string of the seed, names of keys left out.
  const strings = v => (typeof v === "string" ? [v] : v && typeof v === "object" ? Object.values(v).flatMap(strings) : [])
  const inSeed = strings(seed)
  for (const p of plants) {
    index(p.turn, `plant ${p.id}`)
    if (p.replaces !== undefined) {
      const old = plants.find(o => o.id === p.replaces)
      if (!old) problems.push(`plant ${p.id}: there is no plant "${p.replaces}" to replace`)
      else if (old.turn >= p.turn) problems.push(`plant ${p.id}: it replaces a plant that is not older`)
    }
    for (const m of [...p.holders, ...p.saw]) if (!minds.has(m)) problems.push(`plant ${p.id}: there is nobody called "${m}"`)
    for (const t of p.tokens) {
      if (inSeed.some(s => holds(s, t))) problems.push(`plant ${p.id}: the token "${t}" is in the seed`)
      written.forEach((text, i) => { if (i < p.turn && holds(text, t)) problems.push(`plant ${p.id}: the token "${t}" is in turn ${i}, before the plant`) })
      for (const x of probes) if (x.plant === p.id && holds(x.say, t)) problems.push(`probe ${x.id}: "say" holds the token "${t}" of its plant`)
      for (const o of plants) if (o !== p && o.tokens.some(u => holds(u, t) || holds(t, u))) problems.push(`plants ${p.id} and ${o.id} share the token "${t}"`)
    }
    if (turns[p.turn] && !p.tokens.some(t => holds(written[p.turn], t))) warnings.push(`plant ${p.id}: the words of turn ${p.turn} hold none of its tokens`)
  }
  for (const x of probes) {
    index(x.after, `probe ${x.id}`)
    if (x.who !== null && !people.has(x.who)) problems.push(`probe ${x.id}: there is nobody called "${x.who}"`)
    if (x.plant === null) continue
    const plant = plants.find(p => p.id === x.plant)
    if (!plant) problems.push(`probe ${x.id}: there is no plant "${x.plant}"`)
    else if (x.after < plant.turn) problems.push(`probe ${x.id}: it comes before its plant`)
  }
  return { problems: [...new Set(problems)], warnings }
}

if (isMain(import.meta)) {
  const { values, positionals } = args({ lib: { type: "string", default: ROOT } })
  if (positionals.length === 0) { console.error("usage: node bench/check.mjs <campaign.json>... [--lib <dir>]"); process.exit(2) }
  const { seedProblems } = await loadLib(values.lib)
  let bad = false
  for (const file of positionals) {
    let result
    try { result = campaignProblems(readJson(file), seedProblems) }
    catch (e) { result = { problems: [e.message], warnings: [] } }
    for (const w of result.warnings) console.log(`${file}: warning: ${w}`)
    for (const p of result.problems) console.log(`${file}: ${p}`)
    if (result.problems.length === 0) console.log(`${file}: ok`)
    else bad = true
  }
  process.exit(bad ? 1 : 0)
}
