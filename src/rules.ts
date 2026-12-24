/** What a game system brings: how a check is thrown, and which moments have a screen of their own. */

import type { Check, World } from "./world.js"

/** won: they get what they tried for. A cost or a boon can come with either. */
export interface Rolled { won: boolean; twist: "cost" | "boon" | null; shown: string }
export interface Rules {
  difficulties: readonly [string, ...string[]]
  /** What a check can be thrown with, such as "might" or "wits". Empty when the game has none. */
  traits: readonly string[]
  screens: readonly { id: string; when: string }[]
  /** Throws the dice. `random` gives a number from 0 up to 1, so that a test or a replay can fix it. */
  roll(check: Check, world: World, random: () => number): Rolled
}

/** 2d6, plus 1 for a skill the hero has. A plain default for a table with no system. */
export const twoDice: Rules = {
  difficulties: ["medium", "easy", "hard"],
  traits: [],
  screens: [],
  roll(check, world, random) {
    const dice = [1 + Math.floor(random() * 6), 1 + Math.floor(random() * 6)] as const
    const skilled = check.skill !== null && world.hero.skills.some(s => s.toLowerCase() === check.skill!.toLowerCase())
    const bonus = (skilled ? 1 : 0) + (check.difficulty === "easy" ? 1 : check.difficulty === "hard" ? -1 : 0)
    const total = dice[0] + dice[1] + bonus
    const shown = `${dice[0]} + ${dice[1]}${bonus === 0 ? "" : bonus > 0 ? ` + ${bonus}` : ` - ${-bonus}`} = ${total}`
    if (total >= 12) return { won: true, twist: "boon", shown }
    if (total >= 10) return { won: true, twist: null, shown }
    if (total >= 7) return { won: true, twist: "cost", shown }
    return { won: false, twist: total <= 4 ? "cost" : null, shown }
  },
}
