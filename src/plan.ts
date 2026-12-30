/** What the director may ask for. Code reads the plan before anybody acts on it: ids exist, and secrets are earned. */

import { MOST_SPEAKERS, type Plan } from "./agents/director.js"
import { plainLeaks, hiddenFacts } from "./agents/warden.js"
import type { Rules } from "./rules.js"
import { factsOf, keptBack } from "./view.js"
import { HERO, away, clueLives, holds, knows, present, questionOf, truth, type Clue, type Id, type World } from "./world.js"

const same = (a: string, b: string): boolean => a.trim().toLowerCase() === b.trim().toLowerCase()

/** Models write a name where an id belongs. When the name is plain, it is read as the id. */
export function idOf(w: World, raw: string): Id {
  if (raw in w.facts || raw in w.clues || raw in w.people || raw in w.places || raw in w.factions || raw === HERO) return raw
  const people = Object.values(w.people).filter(p => same(p.name, raw) || same(p.called, raw) || same(p.id, raw))
  const spots = Object.values(w.places).flatMap(p => [p, ...(p.id === w.here ? p.landmarks : [])]).filter(p => same(p.name, raw) || same(p.id, raw))
  const hits = [...people, ...spots]
  return hits.length === 1 ? hits[0]!.id : raw
}

/** Words on the way to a place, before its name. */
const TOWARDS = /^(?:(?:go|back|on|up|down|over|out|along|to|towards?|into|at|by|the|a|an|vers|jusqu['’]?|à|au|aux|en|la|le|les)\s+|(?:l|jusqu)['’]\s*)+/iu

/**
 * The place that these words name, and nothing beside it. The writers are only told of the places that the hero has seen:
 * for another one they ask for a new place, which would be a second one of the same name, with a second one of everybody.
 */
function placeNamed(w: World, words: string): Id | null {
  const bare = (s: string): string => s.split(/[,;(]/)[0]!.trim().replace(TOWARDS, "").replace(/[\s.!]+$/, "")
  const hits = Object.values(w.places).filter(p => bare(words) !== "" && same(bare(p.name), bare(words)))
  return hits.length === 1 ? hits[0]!.id : null
}

export function withIds(w: World, plan: Plan): Plan {
  const id = (s: string) => idOf(w, s)
  return {
    ...plan,
    seenBy: plan.seenBy?.map(id) ?? null, realises: plan.realises.map(id), clues: plan.clues.map(id),
    speakers: plan.speakers.map(s => ({ ...s, who: id(s.who), gives: s.gives.map(id) })),
    shared: plan.shared.map(s => ({ ...s, who: id(s.who) })),
    check: plan.check && { ...plan.check, on: id(plan.check.on), wins: plan.check.wins.map(id), onlooker: plan.check.onlooker && id(plan.check.onlooker) },
    handoff: plan.handoff && { ...plan.handoff, against: plan.handoff.against && id(plan.handoff.against) },
    travel: plan.travel && { ...plan.travel, to: plan.travel.to ? id(plan.travel.to) : placeNamed(w, plan.travel.somewhereNew ?? "") },
    moves: plan.moves.map(m => ({ ...m, who: id(m.who), to: m.to && id(m.to) })),
    harmed: plan.harmed.map(h => ({ ...h, who: id(h.who) })),
  }
}

export const spotsHere = (w: World): Id[] => [w.here, ...w.places[w.here]!.landmarks.map(l => l.id), ...present(w).map(p => p.id)]
const clueHere = (w: World, id: Id): Clue | undefined => {
  const c = w.clues[id]
  return c !== undefined && spotsHere(w).includes(c.at) && clueLives(w, c) ? c : undefined
}

/** Somebody has this to give: they know it, or they are in on an option that may still come true. */
export const canGive = (w: World, who: Id, fact: Id): boolean =>
  truth(w, fact) !== "false" && (knows(w, who, fact) || (questionOf(w, fact)?.options.some(o => o.fact === fact && o.insiders.includes(who)) ?? false))

/** The thing itself can be laid bare where there is a clue to it, such as a boy in the crate that has air holes. */
const showsAt = (w: World, spot: Id, fact: Id): boolean =>
  truth(w, fact) !== "false" && Object.values(w.clues).some(c => c.at === spot && c.fits.includes(fact) && (c.found || clueLives(w, c)))

/** Those a fact would bring into sight, and has not yet. */
export const unseen = (w: World, fact: Id): Id[] => (w.facts[fact]?.brings ?? []).filter(p => w.people[p]?.place === null && w.people[p].state !== "gone")

/** What the hero has learned in play that could make a second try different. */
export const learned = (w: World): number => Object.keys(w.knows[HERO] ?? {}).filter(f => !/^turn\d/.test(f)).length

/** Why they will not say it for the asking, or null. */
function heldBack(w: World, who: Id, fact: Id, trustOpens: boolean): string | null {
  const p = w.people[who]!
  if (!(fact in p.covers) || knows(w, HERO, fact) || (trustOpens && (p.stance === "warm" || p.stance === "loyal"))) return null
  return `${who} keeps "${fact}" back and is ${p.stance} to the hero: it takes a check on ${who} that wins it`
}

const isEmpty = (p: Plan): boolean => p.happens.length + p.clues.length + p.speakers.length + p.moves.length + p.harmed.length + p.realises.length + p.items.gained.length + p.items.lost.length + p.shared.length === 0 && p.pressing === null
  && p.check === null && p.handoff === null && p.travel === null

/** Takes out of a plan what cannot be, and says why. The rest of the plan stands. `most`: how many may speak. */
export function vet(w: World, raw: Plan, rules: Rules, most: number = MOST_SPEAKERS.apart): { plan: Plan; problems: string[] } {
  const problems: string[] = []
  const no = (why: string): false => { problems.push(why); return false }
  const read = withIds(w, raw)
  const here = new Set(present(w).map(p => p.id))
  const hidden = hiddenFacts(w)
  const clean = (lines: string[], what: string): string[] => {
    const bad = plainLeaks(lines, hidden)
    for (const i of bad) problems.push(`"${what}" gives a secret away: "${lines[i]}"`)
    return lines.filter((l, i) => !bad.includes(i) && l.trim() !== "")
  }
  const line = (s: string, what: string): string => clean([s], what)[0] ?? ""

  if (read.heard === "question-to-gm") {
    if (read.answer === null) problems.push('a question to you needs an "answer"')
    if (!isEmpty(read)) problems.push("a question to you changes nothing: leave the rest of the plan empty")
    return {
      problems, plan: {
        ...read, answer: read.answer === null ? null : line(read.answer, "answer") || null, seen: "", seenBy: null, apart: null, realises: [], happens: [], clues: [], speakers: [], shared: [], pressing: null, dropsCheck: false,
        check: null, handoff: null, travel: null, moves: [], harmed: [], items: { gained: [], lost: [] }, hours: 0,
      },
    }
  }

  // One option of a question at most comes true in a turn.
  const settling = new Map<Id, Id>()
  const agrees = (fact: Id): boolean => {
    const q = questionOf(w, fact)
    if (q === undefined || q.settled !== null) return true
    const first = settling.get(q.id) ?? fact
    settling.set(q.id, first)
    return first === fact || no(`"${first}" and "${fact}" cannot both be true`)
  }

  const clues = [...new Set(read.clues)].filter(id => {
    const c = clueHere(w, id)
    if (c === undefined) return no(`no clue "${id}" can be found here now`)
    return c.free || no(`clue "${id}" takes a check`)
  })
  const realises = read.realises.filter(f => {
    if (w.facts[f] === undefined || truth(w, f) === "false") return no(`"${f}" is no fact that can be true`)
    const borne = Object.values(w.clues).some(c => (c.found || clues.includes(c.id)) && c.fits.includes(f))
    return (borne || no(`no clue the hero has found bears out "${f}"`)) && agrees(f)
  })
  const turnsOn = [read.handoff && "handoff", read.check && "check", read.travel && "travel"].filter(x => x !== null)
  if (turnsOn.length > 1) problems.push(`only one of ${turnsOn.join(", ")} can follow`)

  let handoff = read.handoff
  if (handoff !== null && !rules.screens.some(s => s.id === handoff!.screen)) { no(`there is no screen "${handoff.screen}"`); handoff = null }
  if (handoff !== null && handoff.against !== null && !here.has(handoff.against)) { no(`"${handoff.against}" is not here`); handoff = null }
  if (handoff !== null) handoff = { ...handoff, why: line(handoff.why, "why"), goal: line(handoff.goal, "goal") }

  let check = handoff === null ? read.check : null
  if (check !== null && w.pending?.kind === "check" && !read.dropsCheck) { no('a check is open: ask no other, or set "dropsCheck"'); check = null }
  if (check !== null && !spotsHere(w).includes(check.on)) { no(`the check is on "${check.on}", which is not here`); check = null }
  if (check !== null && w.failed.some(f => f.on === check!.on && f.skill === check!.skill && f.learned >= learned(w))) {
    no("that was tried and failed, and the hero has learned nothing since: ask no check, and let it not work")
    check = null
  }
  if (check !== null) {
    const on = check.on
    const wins = check.wins.filter(id => {
      if (w.clues[id] !== undefined) return clueHere(w, id) !== undefined || no(`no clue "${id}" can be found here now`)
      if (w.facts[id] === undefined) return no(`the check wins "${id}", which is neither a fact nor a clue`)
      if (knows(w, HERO, id) && unseen(w, id).length === 0) return no(`the hero knows "${id}" already`)
      return ((here.has(on) ? canGive(w, on, id) : showsAt(w, on, id)) && agrees(id)) || no(`"${id}" cannot be won from "${on}"`)
    })
    if (check.onlooker !== null && (check.onlooker === on || !here.has(check.onlooker))) { no(`"${check.onlooker}" is not somebody else here who could speak up`); check = { ...check, onlooker: null } }
    const difficulty = rules.difficulties.includes(check.difficulty) ? check.difficulty : rules.difficulties[0]
    check = {
      ...check, wins, difficulty, trait: rules.traits.find(t => check!.trait !== null && same(t, check!.trait)) ?? rules.traits[0] ?? null, tries: line(check.tries, "tries"), why: line(check.why, "why"),
      won: line(check.won, "won"), lost: line(check.lost, "lost"), cost: line(check.cost, "cost"), boon: line(check.boon, "boon"),
    }
  }

  let travel = handoff === null && check === null ? read.travel : null
  if (travel !== null && rules.travels === false) { no('"travel" is always null in this game'); travel = null }
  if (travel !== null && travel.to !== null && (w.places[travel.to] === undefined || travel.to === w.here)) {
    no(travel.to === w.here ? "the hero is there already" : `there is no place "${travel.to}": use "somewhereNew"`)
    travel = null
  }
  if (travel !== null && travel.to === null && !travel.somewhereNew?.trim()) { no('a journey needs "to" or "somewhereNew"'); travel = null }

  // Somebody who walked out can walk in: they are moved, speak and see in the same turn.
  const arriving = new Set(away(w).map(p => p.id).filter(id => read.moves.some(m => m.who === id && (m.follows || m.to === w.here))))
  if (read.speakers.length > most) problems.push(`${most} speakers at most`)
  // After a journey it is the people of the other end who speak, and those who came along.
  const to = travel?.to ?? null
  const speaks = (who: Id): boolean => (travel === null ? here.has(who) || arriving.has(who) : w.people[who]?.follows === true || (to !== null && present(w, to).some(p => p.id === who)))
  const speakers = read.speakers.slice(0, most).filter(s => speaks(s.who) || no(`"${s.who}" is not there to speak`)).map(s => {
    const gives = s.gives.filter(f => {
      if (w.facts[f] === undefined || !canGive(w, s.who, f)) return no(`${s.who} does not know "${f}"`)
      const held = heldBack(w, s.who, f, rules.trustOpens !== false)
      return held === null ? agrees(f) : no(held)
    })
    return { ...s, gives, does: s.does === "gives" && gives.length === 0 ? ("dodges" as const) : gives.length > 0 ? ("gives" as const) : s.does }
  })
  const about = (who: Id): boolean => here.has(who) || arriving.has(who) || no(`"${who}" is not here`)
  // What the player says they already have between them: it goes to that person, and can give them nothing they may not have.
  const shared = read.shared.slice(0, 2).filter(s => {
    if (!about(s.who) || clean([s.what], "shared").length === 0) return false
    const has = new Set(factsOf(w, s.who).map(f => f.id).filter(f => !keptBack(w, w.people[s.who]!).includes(f)))
    return Object.values(w.facts).every(f => has.has(f.id) || ![f.text, ...f.tells].some(t => holds(s.what, t))) || no(`"shared" says what ${s.who} can not know: "${s.what}"`)
  })
  const seenBy = read.seenBy === null ? null : read.seenBy.filter(id => id !== HERO && about(id))
  return {
    problems,
    plan: {
      ...read, answer: null, seenBy, realises, clues, speakers, shared,
      // Where somebody goes to, nothing is in sight yet.
      pressing: travel === null ? line(read.pressing ?? "", "pressing") || null : null, handoff, check, travel,
      happens: clean(read.happens.slice(0, 3), "happens"),
      moves: read.moves.filter(m => about(m.who) && (m.to === null || w.places[m.to] !== undefined || no(`there is no place "${m.to}"`))),
      harmed: read.harmed.filter(h => about(h.who)),
      items: {
        gained: clean(read.items.gained, "items"),
        lost: read.items.lost.filter(i => w.hero.items.includes(i) || no(`the hero does not carry "${i}"`)),
      },
      hours: Number.isFinite(read.hours) ? Math.min(48, Math.max(0, read.hours)) : 0,
    },
  }
}
