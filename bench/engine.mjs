// The SNEQ engine of one version of the library, on the `Engine` interface of types.ts.
import { holds, seeded } from "./common.mjs"

const now = () => performance.timeOrigin + performance.now()
const TIMEOUT = 900_000

export function sneqEngine({ lib, provider }) {
  const { Table, replay, heardBy } = lib
  const world = state => replay(state.seed, state.events)

  /** A provider that writes down every call, with the request of the turn it belongs to. */
  const logged = (calls, beat) => async call => {
    const log = { role: call.role, as: call.as, user: call.user, startedAt: now(), endedAt: 0, apiMs: null, inputTokens: 0, outputTokens: 0, usd: null, beat: beat() }
    calls.push(log)
    try {
      const answer = await provider(call)
      const u = answer.usage
      if (u) Object.assign(log, { apiMs: u.apiMs ?? null, inputTokens: u.inputTokens, outputTokens: u.outputTokens, usd: u.usd })
      return answer
    } catch (e) {
      log.error = e.message
      throw e
    } finally { log.endedAt = now() }
  }

  return {
    async start(campaign) {
      const table = Table.create(campaign.seed, { seats: provider, random: seeded(campaign.id), timeoutMs: TIMEOUT })
      await table.open()
      return table.save
    },

    async play(state, input) {
      const text = typeof input === "string" ? input : input.say
      const calls = []
      const trouble = []
      const beats = []
      const told = []
      let beat = 0
      const table = Table.open(state, {
        seats: logged(calls, () => beat),
        random: seeded(`${state.seed.name}\n${text}`),
        timeoutMs: TIMEOUT,
        onBeat: b => { told.push(b); beats[beat].shownAt = now() },
        onTrouble: e => trouble.push(e instanceof Error ? e.message : String(e)),
      })
      const from = table.world.turn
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
      for (let t = from + 1; t <= table.world.turn; t++) turns.push(t)
      return {
        state: table.save,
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
    },

    move(state, placeId) {
      const w = world(state)
      if (w.here === placeId) return state
      if (w.places[placeId] === undefined) throw new Error(`there is no place called "${placeId}"`)
      return { ...state, events: [...state.events, { k: "travel", to: placeId }] }
    },

    exposed(state, mind, token) {
      return heardBy(world(state), mind).some(e => e.by !== mind && holds(e.text, token))
    },

    traces(state, mind, turns) {
      return heardBy(world(state), mind).filter(e => turns.includes(e.turn)).map(e => e.text)
    },
  }
}
