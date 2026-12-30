#!/usr/bin/env node
import { stdin, stdout } from "node:process"
import { createInterface } from "node:readline/promises"
import { parseArgs } from "node:util"
import { readSave, readSeed, writeSave } from "./file-store.js"
import { claudeCli } from "./providers/claude-cli.js"
import { mailbox } from "./providers/mailbox.js"
import { SeatError, type CallRecord, type Provider } from "./seat.js"
import { replay, Table } from "./table.js"
import { factsOf, keptBack, memoryLine, mindView, playerView } from "./view.js"
import { minds, seedProblems, type Beat, type Id, type World } from "./world.js"

const HELP = `sneq: a role-playing table with an agent in every seat

  sneq play <world.json> [--save file] [--seats claude|anthropic|mailbox:<dir>] [--calls]
  sneq check <world.json>            say what is wrong with a world
  sneq look <save.json> [--as mind]  what one mind knows, or who the minds are

At the table, write what you say or do. Also: /roll  /undo  /journal  /quit
--seats claude      the "claude" command and its sign-in (the default)
--seats anthropic   the Claude API, with the credentials @anthropic-ai/sdk finds
--calls             show each call: seat, time, tokens, faults`

async function seatsFrom(name: string): Promise<Provider> {
  if (name === "claude") return claudeCli()
  if (name === "anthropic") return (await import("./providers/anthropic.js")).anthropic()
  if (name.startsWith("mailbox:")) return mailbox(name.slice("mailbox:".length))
  throw new Error(`no seats called "${name}"`)
}

export function printBeat(beat: Beat): string {
  const { pending } = beat
  return [
    ...(beat.roll === null ? [] : [`[${beat.roll}]`]),
    ...beat.blocks.map(b => (b.kind === "prose" ? b.text : `${b.name}: "${b.text}"`)),
    ...(beat.answer === null ? [] : [`(${beat.answer})`]),
    ...beat.clues.map(c => `* ${c}`),
    ...(pending === null ? [] : pending.kind === "check" ? [`? ${pending.tries} ${pending.why} /roll, or do something else.`] : [`! ${pending.screen}: ${pending.why} (${pending.goal})`]),
  ].join("\n\n")
}

export function printMind(w: World, mind: Id): string {
  const v = mindView(w, mind)
  const section = (title: string, lines: string[]) => (lines.length === 0 ? [] : [`${title}\n${lines.map(l => `  - ${l}`).join("\n")}`])
  // Everything this mind knows, not only what a prompt has room for.
  const kept = w.people[mind] === undefined ? [] : keptBack(w, w.people[mind])
  return [...section("Knows", factsOf(w, mind).filter(f => !kept.includes(f.id)).map(f => `${f.id}: ${f.text}`)), ...section("Keeps something back", v.covers), ...section("Heard around", v.rumours), ...section("Remembers", v.memories.map(e => memoryLine(w, mind, e)))].join("\n") || "Nothing yet."
}

const callLine = (c: CallRecord): string =>
  `  · ${c.role}${c.as === null ? "" : `:${c.as}`} ${c.ms} ms${c.usage === null ? "" : `, ${c.usage.model}, ${c.usage.inputTokens} in, ${c.usage.outputTokens} out`}${c.problems.length === 0 ? "" : `\n    ${c.problems.join("\n    ")}`}`

async function play(world: string, opts: { save?: string | undefined; seats: string; calls: boolean }): Promise<void> {
  const path = opts.save ?? world.replace(/(\.json)?$/, ".save.json")
  const options = {
    seats: await seatsFrom(opts.seats),
    onBeat: (b: Beat) => { console.log(`\n${printBeat(b)}\n`) },
    onTrouble: (e: unknown) => {
      const told = e instanceof SeatError && ["actor", "cast", "warden", "narrator", "faction"].includes(e.role)
      console.error(`(${told ? "the story went on without it" : "the record was not tidied"}: ${e instanceof Error ? e.message : String(e)})`)
    },
    ...(opts.calls ? { onCall: (c: CallRecord) => { console.error(callLine(c)) } } : {}),
  }
  const old = await readSave(path)
  const table = old === null ? Table.create(await readSeed(world), options) : Table.open(old, options)
  const last = table.world.beats.at(-1)
  if (last === undefined) { await table.open(); await writeSave(path, table.save) } else console.log(`\n${printBeat(last)}\n`)
  const io = createInterface({ input: stdin, output: stdout, prompt: "> " })
  io.prompt()
  for await (const raw of io) {
    const text = raw.trim()
    try {
      if (text === "/quit") break
      if (text === "/journal") {
        const { journal, told } = playerView(table.world)
        console.log([...journal.map(f => `- ${f}`), ...told.map(c => `- ${c.by} said: ${c.text}`)].join("\n") || "Nothing yet.")
      }
      else if (text === "/undo") console.log((await table.undo()) ? "The last turn is taken back." : "There is nothing to take back.")
      else if (text === "/roll") await table.roll()
      else if (text !== "") await table.say(text)
      await writeSave(path, table.save)
    } catch (e) { console.error(`(${e instanceof Error ? e.message : String(e)} Nothing changed.)`) }
    io.prompt()
  }
  io.close()
}

async function main(): Promise<number> {
  const { values, positionals: [command, file] } = parseArgs({
    allowPositionals: true,
    options: { save: { type: "string" }, seats: { type: "string", default: "claude" }, as: { type: "string" }, calls: { type: "boolean", default: false }, help: { type: "boolean", short: "h", default: false } },
  })
  if (values.help || command === undefined) { console.log(HELP); return 0 }
  if (file === undefined) { console.error(HELP); return 1 }
  if (command === "play") { await play(file, values); return 0 }
  if (command === "check") {
    const problems = seedProblems(await readSeed(file))
    console.log(problems.length === 0 ? "This world can be played." : problems.map(p => `- ${p}`).join("\n"))
    return problems.length === 0 ? 0 : 1
  }
  if (command === "look") {
    const save = await readSave(file)
    if (save === null) throw new Error(`there is no save at ${file}`)
    const w = replay(save.seed, save.events)
    if (values.as === undefined) console.log(minds(w).join("\n"))
    else if (!minds(w).includes(values.as)) throw new Error(`there is no mind called "${values.as}"`)
    else console.log(printMind(w, values.as))
    return 0
  }
  console.error(HELP)
  return 1
}

main().then(code => { process.exitCode = code }, e => { console.error(e instanceof Error ? e.message : e); process.exitCode = 1 })
