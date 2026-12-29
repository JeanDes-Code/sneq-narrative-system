// The seats of a turn whose history is written in the campaign. Each answer is built from the schema the engine sends,
// so that a version that adds a field still gets an answer it takes.

/** The emptiest answer a JSON schema takes. */
export function blank(schema, root = schema) {
  if (schema.$ref) return blank(schema.$ref.split("/").slice(1).reduce((s, key) => s[key], root), root)
  if ("const" in schema) return schema.const
  if (schema.enum) return schema.enum[0]
  const any = schema.anyOf ?? schema.oneOf
  if (any) return any.some(s => s.type === "null") ? null : blank(any[0], root)
  const type = Array.isArray(schema.type) ? (schema.type.includes("null") ? "null" : schema.type[0]) : schema.type
  if (type === "object") return Object.fromEntries(Object.entries(schema.properties ?? {}).map(([k, s]) => [k, blank(s, root)]))
  return { array: [], string: "", number: 0, integer: 0, boolean: false }[type] ?? null
}

/** `value` cut to the shape of the schema: what the schema does not have is left out, what `value` lacks is blank. */
export function fit(schema, value, root = schema) {
  if (schema.$ref) return fit(schema.$ref.split("/").slice(1).reduce((s, key) => s[key], root), value, root)
  if (value === undefined) return blank(schema, root)
  if (value === null || typeof value !== "object") return value
  const wanted = Array.isArray(value) ? "array" : "object"
  const s = (schema.anyOf ?? schema.oneOf)?.find(x => x.type === wanted || x.$ref) ?? schema
  if (s.$ref) return fit(s, value, root)
  if (Array.isArray(value)) return s.items ? value.map(v => fit(s.items, v, root)) : value
  return s.properties ? Object.fromEntries(Object.entries(s.properties).map(([k, p]) => [k, fit(p, value[k], root)])) : value
}

/** The blank answer, with those of `values` set that the schema has. A function gets the schema of its field. */
function fill(schema, values) {
  const object = (schema.anyOf ?? schema.oneOf)?.find(s => s.type === "object") ?? schema
  const out = blank(object)
  for (const [key, value] of Object.entries(values)) {
    const field = object.properties?.[key]
    if (field !== undefined && value !== undefined) out[key] = typeof value === "function" ? value(field) : value
  }
  return out
}

const each = items => schema => items.map(values => fill(schema.items, values))

/**
 * The chronicler's seat filled by an answer that was kept from an earlier call. When the engine refuses it and asks
 * again, what its problems name is left out: a claim by somebody who is not here, an item the hero does not carry.
 */
export function keptSeats(value) {
  return async call => {
    let answer = call.role === "chronicler" && value !== undefined ? fit(call.schema, value) : blank(call.schema)
    const check = call.user.split("\n\n<check>\n")[1]
    if (check !== undefined && value !== undefined) {
      const named = pattern => new Set([...check.matchAll(pattern)].map(m => m[1]))
      const nobody = named(/^- "(.*)" is nobody here who could claim something$/gm)
      const not = named(/^- the hero does not carry "(.*)"$/gm)
      answer = { ...answer, claims: (answer.claims ?? []).filter(c => !nobody.has(c.by)), lost: (answer.lost ?? []).filter(i => !not.has(i)) }
    }
    return { value: answer, usage: { model: "kept", inputTokens: 0, outputTokens: 0, usd: 0, apiMs: 0 } }
  }
}

/**
 * A provider for one written turn. `turn`: null for the opening scene. `here`: where the hero is before it. `memory`: the
 * provider of every seat that the file does not speak for (the warden never finds a leak), or null for blank answers.
 */
export function cannedSeats({ turn, here, memory, apart }) {
  const canned = turn?.canned ?? { seenBy: null, prose: "The story begins.", lines: [] }
  const waiting = [...canned.lines]
  let spoken = 0
  const travels = turn?.go !== undefined && turn.go !== here
  const answers = {
    // The plan and the scene at once. A journey has no scene of its own here either: the engine asks for it.
    solo: s => {
      spoken = canned.lines.length
      const scene = travels ? [] : [{ prose: canned.prose }, ...waiting.splice(0).map(l => ({ who: l.who, says: l.text }))]
      return { ...answers.director(s), ...(travels ? {} : { speakers: [] }), blocks: scene }
    },
    director: s => fill(s, {
      seenBy: canned.seenBy,
      // Asked of the director's model beforehand (apart.mjs).
      apart,
      seen: turn?.say,
      // The prose is what there was to see. A whisper or a way out leaves nothing for the whole room.
      happens: canned.seenBy === null && !travels ? [canned.prose] : [],
      speakers: each(canned.lines.map(l => ({ who: l.who }))),
      moves: each(canned.moves ?? []),
      items: canned.items && (f => fill(f, canned.items)),
      travel: travels ? f => fill(f, { to: turn.go }) : null,
    }),
    actor: (s, call) => {
      const i = waiting.findIndex(l => l.who === call.as)
      if (i < 0) return fill(s, { says: null, does: "waits" })
      spoken++
      return fill(s, { says: waiting.splice(i, 1)[0].text, does: null })
    },
    // The written lines of those who were asked together, in the order they are written.
    cast: (s, call) => {
      const asked = [...call.user.matchAll(/^<speaker id="([^"]+)">$/gm)].map(m => m[1])
      const mine = waiting.filter(l => asked.includes(l.who))
      for (const l of mine) waiting.splice(waiting.indexOf(l), 1)
      spoken += mine.length
      return fit(s, { blocks: [{ prose: canned.prose, who: null, says: null }, ...mine.map(l => ({ prose: null, who: l.who, says: l.text }))] })
    },
    narrator: s => fill(s, { blocks: each([{ prose: canned.prose, line: null }, ...Array.from({ length: spoken }, (_, i) => ({ prose: null, line: i + 1 }))]) }),
    warden: s => blank(s),
  }
  return async call => {
    const answer = answers[call.role]
    if (answer === undefined && memory !== null) return memory(call)
    return { value: answer ? answer(call.schema, call) : blank(call.schema), usage: { model: "canned", inputTokens: 0, outputTokens: 0, usd: 0, apiMs: 0 } }
  }
}

/** What of a written turn the engine did not keep. `world`: after the turn. `heard(mind)`: whether it got something of the turn. */
export function historyLost({ turn, shown, world, heard }) {
  const { canned, go } = turn
  const lost = []
  if (go !== undefined && world.here !== go) lost.push(`travel to ${go}`)
  if (!shown.prose.includes(canned.prose)) lost.push("prose")
  for (const l of canned.lines) if (!shown.lines.some(x => x.who === l.who && x.text === l.text)) lost.push(`line of ${l.who}`)
  for (const m of canned.moves ?? []) {
    const p = world.people[m.who]
    if (!p || p.follows !== m.follows || p.place !== (m.follows ? world.here : m.to)) lost.push(`move of ${m.who}`)
  }
  for (const item of canned.items?.gained ?? []) if (!world.hero.items.includes(item)) lost.push(`gained ${item}`)
  for (const item of canned.items?.lost ?? []) if (world.hero.items.includes(item) && !canned.items.gained.includes(item)) lost.push(`lost ${item}`)
  for (const mind of canned.seenBy ?? []) if (!heard(mind)) lost.push(`${mind} did not get the turn`)
  return lost
}
