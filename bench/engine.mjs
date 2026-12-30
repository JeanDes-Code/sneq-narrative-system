// The SNEQ engine of one version of the library, on the `Engine` interface of types.ts.
import { cannedSeats, historyLost, keptSeats } from "./canned.mjs"
import { holds, seeded } from "./common.mjs"
import { had } from "./metrics.mjs"

const now = () => performance.timeOrigin + performance.now()
const TIMEOUT = 900_000

/** The time covered by the calls, each moment once. */
function busy(calls) {
  let total = 0
  let end = 0
  for (const c of [...calls].sort((a, b) => a.startedAt - b.startedAt)) {
    total += Math.max(0, c.endedAt - Math.max(c.startedAt, end))
    end = Math.max(end, c.endedAt)
  }
  return total
}

/**
 * `memory`: who fills the other seats of a written turn: "real" (the provider), "none" (blank answers) or "kept" (the
 * chronicler answers from `kept`, a map from a turn of the script to what it answered before).
 * `linesLast`: the table is that of a host that shows the lines after the prose.
 * `cast`: it has a seat for those who speak together. `solo`: it has one that decides the turn and writes its scene.
 * `soloAtOnce`: that one answers with no thought first.
 */
export function sneqEngine({ lib, provider, memory = "none", kept = new Map(), aparts = new Map(), linesLast = false, cast = false, solo = false, soloAtOnce = false }) {
  const { Table, replay, heardBy } = lib
  // A state is never changed once made: its world is folded once.
  const worlds = new WeakMap()
  const world = state => worlds.get(state) ?? worlds.set(state, replay(state.seed, state.events)).get(state)
  // What the prompt of the one call keeps from turn to turn, as a host keeps it. A probe has a copy of its own. An older library has none.
  const shelves = new WeakMap()
  const written = (turn, here) => cannedSeats({ turn, here, apart: aparts.get(turn), memory: memory === "real" ? provider : memory === "kept" ? keptSeats(kept.get(turn)) : null })

  /** A provider that writes down every call, with the request of the turn it belongs to. */
  const logged = (seats, calls, beat) => async call => {
    const log = { role: call.role, as: call.as, user: call.user, startedAt: now(), endedAt: 0, apiMs: null, inputTokens: 0, outputTokens: 0, usd: null, beat: beat() }
    calls.push(log)
    const spent = u => u && Object.assign(log, {
      apiMs: u.apiMs ?? null, inputTokens: u.inputTokens ?? 0, outputTokens: u.outputTokens ?? 0, usd: u.usd ?? null,
      ...(u.attempts ? { attempts: u.attempts } : {}),
    })
    try {
      // A call that was read while it was written: the wait until the first words ends inside it.
      const answer = await seats(call.onText ? { ...call, onText: soFar => { log.streamed = true; call.onText(soFar) } } : call)
      spent(answer.usage)
      return answer
    } catch (e) {
      spent(e.usage)
      log.error = e.message
      // An early call that the turn turned out not to need. Nobody waited for it.
      if (call.signal?.reason?.message === "no longer needed") log.dropped = true
      throw e
    } finally { log.endedAt = now() }
  }

  return {
    async start(campaign) {
      const seats = campaign.turns.some(t => t.canned) ? written(null) : provider
      const table = Table.create(campaign.seed, { seats, random: seeded(campaign.id), timeoutMs: TIMEOUT })
      await table.open()
      return table.save
    },

    async play(state, input) {
      const text = typeof input === "string" ? input : input.say
      const entered = now()
      const calls = []
      const trouble = []
      const beats = []
      const told = []
      let beat = 0
      let seats = provider
      const asked = logged(call => seats(call), calls, () => beat)
      const shelf = structuredClone(shelves.get(state)) ?? lib.emptyShelf?.()
      const table = Table.open(state, {
        seats: cast || solo ? { default: asked, ...(cast ? { cast: asked } : {}), ...(solo ? { solo: asked } : {}) } : asked,
        random: seeded(`${state.seed.name}\n${text}`),
        timeoutMs: TIMEOUT,
        linesLast,
        soloAtOnce,
        shelf,
        onBeat: b => { told.push(b); beats[beat].shownAt = now() },
        onBlock: () => { beats[beat].firstAt ??= now() },
        onTrouble: e => trouble.push(e instanceof Error ? e.message : String(e)),
      })
      // Not `table.world`: that is one more copy of the whole world.
      const { turn: from, here } = world(state)
      if (input.canned) seats = written(input, here)
      const request = async work => {
        beat = beats.push({ startedAt: now(), shownAt: 0, doneAt: 0 }) - 1
        // Resolves when the record after the beat is tidied too.
        const result = await work()
        beats[beat].doneAt = now()
        return result
      }
      let failed
      try {
        const first = await request(() => table.say(text))
        if (first.pending?.kind === "check") await request(() => table.roll())
      } catch (e) {
        // Nothing was shown: the turn is lost. After a shown beat, the story keeps it.
        if (told.length === 0) throw Object.assign(e, { calls, trouble })
        failed = `the roll failed: ${e.message}`
        trouble.push(failed)
        beats.length = told.length
      }
      const blocks = told.flatMap(b => b.blocks)
      const turns = []
      const after = table.world
      for (let t = from + 1; t <= after.turn; t++) turns.push(t)
      const save = table.save
      worlds.set(save, after)
      if (shelf) shelves.set(save, shelf)
      const out = {
        state: save,
        shown: {
          prose: blocks.filter(b => b.kind === "prose").map(b => b.text),
          lines: blocks.filter(b => b.kind === "line").map(b => ({ who: b.by, name: b.name, text: b.text })),
          clues: told.flatMap(b => b.clues),
          answer: told.map(b => b.answer).filter(a => a !== null).join(" ") || null,
          order: blocks.map(b => ({ who: b.kind === "line" ? b.name : null, text: b.text })),
        },
        calls, shownAt: beats[0].shownAt, doneAt: beats[0].doneAt, beats, turns, trouble,
        ...(failed ? { failed } : {}),
      }
      out.codeMs = now() - entered - busy(calls)
      if (input.canned) out.lost = historyLost({ turn: input, shown: out.shown, world: after, heard: mind => after.entries.some(e => turns.includes(e.turn) && e.heard.includes(mind)) })
      return out
    },

    diff(before, after) {
      return before === null ? after : { events: after.events.slice(before.events.length) }
    },

    apply(before, diff) {
      return before === null ? diff : { ...before, events: before.events.concat(diff.events) }
    },

    move(state, placeId) {
      const w = world(state)
      if (w.here === placeId) return state
      if (w.places[placeId] === undefined) throw new Error(`there is no place called "${placeId}"`)
      const moved = { ...state, events: [...state.events, { k: "travel", to: placeId }] }
      if (shelves.has(state)) shelves.set(moved, shelves.get(state))
      return moved
    },

    around(state) {
      const w = world(state)
      return Object.values(w.people).filter(p => p.place === w.here).map(p => p.id)
    },

    exposed(state, mind, token, turns = [], own = false) {
      return had(heardBy(world(state), mind), mind, turns).some(e => (own || e.by !== mind) && holds(e.text, token))
    },

    traces(state, mind, turns) {
      return heardBy(world(state), mind).filter(e => turns.includes(e.turn)).map(e => e.text)
    },
  }
}
