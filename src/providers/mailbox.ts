/**
 * A seat for anybody who can read and write files: another agent, a script, a person. Each call is written to
 * `<n>-<seat>.call.json`, and the answer is awaited in `<n>-<seat>.answer.json`.
 */

import { mkdirSync, readdirSync } from "node:fs"
import { readFile, rename, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { setTimeout as sleep } from "node:timers/promises"
import type { Provider } from "../seat.js"

export function mailbox(dir: string, options: { everyMs?: number } = {}): Provider {
  mkdirSync(dir, { recursive: true })
  let n = Math.max(0, ...readdirSync(dir).map(f => Number.parseInt(f, 10)).filter(Number.isFinite))
  return async ({ signal, ...call }) => {
    n += 1
    const base = join(dir, `${String(n).padStart(4, "0")}-${call.role}${call.as === null ? "" : `.${call.as.replace(/[^\w.-]/g, "_")}`}`)
    // Renamed into place, so that nobody reads half a call.
    await writeFile(`${base}.tmp`, JSON.stringify(call, null, 2))
    await rename(`${base}.tmp`, `${base}.call.json`)
    for (;;) {
      signal.throwIfAborted()
      try { return { value: JSON.parse(await readFile(`${base}.answer.json`, "utf8")) as unknown } } catch (e) {
        // Not there yet, or still being written.
        if (!(e instanceof SyntaxError) && (e as NodeJS.ErrnoException).code !== "ENOENT") throw e
      }
      await sleep(options.everyMs ?? 200)
    }
  }
}
