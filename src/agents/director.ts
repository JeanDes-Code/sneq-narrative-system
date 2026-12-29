/** The director sees everything and says nothing to the player. It returns a plan: ids, and a few lines of what happens. */

import { z } from "zod"
import type { Rules } from "../rules.js"
import type { Job } from "../seat.js"
import { heardBy, memoryLineFor, notedIn, pickFacts, recall } from "../view.js"
import { HERO, clueLives, holds, knows, present, truth, type Fact, type Id, type World } from "../world.js"
import { block, DATA, hour, join, list } from "./shared.js"

export const INTENTS = ["answers", "gives", "dodges", "refuses", "lies", "asks", "threatens", "pleads", "offers", "reacts"] as const
export type Intent = (typeof INTENTS)[number]

export const Plan = z.object({
  heard: z.enum(["story", "question-to-gm"]),
  answer: z.string().nullable(),
  seen: z.string(),
  seenBy: z.array(z.string()).nullable(),
  apart: z.string().nullable(),
  realises: z.array(z.string()),
  happens: z.array(z.string()),
  pressing: z.string().nullable(),
  shared: z.array(z.object({ who: z.string(), what: z.string() })),
  clues: z.array(z.string()),
  speakers: z.array(z.object({ who: z.string(), does: z.enum(INTENTS), gives: z.array(z.string()) })),
  dropsCheck: z.boolean(),
  check: z.object({
    tries: z.string(), why: z.string(), trait: z.string().nullable(), skill: z.string().nullable(), difficulty: z.string(), on: z.string(), wins: z.array(z.string()),
    won: z.string(), lost: z.string(), cost: z.string(), boon: z.string(), onlooker: z.string().nullable(),
  }).nullable(),
  handoff: z.object({ screen: z.string(), against: z.string().nullable(), why: z.string(), goal: z.string() }).nullable(),
  travel: z.object({ to: z.string().nullable(), somewhereNew: z.string().nullable(), then: z.string().nullable() }).nullable(),
  moves: z.array(z.object({ who: z.string(), to: z.string().nullable(), follows: z.boolean() })),
  harmed: z.array(z.object({ who: z.string(), state: z.enum(["well", "hurt", "dead"]) })),
  items: z.object({ gained: z.array(z.string()), lost: z.array(z.string()) }),
  hours: z.number(),
})
/**
 * What a plan means by a field it leaves out. Most fields of most plans say "nothing", and each costs the player time.
 * `happens` stays required: a director that may leave it out stops writing what changes.
 */
const EMPTY = {
  heard: "story", answer: null, seenBy: null, apart: null, realises: [], shared: [], pressing: null, clues: [], dropsCheck: false, check: null, handoff: null,
  travel: null, moves: [], harmed: [], items: { gained: [], lost: [] }, hours: 0,
} satisfies Omit<z.infer<typeof Plan>, "seen" | "happens" | "speakers">
const planFor = (rules: Rules) => (rules.host === undefined ? Plan : Plan.extend({ host: rules.host.fields }))
/** `host`: the fields a game added, in its own shape. */
export type Plan = z.infer<typeof Plan> & { host?: unknown }

/** The rule for `apart`, apart from the rest so that the bench can ask for that field alone. */
export const APART_RULE = `"apart": when "seenBy" leaves out somebody present, what they can see of it: one short sentence about "the stranger", with who and where, no word that was said, no reason, no guess at the subject.`

/** How many may speak: more with a seat that writes their lines together. */
export const MOST_SPEAKERS = { apart: 2, together: 4 }

export const directorSystem = (rules: Rules, most = MOST_SPEAKERS.apart): string => `You direct a tabletop role-playing story for one player. You see all of it: what is true, what is still open, and who knows what. You never speak to the player. Other people at the table play the characters and tell the scene. You decide what happens, and hand them a plan. Leave out each empty field you may (null, [], 0, false), and "heard" when "story".

THE PLAYER
- The player decides what the hero says, thinks and does. Never add to it, spend their things, or make them leave. What they try happens, or fails for a reason in the world.
- "heard" is "question-to-gm" only when the player speaks to you out of the story, about the rules or the situation. Then "answer" is one or two sentences that hold nothing the hero does not know, and the rest of the plan is empty.
- "seen": the act as people there see and hear it, about "the stranger", in one or two sentences, with spoken words quoted as the player wrote them. Leave out thoughts, plans and what is done unseen. "seenBy": only when this act itself cannot be seen or heard by everyone present, such as a whisper: the ids of those who can. Judge each act alone: words said aloud are for everyone present, also when meant for one person and right after a whisper.
- ${APART_RULE}
- "realises": facts, by id, that the player's own words now say outright and that a found clue bears out.
- What the player says about their own act, their own things or their own past stands, unless it contradicts what is known. Never overrule a harmless detail to make a joke or a difficulty.
- "shared": when the player's words say that the hero and a person here already have something between them (an agreed sign, a promise, a past), [{"who", "what"}], "what" one short sentence about "the stranger" and that person. Only what the words say; leave out what contradicts what is known. It makes nobody warmer and wins nothing they keep back.
- A vague act gets a small, honest result, not an act you chose for them.

WHAT HAPPENS
- "happens": up to 3 short plain sentences on what the hero can see change in the world because of this. Facts for the narrator, no style. Leave it empty when talk is all there is and nothing else moved. Never put there what somebody says, a clue, a look at what a thing means, or anything the hero could not see. What <shown-now> holds is told already: do not repeat it.
- "pressing": what runs down, comes closer, falls due or is counted goes on by itself when time passes: one short sentence on its new state, in sight of the hero. <pressing> is where it stood: move on from there, never back. Leave it out when it has not moved. "over" once it was dealt with or came to pass, and "happens" says what came of it. A story has at least one: when nothing presses in a scene that has gone on, start one from what is there, a wish, a fear, a date, a power's scheme, a thing that wears out; no new person or secret. It bears on what the player already does and never takes the scene from them; a tender or quiet moment may leave it alone. It decides no open question.
- Only the people, landmarks and places listed exist. The dead do nothing.
- "clues": ids of clues marked free that this act would find, because the hero looks at, searches or handles that very thing. A clue marked check is won by a check only.
- "items": what the hero takes, gets, gives away, spends or loses by this act itself, not by a result still to come. "lost" uses the words of "Carries".
- "hours": how much time the act takes. 0 for talk and small acts, 1 to 12 for work, a wait, a rest or a way.

PEOPLE
${most === MOST_SPEAKERS.apart ? `- "speakers": who answers or reacts out loud or in plain sight, ${most} at most, in order. Often one. Nobody when nobody would.` : `- "speakers": who answers or reacts out loud or in plain sight, ${most} at most: the one spoken to first, then those who hear it and would not keep quiet. In company that is most of the time 2 or 3; a whisper or a word alone has one. Nobody when nobody would.`}
- "does" is what they do about it. "gives" is the facts, by id, that they hand over now. A person gives only what they know.
- What a person keeps back comes out in ${rules.trustOpens === false ? "one way only: a check won against them. Otherwise" : "two ways only: a check won against them, or a person who is warm or loyal to the hero and has a reason to say it now. Otherwise"} they dodge, refuse or lie.
- A question put to somebody gets its answer in this turn, from the one asked: they are in "speakers".
- What a person keeps back is that one thing. A question near it gets "answers": something true that stops short of it. "dodges", "refuses" and "lies" are only for what that very person keeps back, the thing itself, or for a reason the story shows. Somebody with nothing to hide about a question answers it.
- When the player gets wrong something that was said or done in front of a person, that person puts it right.
- "moves": people who leave or come along because the story says so. "to" is a place id, or null for nowhere known. "harmed": people whose state changes in plain sight.

OPEN QUESTIONS
- What is open is not decided. Do not act as if one option were true. It becomes true when the hero learns it through a clue, a check or a person, and the option you give then is final. Prefer the one that makes most of what the player did.

CHECKS
- Ask for one when the result is uncertain and failure is interesting. What simply works needs none, and so does looking.
- A threat or a trick to get what someone keeps back is always a check.
- With a check, "happens" and "speakers" stop before the result.
- "tries": the act, starting with a verb. "why": what the hero can see that makes it uncertain. "on": the landmark, person or place it is aimed at. "wins": ids of the facts and clues a success earns, often one. On a person, a fact that person has. On a landmark, a clue there, and the fact itself when the act lays it bare and a clue there fits it.
- "won", "lost", "cost", "boon": one sentence each, written now, on what a success, a failure, an added price and an added gift look like. None tells a secret: say "he gives up what he hides", not what it is. A failure never shuts the last way to the truth.
- "onlooker": the id of somebody else here who would speak up when they see the result, such as an aunt when the crate opens.
- <open-check> is a check that waits for its roll. It stays while the player talks or looks, and you ask no other. "dropsCheck" is true when they give that act up.
- Difficulties: ${rules.difficulties.join(", ")}. "trait" is ${rules.traits.length === 0 ? "null" : `one of ${rules.traits.join(", ")}`}. "skill" is one of the hero's skills, or null.

SCREENS
${rules.screens.length === 0 ? '- There are none here.' : `- Some moments are played on a screen of their own. "handoff" opens one and the plan stops there, before anything is decided. ${rules.screens.map(s => `"${s.id}": ${s.when}`).join(" ")}\n- "against" is a person's id, or null. "why" and "goal": one short line each, with no secret.`}

LEAVING
${rules.travels === false ? '- There is no "travel" here.' : `- "travel" only when the player's words say the hero goes. "to" is the id of a known place. For anywhere else, "to" is null and "somewhereNew" says in a few words where, in the player's terms.
- "seen" is then the leaving, as the people left behind see it. "then": what the player's words have the hero say or do once there, written like "seen", or null. "speakers" are then the people at the other end who answer it, by their id in <elsewhere>, or those who came along. When the player asks somebody there something, they answer.`}

${rules.host === undefined ? "" : `THIS GAME\n"host" holds what this game asks for besides.\n${rules.host.rules}\n\n`}Check, handoff and travel exclude each other. Write in the language of the story, ids as they are.
${DATA}`

/** Characters of older lines in the director's prompt, about 1750 tokens. */
const SO_FAR = 7000
/** Characters of the other true facts, and how many of the newest are among them. */
const TRUE = 4000
const NEWEST = 4

/**
 * The true facts of this moment. Always: what was written and bears on who and what is here, what somebody here keeps
 * back, and what a clue here or the open check can lay bare. The rest is searched, so that a long campaign still fits.
 */
export function relevantFacts(w: World, cue: string, recalled: ReadonlySet<number> = new Set()): Fact[] {
  const here = new Set<Id>([w.here, ...w.places[w.here]!.landmarks.map(l => l.id), ...present(w).map(p => p.id)])
  const needed = new Set<Id>([
    ...present(w).flatMap(p => Object.keys(p.covers)),
    ...Object.values(w.clues).filter(c => here.has(c.at) && clueLives(w, c)).flatMap(c => c.fits),
    ...(w.pending?.kind === "check" ? w.pending.wins : []),
  ])
  const bears = (f: Fact): boolean => f.about.some(a => here.has(a) || holds(cue, w.people[a]?.name ?? w.places[a]?.name ?? ""))
    || present(w).some(p => knows(w, p.id, f.id))
  const facts = Object.values(w.facts).filter(f => truth(w, f.id) === "true")
  return pickFacts(facts, cue, f => needed.has(f.id) || (notedIn(f) === null && bears(f)), recalled, TRUE, NEWEST)
}

export function directorPrompt(w: World, text: string, more = ""): string {
  const place = w.places[w.here]!
  const here = present(w)
  const spots = [place.id, ...place.landmarks.map(l => l.id), ...here.map(p => p.id)]
  const open = Object.values(w.questions).filter(q => q.settled === null)
  const hero = w.hero
  const soFar = recall(heardBy(w, HERO), text, 14, SO_FAR, here.map(p => p.id), e => memoryLineFor(w, e).length)
  const facts = relevantFacts(w, text, new Set(soFar.map(e => e.turn)))
  // A person's ids are listed for what the prompt shows: the rest would grow without end.
  const shown = new Set(facts.map(f => f.id))
  return join([
    `<language>${w.language}</language>`,
    ...block("hero", [`${hero.name}. ${hero.look}`, `Past: ${hero.past}`, `Skills: ${hero.skills.join(", ") || "none"}. Carries: ${hero.items.join(", ") || "nothing"}.`]),
    ...block("place", [`${place.id}: ${place.name}. ${place.look}`, ...place.landmarks.map(l => `- ${l.id}: ${l.name}. ${l.look}`), hour(w)]),
    ...block("people", here.map(p => {
      const known = Object.keys(w.knows[p.id] ?? {}).filter(f => shown.has(f))
      const kept = Object.keys(p.covers).filter(f => !knows(w, HERO, f))
      return `${p.id}: ${p.name}, ${p.called}. ${p.stance}, ${p.state}${p.follows ? ", goes with the hero" : ""}. Wants: ${p.wants} Fears: ${p.fears} Knows: ${known.join(", ") || "nothing listed"}.${kept.length === 0 ? "" : ` Keeps back: ${kept.join(", ")}.`}`
    })),
    ...list("true", facts.map(f => `${f.id}: ${f.text} (${knows(w, HERO, f.id) ? "the hero knows" : "the hero does not know"})`)),
    ...block("open", open.map(q => `${q.asks}\n${q.options.filter(o => truth(w, o.fact) === "open").map(o => `  - ${o.fact}: ${w.facts[o.fact]!.text}${o.insiders.length === 0 ? "" : ` (known then to ${o.insiders.join(", ")})`}`).join("\n")}`)),
    ...list("clues", Object.values(w.clues).filter(c => spots.includes(c.at) && clueLives(w, c)).map(c => `${c.id}, on ${c.at}, ${c.free ? "free" : "check"}: ${c.text} Fits: ${c.fits.join(", ")}.`)),
    ...list("known-places", Object.values(w.places).filter(p => p.id !== w.here && p.visited).map(p => `${p.id}: ${p.name}`)),
    ...list("elsewhere", Object.values(w.people).filter(p => p.place !== w.here && p.state !== "gone").slice(-20).map(p => `${p.id}: ${p.name}, ${p.state}, at ${p.place ?? "nowhere known"}`)),
    ...list("powers", Object.values(w.factions).map(f => `${f.name}: ${f.wants} ${f.scheme.at} of ${f.scheme.steps.length} steps taken.`)),
    ...list("talk-here", w.rumours.filter(r => r.place === w.here && r.arrives <= w.time).slice(-5).map(r => r.text)),
    ...block("pressing", place.pressing === undefined ? [] : [place.pressing]),
    ...list("shown-now", w.due.filter(d => d.place === w.here).map(d => d.text)),
    ...block("so-far", soFar.map(e => memoryLineFor(w, e))),
    ...(w.pending?.kind === "check" ? block("open-check", [`${w.pending.tries}. ${w.pending.why}`]) : []),
    ...(more === "" ? [] : [more]),
    `<player>\n${text}\n</player>`,
    "Write the plan.",
  ])
}

export const directorJob = (w: World, text: string, rules: Rules, check: (p: Plan) => string[], most?: number): Job<Plan> =>
  ({ role: "director", as: null, system: directorSystem(rules, most), user: directorPrompt(w, text, rules.host?.shows?.(w)), schema: planFor(rules), empty: EMPTY, check })
