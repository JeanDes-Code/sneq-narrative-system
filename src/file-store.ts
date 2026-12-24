/** Saves in plain files, for one player on one machine. A server keeps the same `Save` in a store of its own. */

import { readFile, rename, writeFile } from "node:fs/promises"
import type { Save } from "./table.js"
import type { Seed } from "./world.js"

export const readSave = async (path: string): Promise<Save | null> => {
  try { return JSON.parse(await readFile(path, "utf8")) as Save } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return null
    throw e
  }
}
/** Written beside and renamed, so that a crash leaves the old save and never half of the new one. */
export async function writeSave(path: string, save: Save): Promise<void> {
  await writeFile(`${path}.tmp`, JSON.stringify(save))
  await rename(`${path}.tmp`, path)
}
export const readSeed = async (path: string): Promise<Seed> => JSON.parse(await readFile(path, "utf8")) as Seed
