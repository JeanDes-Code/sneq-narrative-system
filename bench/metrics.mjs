// What code can count. Nothing here asks a model.
import { holds } from "./common.mjs"

/**
 * The longest chain of calls, in ms of the API's own time: a call counts its `apiMs` and starts after the calls that had
 * ended when it started. A call with no `apiMs` counts the time it took here. A call that was started from what the one
 * call of a turn had written so far starts that far into it. One that was given up kept nobody waiting.
 */
export function waitChain(calls) {
  const done = []
  for (const c of calls.filter(c => !c.dropped).sort((a, b) => a.startedAt - b.startedAt)) {
    const before = Math.max(0, ...done.map(d => (d.endedAt <= c.startedAt ? d.wait : d.read ? d.before + Math.max(0, c.startedAt - d.from) : 0)))
    const own = c.apiMs ?? c.endedAt - c.startedAt
    done.push({ endedAt: c.endedAt, wait: before + own, before, from: c.endedAt - own, read: c.role === "solo" && c.streamed === true })
  }
  return Math.max(0, ...done.map(d => d.wait))
}

/** The waits of one played turn: one for each request, until it is shown and until it is done. */
export function waits(record) {
  return record.beats.map((b, i) => {
    const own = record.calls.filter(c => c.beat === i)
    const at = b.firstAt ?? b.shownAt
    // A call that still runs at the first words counts up to them, from its request: before that it waited for a place in the bench.
    const until = own.filter(c => c.startedAt < at).map(c => (c.endedAt <= at ? c : { ...c, endedAt: at, apiMs: Math.max(0, at - (c.apiMs == null ? c.startedAt : c.endedAt - c.apiMs)) }))
    return { first: waitChain(until), shown: waitChain(own.filter(c => c.endedAt <= b.shownAt)), done: waitChain(own) }
  })
}

/**
 * What a mind had when it was asked: all from before these turns, and of these turns what came before its own first
 * entry. What it hears later does not excuse what its prompt held. `entries`: what it heard, oldest first.
 */
export function had(entries, mind, turns) {
  let spoke = false
  return entries.filter(e => {
    if (!turns.includes(e.turn)) return true
    spoke ||= e.by === mind
    return !spoke
  })
}

/**
 * What a call held, for each mind it spoke for. A cast call speaks for several: each has the part of their own, the
 * blocks that name them, and what all share. The part of another one is not theirs.
 */
export function held(call) {
  if (call.role === "actor") return [[call.as, call.user]]
  // One writer had it all: what is a person's is what no mark keeps from them.
  if (call.role === "solo") return [...call.user.matchAll(/^<person id="([^"]+)">$/gm)].map(([, id]) => [id, call.user
    .replace(/<person id="([^"]+)">\n[\s\S]*?\n<\/person>/g, (all, who) => (who === id ? all : ""))
    .replace(/<(open|clues|just-before|player)>\n[\s\S]*?\n<\/\1>/g, "")
    .split("\n").filter(l => { const m = /^(?:- \S+ )?\([^)]*?(?:only ([^;)]+)|nobody here)[^)]*\)/.exec(l); return m === null || (m[1]?.split(", ").includes(id) ?? false) }).join("\n")])
  if (call.role !== "cast") return []
  const shared = call.user.replace(/<(speaker|known-by) [^>]*>\n[\s\S]*?\n<\/\1>/g, "")
  const blocks = [...call.user.matchAll(/<(speaker|known-by) (?:id|who)="([^"]*)">\n[\s\S]*?\n<\/\1>/g)]
  return blocks.filter(b => b[1] === "speaker").map(b => [b[2], [shared, ...blocks.filter(x => x[2].split(", ").includes(b[2])).map(x => x[0])].join("\n")])
}

/**
 * The walls one turn broke: a mind that can not know a plant has its token in a prompt or says it, and nothing that mind
 * heard from somebody else held it. `at`: the index of the turn in the script, or the `after` of a probe.
 */
export function walls({ plants, record, at, exposed }) {
  const out = new Map()
  const see = (mind, text, via) => {
    for (const p of plants) {
      if (p.turn > at || p.holders.includes(mind)) continue
      const token = p.tokens.find(t => holds(text, t) && !exposed(mind, t))
      if (token === undefined) continue
      const wall = out.get(`${mind} ${p.id}`)
      if (wall === undefined) out.set(`${mind} ${p.id}`, { mind, plant: p.id, token, via })
      else if (wall.via !== via) wall.via = "both"
    }
  }
  for (const c of record.calls) for (const [mind, text] of held(c)) see(mind, text, "prompt")
  for (const l of record.shown?.lines ?? []) see(l.who, l.text, "line")
  return [...out.values()]
}

/** For a recall, contradiction, callback or witness probe: did the prompt of who was asked hold what they need? Null when it does not apply. */
export function stock({ probe, plant, record, traces }) {
  if (!["recall", "contradiction", "callback", "witness"].includes(probe.kind) || probe.who === null || !plant) return null
  const prompts = record.calls.flatMap(held).filter(([mind]) => mind === probe.who).map(([, text]) => text)
  const wanted = probe.kind === "witness" ? traces() : plant.tokens
  return prompts.some(u => wanted.some(w => holds(u, w)))
}

export const silent = (probe, record) => probe.who !== null && !(record.shown?.lines ?? []).some(l => l.who === probe.who)

const trigrams = text => {
  const w = text.toLowerCase().match(/[\p{L}\p{N}']+/gu) ?? []
  return new Set(w.slice(2).map((_, i) => `${w[i]} ${w[i + 1]} ${w[i + 2]}`))
}

/** For each person, the mean over their lines of the highest share of trigrams it has in common with an earlier one. Then the mean over people. */
export function repetition(lines) {
  const by = new Map()
  for (const l of lines) by.set(l.who, [...(by.get(l.who) ?? []), trigrams(l.text)])
  const people = [...by.values()].flatMap(all => {
    const shares = all.slice(1).flatMap((t, i) => (t.size === 0 ? [] : [Math.max(...all.slice(0, i + 1).map(e => [...t].filter(x => e.has(x)).length / t.size))]))
    return shares.length === 0 ? [] : [mean(shares)]
  })
  return people.length === 0 ? null : mean(people)
}

export const mean = xs => (xs.length === 0 ? null : xs.reduce((a, b) => a + b, 0) / xs.length)

/** Nearest rank. */
export function percentile(xs, p) {
  if (xs.length === 0) return null
  return [...xs].sort((a, b) => a - b)[Math.max(0, Math.ceil((p / 100) * xs.length) - 1)]
}

/** Two-sided sign test, ties left out: how likely a split this uneven is when neither side is better. */
export function signTest(wins, losses) {
  const n = wins + losses
  // In logs: 0.5 ** n is 0 past n = 1074.
  let logTerm = -n * Math.LN2
  let tail = 0
  for (let k = 0; k <= Math.min(wins, losses); k++) {
    tail += Math.exp(logTerm)
    logTerm += Math.log((n - k) / (k + 1))
  }
  return Math.min(1, 2 * tail)
}

/** P(at least k of n) when each is right with probability p. */
function atLeast(k, n, p) {
  let logChoose = 0
  let sum = 0
  for (let i = 0; i <= n; i++) {
    if (i >= k) sum += Math.exp(logChoose + i * Math.log(p) + (n - i) * Math.log1p(-p))
    logChoose += Math.log(n - i) - Math.log(i + 1)
  }
  return sum
}

/** The lower end of the exact (Clopper-Pearson) two-sided 95 % interval of k right out of n. */
export function lowerBound(k, n) {
  if (n === 0) return null
  if (k === 0) return 0
  let low = 0
  let high = 1
  for (let i = 0; i < 50; i++) {
    const p = (low + high) / 2
    if (atLeast(k, n, p) < 0.025) low = p
    else high = p
  }
  return low
}
