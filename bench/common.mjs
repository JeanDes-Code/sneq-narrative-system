// Small things every script of the bench uses.
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"
import { parseArgs } from "node:util"

export const ROOT = dirname(dirname(fileURLToPath(import.meta.url)))

/** Whether this module is the script that was run. */
export const isMain = meta => process.argv[1] !== undefined && meta.url === pathToFileURL(resolve(process.argv[1])).href

export function args(options) {
  return parseArgs({ options, allowPositionals: true })
}

export const readJson = file => JSON.parse(readFileSync(file, "utf8"))
export const readIf = file => (existsSync(file) ? readJson(file) : null)

/** Written whole or not at all, so that a run can be killed. */
export function writeJson(file, value) {
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(`${file}.tmp`, JSON.stringify(value, null, 1))
  renameSync(`${file}.tmp`, file)
}

/** The library of one version: a folder that holds `dist/`. */
export async function loadLib(dir) {
  const index = join(resolve(dir), "dist", "index.js")
  if (!existsSync(index)) throw new Error(`there is no ${index}: build the library first (pnpm build)`)
  return import(pathToFileURL(index).href)
}

/** Case and accents folded. */
const norm = s => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[’‘]/g, "'").replace(/\s+/g, " ").trim()
const patterns = new Map()
/** A phrase as whole words, each of which may carry a plural s or x. */
function pattern(phrase) {
  const words = norm(phrase).split(" ").map(w => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + (/\p{L}$/u.test(w) ? "[sx]?" : ""))
  const edge = "[\\p{L}\\p{N}]"
  const [first, last] = [/^[\p{L}\p{N}]/u.test(norm(phrase)), /[\p{L}\p{N}]$/u.test(norm(phrase))]
  return new RegExp(`${first ? `(?<!${edge})` : ""}${words.join(" ")}${last ? `(?!${edge})` : ""}`, "u")
}
export function holds(text, phrase) {
  if (phrase === "") return false
  if (!patterns.has(phrase)) patterns.set(phrase, pattern(phrase))
  return patterns.get(phrase).test(norm(text))
}

/** Dice from a string, so that every version and every run throws the same for the same words. */
export function seeded(key) {
  let h = 2166136261
  for (const c of key) h = Math.imul(h ^ c.codePointAt(0), 16777619)
  return () => {
    h = (h + 0x6d2b79f5) | 0
    let t = Math.imul(h ^ (h >>> 15), 1 | h)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export function semaphore(n) {
  let free = n
  const queue = []
  return async work => {
    if (free > 0) free--
    else await new Promise(go => queue.push(go))
    try { return await work() } finally {
      const next = queue.shift()
      if (next) next()
      else free++
    }
  }
}

export const runDirs = (out, id, runs) => Array.from({ length: runs }, (_, k) => join(out, id, `run${k + 1}`))
export const turnFile = (dir, i) => join(dir, `turn-${String(i).padStart(3, "0")}.json`)
// `~` is in no id: the second and later plays of a probe can not take the file of another.
const again = n => (n > 0 ? `~${n + 1}` : "")
export const probeFile = (dir, id, n = 0) => join(dir, `probe-${id}${again(n)}.json`)
export const gradeFile = (dir, id, n = 0) => join(dir, `grade-${id}${again(n)}.json`)

/** The plant that holds the newest state of this one at turn `at`, and the older states, oldest first. */
export function newest(plants, plant, at) {
  let now = plant
  for (let next; (next = plants.find(p => p.replaces === now.id && p.turn <= at));) now = next
  const before = []
  for (let p = now; (p = plants.find(o => o.id === p.replaces));) before.unshift(p)
  return { now, before }
}

/** What the player typed and read, the same layout for every engine. */
export function transcript(say, shown) {
  if (shown === null) return `PLAYER: ${say}\n(the turn failed: nothing was shown)`
  return [
    `PLAYER: ${say}`,
    ...(shown.order ?? []).map(b => (b.who === null ? b.text : `${b.who}: "${b.text}"`)),
    ...shown.clues.map(c => `(noticed) ${c}`),
    ...(shown.answer === null ? [] : [`(the Game Master) ${shown.answer}`]),
  ].join("\n")
}
