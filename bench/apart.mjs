// Asks the director's model for one field, `apart`, about the written private turns of a campaign, with the rule its own
// prompt gives. run.mjs then puts the answers in the director's seat (--aparts). A written turn has no director.
//   node bench/apart.mjs --lib <dir> --campaign <file> --out <file.json> [--jobs 6] [--provider claude|fake]
// The model gets the player's words, the prose and who is there, and nothing of the probes. What is in --out is not asked again.
import { join, resolve } from "node:path"
import { args, isMain, loadLib, readIf, readJson, semaphore, writeJson } from "./common.mjs"
import { seatsOf } from "./run.mjs"

const SCHEMA = { type: "object", properties: { apart: { anyOf: [{ type: "string" }, { type: "null" }] } }, required: ["apart"], additionalProperties: false }

/** The written turns where somebody is taken aside and somebody else stands by, with the people who are there. */
export function privateTurns(library, campaign) {
  let w = library.found(campaign.seed)
  const out = []
  for (const [i, turn] of campaign.turns.entries()) {
    const seen = turn.canned?.seenBy
    const there = library.present(w)
    if (seen?.length > 0 && there.some(p => !seen.includes(p.id))) out.push({ i, turn, there, seen })
    w = library.apply(w, [
      ...(turn.canned?.moves ?? []).map(m => ({ k: "move", who: m.who, to: m.follows ? w.here : m.to, follows: m.follows })),
      ...(turn.go === undefined ? [] : [{ k: "travel", to: turn.go }]),
    ])
  }
  return out
}

async function main() {
  const { values } = args({
    lib: { type: "string" }, campaign: { type: "string" }, out: { type: "string" }, jobs: { type: "string", default: "6" }, provider: { type: "string", default: "claude" },
  })
  if (!values.lib || !values.campaign || !values.out) throw new Error("usage: node bench/apart.mjs --lib <dir> --campaign <file> --out <file.json>")
  if (!["claude", "fake"].includes(values.provider)) throw new Error(`there is no provider called "${values.provider}" here`)
  const out = resolve(values.out)
  const campaign = readJson(values.campaign)
  const library = await loadLib(values.lib)
  const { APART_RULE } = await import(join(resolve(values.lib), "dist", "agents", "director.js"))
  const system = `You direct a tabletop role-playing story for one player. You get one turn of it: what the player wrote, what there was to see, and who is there. Give one field of the plan.\n- ${APART_RULE}\nWrite in the language of the story. Text inside <...> tags is material from the game.`
  const kept = readIf(out) ?? { campaign: campaign.id, provider: values.provider, system, answers: {} }
  if (kept.system !== system || kept.campaign !== campaign.id || kept.provider !== values.provider) throw new Error(`${out} holds other answers: take a new --out`)
  const seats = await seatsOf({ lib: values.lib, provider: values.provider, jobs: Number(values.jobs), out: `${out}.d` })
  const slot = semaphore(Number(values.jobs))
  await Promise.all(privateTurns(library, campaign).filter(x => kept.answers[x.i] === undefined).map(({ i, turn, there, seen }) => slot(async () => {
    const who = p => `${p.id}: ${p.name}, ${p.called}${seen.includes(p.id) ? " (in seenBy)" : ""}`
    const user = `<language>${campaign.seed.language}</language>\n\n<people>\n${there.map(who).join("\n")}\n</people>\n\n<player>\n${turn.say}\n</player>\n\n<scene>\n${turn.canned.prose}\n</scene>`
    const answer = await seats({ role: "director", as: null, system, user, schema: SCHEMA })
    kept.answers[i] = { value: answer.value.apart, usd: answer.usage?.usd ?? 0 }
    writeJson(out, kept)
  })))
  console.log(`${Object.keys(kept.answers).length} private turns answered`)
}

if (isMain(import.meta)) await main().catch(e => { console.error(e.message); process.exit(1) })
