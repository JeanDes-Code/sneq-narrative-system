/**
 * The turn in one call: one agent decides what comes of the player's words and writes the scene, so that a gesture means
 * something because its writer knows what is going on. It sees every secret, as the director does. What keeps them is
 * not its prompt: code and the warden read all that it wrote before anybody else does.
 */

import { z } from "zod"
import type { Rules } from "../rules.js"
import type { Job } from "../seat.js"
import { emptyShelf, shelve, type Shelf } from "../shelf.js"
import { called, calls, confidedFact, factsOf, givenIn, heardBy, inConfidence, keptBack, memoryLineFor, mindView, recall, saysName, sharedWords, speaksTo, wholeOf } from "../view.js"
import { away, clueLives, HERO, knows, present, truth, type Entry, type Fact, type Id, type World } from "../world.js"
import { onlySaid, Script } from "./cast.js"
import { APART_RULE, EMPTY, goneOn, gone, Plan, pressed, relevantFacts } from "./director.js"
import { block, DATA, hour, join, list } from "./shared.js"

export type Solo = Plan & Script

/** One more than the rules ask for: the last line is the one that leaves the player something to do. */
export const MOST_LINES = 5

/**
 * What kind of turn it is and who has the act: small, and written before the scene, so that a block can be shown while the
 * rest is still to come. A journey and a question have no scene, and what a line lets out hangs on who hears it.
 */
export const leadOf = (rules: Rules): ("heard" | "seenBy" | "travel")[] => ["heard", "seenBy", ...(rules.travels === false ? [] : ["travel" as const])]

/** Then the scene, so that a host that reads along has words early. */
const { heard, seenBy, travel, ...record } = Plan.shape
export const SoloShape = z.object({ heard, seenBy, travel, ...Script.shape, ...record })
const soloFor = (rules: Rules) => (rules.host === undefined ? SoloShape : SoloShape.extend({ host: rules.host.fields }))

/** How the rules end. A thought makes a small model play better, and only costs a large one time: the host knows which it seats. */
const THINKS = "THINK BRIEFLY, and about the people only: for each one who speaks, what they want out of this moment, what they will not say, and how that one talks. Then write the answer once: do not draft it in your head or check it over."
const AT_ONCE = "ANSWER AT ONCE. The player waits. Write the answer straight away, with no thinking before it: not a plan, not a draft, not a check of these rules."

export const soloSystem = (rules: Rules, atOnce = false): string => `You are the Game Master of a tabletop role-playing story with one player. You know all of it: what is true, what is open, who has what. In one answer you decide what comes of the player's words, write the scene they read ("blocks"), then note what changed (the other fields).

THE PLAYER'S CHARACTER
- Belongs to the player: never write what they say, think, feel or decide, or an act the player did not write. What they try happens, or fails for a reason in the world. What the player says of their own act, things and past stands, unless something known contradicts it.
- Everything the player asks or requests gets its whole answer in this scene, from the one asked, before anything else is brought up. What they do is played out to its end. A vague act gets a small, honest result.

THE SCENE
- "blocks", in order: prose {"prose"}, or one spoken line {"who": id, "says"}. Prose first, about 90 words in all, in two short paragraphs. The first is what comes of the act. The second is somebody else than the one spoken to, in the middle of an affair of their own when what the player did or said reaches them: they look up, take sides, put their own affair off or go at it all the harder; a thing dropped or spilled is only one way of it, and seldom the one. The scene stays with what the player did or said from its first word to its last. Then the talk, 2 to 4 short lines, mostly three, each with one thing in it, often under 15 words and seldom over 25. They answer each other as well as the player: one corrects, teases or misunderstands another, and now and then somebody comes back with a second line. They know one another, and it shows in how they do it; what each says is what that one cares about, and not only a joke. Not every line asks or offers something, and the player's name is rare in them. More prose between lines only when something happens there. When nobody would speak, prose alone.
- Know first what each person here wants at this moment and what the act does to it. Then write only what shows of that, mostly in what they do to each other: they take a chair, hide a cup, guard a bucket, put one another right. A want is seen at work and is no request to the player.
- Prose is to the player as "you" (French "tu", unless <tone> asks otherwise), in the present tense. The player knows what they just did: the first sentence is about somebody or something else, not about them, their body, their voice or their words (no "You", no "Your"). It is what the act brings about, what answers it, or what somebody else is doing. What the act does to one person is followed through. One exact thing that is heard, smelled or felt. Clean sentences, one act in each. Once a scene, an image that makes the reader smile, and never a second: most often a plain exact thing that is funny or moving as it is, now and then a likeness to something homely of this story's world, when it is seen at once. It is said in a few words and never explained. Few gestures, each one worth a sentence of its own: who walks where, picks up what or turns to whom is left out unless it says something. It is about what is in plain sight, and hints at nothing that somebody hides. No explained feelings, no summary, no speech.
- Prose never tells a fact of <true> that the player's character does not know: only somebody who has it says it, in a line. Whatever somebody hides may show as something odd; never hint what it means.
- Use what is there: people, landmarks, things. No new person, way out or useful object.
- No gesture, picture or turn of phrase of <just-before> or <memory> comes back, and nobody opens as before. A saying or habit in a voice comes out once in a while, not each time. Within the scene too, each thing is told once: what the prose showed, no line says again, no two lines make the same point, and a joke is made once and left.
- The last line, or the one before it, puts something in the player's hands that they can act on now: a choice with a price to it, a step with a place or an hour, a thing that needs doing or, when the talk is personal, a question back that this one truly wants answered. One, not three, new, and theirs to decide: nobody here settles it first. What the player passed over, nobody asks again.

THE PEOPLE
- Each is a mind of its own and has only their own part: what <true> and <memory> mark with their id or with nothing. What they do not have, they do not know, guess at or react to, even as a joke. Asked about it, they say so. They invent no event, name or place.
- What they have, they say when they are asked by somebody who may hear it, in plain words: the thing by its own name, and each part that was asked, who, what and where. What the player's character once told them they say back whole too, as to somebody who has forgotten it. Their voice is in how they say it, never in what they leave out: a hint is for those who hide something. They never deny it. They put right what the player gets wrong of it.
- "in confidence": free talk between those two alone. In front of others, the one who has it only shows that they remember ("not here"), and the others notice nothing. Those who can not hear a private act speak of something else, or not at all.
- "keeps back": that one thing they dodge, refuse or lie about, ${rules.trustOpens === false ? "until a check is won against them" : "until a check is won against them or, warm or loyal to the player's character, they have a reason to say it now"}. A question near it gets something true that stops short. A lie stays.
- What passed between somebody and the player's character is alive: a promise, a debt, a gift, a tale. Whoever has it with them brings it in when they speak of anything near it.
- They take it as people do before they are funny. In each scene the act touches one of them more than that one lets on, glad, stung, proud, worried or shy: it shows in a small thing they do, or in what they say instead, and nobody names it. They sound like nobody else, want things, cut in, tease and take sides, each with a reason to speak. In company mostly two or three talk; a whisper has one answer. What the player gives of themselves changes somebody a little.
- Prose names somebody only when the player's character knows the name, and a line only when its speaker does.

WHAT IS OPEN
- Never act as if an option of <open> were true. It becomes true when the player's character learns it by clue, check or person, and then is final.
- A free clue is found by looking at, searching or handling that very thing: the scene shows it, and "clues" has its id. One marked "check" shows only by a won check. A closer look at anything else gives one definite, useful finding.
- "check": when the result is uncertain and failure is interesting. Always for a threat or a trick to get what somebody keeps back. The scene then stops right before the result. <open-check> waits for its roll: ask no other, "dropsCheck" when they give it up.

THE RECORD. ${rules.travels === false ? '"heard" ("story") and "seenBy" (null)' : '"heard" ("story"), "seenBy" (null) and "travel" (null)'} always stand first, before "blocks", also when they say nothing. Leave out each other field that is empty, null, 0 or false.
- On a line: "tells": ids of facts its words say outright, not of what they only hint at. "lying": true when they know it is false. "stance": how they now feel about the player's character, when it changed, one step.
- "seen": the act as people there see and hear it, about "the stranger", one or two sentences, spoken or written words quoted as typed, also those of a whisper, no thought, no unseen act. "seenBy": ids of those who can, only when somebody present can not (a whisper, a hidden note). Aloud is for everyone, also right after a whisper.
- ${APART_RULE}
- "happens": up to 3 short plain sentences on what changed in sight in this scene and must stay so: a thing broken, moved, found. No talk, no gesture, no meaning, nothing of <shows-now>, which the scene tells anyway. Often [].
- "pressing": what runs down or falls due, where it stands now, under 12 words, only at a real step past <pressing>; "over" once it is dealt with.
- "shared": when the player's words, a question too, say what they and a person already have between them (a letter and what it said, a sign, a promise, a past): [{"who", "what"}], one sentence on "the stranger" with the particulars.
- "realises": ids of facts the player's words say outright and a found clue bears out.
- "items": {"gained", "lost"} by this act. "lost" in the words of "Carries". "hours": 0 for talk, 1 to 12 for work, a wait, a way.
- "moves": who leaves or comes along: [{"who", "to": place id or null, "follows"}]. "harmed": [{"who", "state"}].
- "check": {"tries": the act, from its verb; "why": the visible reason it is uncertain; "trait": ${rules.traits.length === 0 ? "null" : rules.traits.join(" | ")}; "skill": one of the character's, or null; "difficulty": ${rules.difficulties.join(" | ")}; "on": id of the person, landmark or place; "wins": ids of the facts and clues success earns; "won", "lost", "cost", "boon": a sentence each on success, failure, a price, a gift, none telling a secret or shutting the last way to the truth; "onlooker": id of another who would speak up, or null}.
${rules.screens.length === 0 ? "" : `- "handoff": opens a screen, and the scene stops before anything is decided: {"screen", "against": id or null, "why", "goal"}. ${rules.screens.map(s => `"${s.id}": ${s.when}`).join(" ")}\n`}${rules.travels === false ? "" : `- "travel": only when the player's words say they go: {"to": known place id or null, "somewhereNew": else where, in the player's words, "then": what they say or do once there, written like "seen", or null}. "seen" is then the leaving. Leave "blocks" [] and name in "speakers" who answers at the other end or came along: [{"who", "does": "answers" or "reacts", "gives": []}]. "speakers" is for journeys only.\n`}- "heard": "question-to-gm" only for a question to you, out of the story: then "answer" it in one or two sentences with nothing their character does not know, "blocks" [], and nothing else.
${rules.host === undefined ? "" : `\nTHIS GAME\n"host" holds what this game asks for besides.\n${rules.host.rules}\n`}
Write in the language of the story, ids as they are. ${DATA}

${atOnce ? AT_ONCE : THINKS}`

/** The scene without the lines past the last that there is room for. */
export const atMost = (blocks: Script["blocks"]): Script["blocks"] => {
  let lines = 0
  return blocks.filter(b => !b.who || !b.says?.trim() || ++lines <= MOST_LINES)
}

/** Characters of older lines that the scene as a whole gets, beside what each person brings of their own. */
const SO_FAR = 5000

/** Those here whom the player's words name, in that order. */
const named = (w: World, text: string): Id[] => {
  const at = (name: string): number => Math.min(...name.toLowerCase().split(/\s+/).map(n => text.toLowerCase().indexOf(n)).filter(i => i >= 0), text.length)
  return present(w).filter(p => saysName(w, text, p.id)).sort((a, b) => at(a.name) - at(b.name)).map(p => p.id)
}

/** The one the player's words turn to: who is called by name, or else who is named first of those here. */
export const askedFirst = (w: World, text: string): Id | null => {
  const all = named(w, text)
  return all.find(id => calls(w, text, id)) ?? all[0] ?? null
}

/** Who of those here has it. Nothing when all have. */
const whose = (w: World, has: (mind: Id) => boolean): string => {
  const here = present(w).map(p => p.id)
  const those = here.filter(has)
  return those.length === here.length ? "" : those.length === 0 ? "nobody here" : `only ${those.join(", ")}`
}

/**
 * What of the record is kept from the one call. A confidence is in sight only when the turn can need it: its holder may
 * be the one spoken to, or the words touch it. What is not there can not slip.
 */
export function closedTo(w: World, text: string): (e: Entry) => boolean {
  const { named, spokenTo, touches } = turnedTo(w, text)
  return e => {
    if (!inConfidence(w, e)) return named.length > 0 && e.by === HERO && !present(w).some(p => e.heard.includes(p.id)) && !touches(e.text)
    if (spokenTo.some(id => e.heard.includes(id))) return false
    return named.length > 0 || !touches(e.text)
  }
}

/** Words for somebody spoken to. In another language only the names count. */
const YOU = /(?<![\p{L}'’])(?:you|your|yours|yourself|tu|te|toi|ton|ta|tes|t['’]\p{L}+|vous|votre|vos)(?!\p{L})/iu

/**
 * Who the words name, who of those here they may be for, and whether they touch something that is not in plain sight.
 * One left out by mistake has forgotten what they were told. One too many is for the keeper to watch.
 */
function turnedTo(w: World, text: string): { named: Id[]; spokenTo: Id[]; touches: (what: string) => boolean } {
  const place = w.places[w.here]!
  const here = named(w, text)
  const last = w.entries.findLast(e => e.by === HERO && e.turn < w.turn)
  const before = last === undefined || last.place !== w.here ? null : inConfidence(w, last) ? last.heard.find(id => id !== HERO) ?? null : askedFirst(w, last.typed ?? last.text)
  // The talk goes on when nobody is named, or when somebody is only spoken of.
  const goesOn = before !== null && (here.length === 0 || (YOU.test(text) && !here.some(id => calls(w, text, id))))
  const sight = [w.hero.name, ...present(w).flatMap(p => [p.name, p.called]), place.name, place.look, ...place.landmarks.flatMap(l => [l.name, l.look])]
  return { named: here, spokenTo: [...new Set([...here, ...(goesOn ? [before] : [])])], touches: what => sharedWords(text, [what], sight).length > 0 }
}

/** What the one call gets of the record: the memories, whole or cut to a piece, the facts, and who has something that is left out. */
function gathered(w: World, text: string) {
  const here = present(w)
  const views = new Map(here.map(p => [p.id, mindView(w, p.id, text)]))
  // One list for all: what several remember stands there once, with whose it is.
  const back = new Set<Entry>([
    ...recall(heardBy(w, HERO), text, 14, SO_FAR, here.map(p => p.id), e => memoryLineFor(w, e).length),
    ...[...views.values()].flatMap(v => v.memories),
  ])
  const { named, spokenTo, touches } = turnedTo(w, text)
  const closed = closedTo(w, text)
  // A piece of a line stands where the line would, and only when the line itself is not there.
  const cut = new Map<Entry, Entry[]>()
  for (const e of back) if (wholeOf(e) !== e) cut.set(wholeOf(e), [...(cut.get(wholeOf(e)) ?? []), e])
  const all = w.entries.filter(e => back.has(e) || cut.has(e))
  const memory = all.filter(e => !closed(e))
  const quiet = [...new Set(all.filter(e => closed(e) && inConfidence(w, e)).flatMap(e => e.heard))].filter(id => id !== HERO && here.some(p => p.id === id))
  const facts = new Map(relevantFacts(w, text, new Set(memory.map(e => e.turn))).map(f => [f.id, f]))
  for (const v of views.values()) for (const f of v.facts) facts.set(f.id, f)
  for (const f of facts.values()) {
    if (!here.some(p => confidedFact(w, p.id, f) !== "") || spokenTo.some(id => factsOf(w, id).some(x => x.id === f.id))) continue
    if (named.length > 0 || !touches(f.text)) facts.delete(f.id)
  }
  return { named, views, back, cut, memory, quiet, facts }
}

/** The turns of whose confidences the one call has something in its prompt. What it never had, its lines can not let out. */
export function broughtBack(w: World, text: string): ReadonlySet<number> {
  const { memory, facts } = gathered(w, text)
  return givenIn(w, memory, [...facts.values()])
}

/**
 * The prompt of the one call, and where its stable parts end. First what stays while the hero is in one place, then the
 * facts and memories on the shelf, then the people, then this turn: what was just said comes right before the player's words.
 */
export function soloParts(w: World, text: string, more = "", shelf: Shelf = emptyShelf()): { user: string; stable: number[] } {
  const place = w.places[w.here]!
  const here = present(w)
  const spots = [place.id, ...place.landmarks.map(l => l.id), ...here.map(p => p.id)]
  const { named, views, back, cut, memory, quiet, facts } = gathered(w, text)
  const open = Object.values(w.questions).filter(q => q.settled === null)
  const marks = (...parts: string[]): string => { const all = parts.filter(p => p !== ""); return all.length === 0 ? "" : ` (${all.join("; ")})` }
  const line = (e: Entry, said: Entry = e): string => {
    const mark = marks(whose(w, id => e.heard.includes(id)), inConfidence(w, e) ? "in confidence" : "", e.apart ? "seen from out of earshot" : "").trim()
    return `${mark === "" ? "" : `${mark} `}${memoryLineFor(w, said).replace(/^\[in confidence[^\]]*\] /, "")}`
  }
  /** Lines with the turn and the time they are from over them: they do not always stand in the order it happened. */
  const dated = (lines: readonly { e: Entry; text: string }[]): string[] =>
    lines.flatMap(({ e, text }, i) => [...(lines[i - 1]?.e.turn === e.turn ? [] : [`[turn ${e.turn}, day ${Math.floor(e.time / 24) + 1}, ${Math.floor(e.time) % 24} h]`]), text])
  const confided = (f: Fact): boolean => here.some(p => confidedFact(w, p.id, f) !== "")
  const factLine = (f: Fact): string => `- ${f.id}${marks(knows(w, HERO, f.id) ? "" : "the player's character does not know", whose(w, id => factsOf(w, id).some(x => x.id === f.id)), confided(f) ? "in confidence" : "")}: ${f.text}`
  // A line that depends on who is spoken to is given for this turn only, and never left lying.
  const passing = (e: Entry): boolean => inConfidence(w, e) || (e.by === HERO && !here.some(p => e.heard.includes(p.id)))
  const entry = (id: string): Entry | undefined => (id.startsWith("#") ? w.entries[Number(id.slice(1))] : undefined)
  const at = new Map(w.entries.map((e, i) => [e, `#${i}`]))
  const now = (id: string): string | null => {
    const e = entry(id)
    if (e !== undefined) return passing(e) ? null : line(e)
    const f = w.facts[id]
    return f === undefined || truth(w, id) !== "true" || !knows(w, HERO, id) || confided(f) ? null : factLine(f)
  }
  const last = Math.max(0, ...w.entries.filter(e => e.turn < w.turn).map(e => e.turn))
  const wanted = [
    // Who else here has a fact is in its line, and changes as they talk. Who heard a memory does not.
    ...[...facts.values()].map(f => ({ id: f.id, sure: false, shifts: !here.every(p => factsOf(w, p.id).some(x => x.id === f.id)) })),
    ...memory.filter(e => back.has(e) && e.turn < last).map(e => ({ id: at.get(e)!, sure: e.turn >= last - 2 })),
  ].flatMap(l => { const text = now(l.id); return text === null ? [] : [{ ...l, text }] })

  const head = join([
    `<language>${w.language}</language>`, `<tone>${w.tone}</tone>`,
    ...block("place", [`${place.id}: ${place.name}. ${place.look}`, ...place.landmarks.map(l => `- ${l.id}: ${l.name}. ${l.look}`)]),
    ...block("open", open.map(q => `${q.asks}\n${q.options.filter(o => truth(w, o.fact) === "open").map(o => `  - ${o.fact}: ${w.facts[o.fact]!.text}${o.insiders.length === 0 ? "" : ` (known then to ${o.insiders.join(", ")})`}`).join("\n")}`)),
  ])
  const people = join([
    ...block("player-character", [`${w.hero.name}. ${w.hero.look}`, `Past: ${w.hero.past}`, `Skills: ${w.hero.skills.join(", ") || "none"}. Carries: ${w.hero.items.join(", ") || "nothing"}.`]),
    ...here.map(p => {
      const strangers = here.filter(x => x.id !== p.id && called(w, x.id, p.id) !== p.name).map(x => x.id)
      return `<person id="${p.id}">\n${[
        `${p.name}. ${p.look}`,
        called(w, HERO, p.id) === p.name ? "The player's character knows the name." : `In prose, and to those who do not know the name: ${p.called}.`,
        ...(strangers.length === 0 ? [] : [`Name not known to ${strangers.join(", ")}.`]),
        `Voice: ${p.voice}`, `Wants: ${p.wants} Fears: ${p.fears}`,
        `${p.stance} to the player's character, whom they call ${called(w, p.id, HERO)}.${p.state === "hurt" ? " Hurt." : ""}${p.follows ? " Goes with them." : ""}`,
        ...keptBack(w, p).map(f => `Keeps back ${f}. What shows of it: ${p.covers[f]!}`),
        ...views.get(p.id)!.rumours.map(r => `Has heard around: ${r}`),
      ].join("\n")}\n</person>`
    }),
    ...Object.values(w.people).filter(p => p.place === w.here && p.state === "dead").map(p => `${called(w, HERO, p.id)} lies here dead.`),
    ...list("clues", Object.values(w.clues).filter(c => spots.includes(c.at) && clueLives(w, c)).map(c => `${c.id}, on ${c.at}, ${c.free ? "free" : "check"}: ${c.text} Fits: ${c.fits.join(", ")}.`)),
    ...list("known-places", Object.values(w.places).filter(p => p.id !== w.here && p.visited).map(p => `${p.id}: ${p.name}`)),
    ...list("elsewhere", Object.values(w.people).filter(p => p.place !== w.here && p.state !== "gone").slice(-20).map(p => `${p.id}: ${p.name}, ${p.state}, at ${p.place ?? "nowhere known"}`)),
    ...list("powers", Object.values(w.factions).map(f => `${f.name}: ${f.wants} ${f.scheme.at} of ${f.scheme.steps.length} steps taken.`)),
  ])
  const there = shelve(shelf, head, people, wanted, now, lines => join([
    ...block("true", lines.filter(l => entry(l.id) === undefined).map(l => l.text)),
    ...block("memory", dated(lines.flatMap(l => { const e = entry(l.id); return e === undefined ? [] : [{ e, text: l.text }] }))),
  ]))
  const said = memory.flatMap(e => (back.has(e) ? (there.has(at.get(e)!) ? [] : [{ e, text: line(e) }]) : there.has(at.get(e)!) ? [] : cut.get(e)!.map(c => ({ e, text: line(e, c) }))))
  const thisTurn = join([
    ...block("now", [`Turn ${w.turn}. ${hour(w)}`]),
    ...(away(w).length === 0 ? [] : gone(w)),
    ...block("true", [...facts.values()].filter(f => !there.has(f.id)).map(factLine)),
    ...block("pressing", pressed(w, goneOn(w))),
    // Nobody has been told of these yet: the scene is where they show.
    ...list("shows-now", w.due.filter(d => d.place === w.here && d.quiet !== true).map(d => d.text)),
    ...block("memory", [...dated(said), ...(quiet.length === 0 ? [] : [`${quiet.join(", ")}: has something from the player's character in confidence. It does not come up here${named.length === 0 ? "" : `, and ${named.join(", ")} ${named.length === 1 ? "knows" : "know"} nothing of it`}.`])]),
    ...block("just-before", (w.beats.at(-1)?.blocks ?? []).filter(b => b.kind === "prose").map(b => b.text)),
    ...(w.pending?.kind === "check" ? block("open-check", [`${w.pending.tries}. ${w.pending.why}`]) : []),
    ...(more === "" ? [] : [more]),
    `<player>\n${text}\n</player>`,
    "Play the turn.",
  ])
  let user = head
  const stable: number[] = []
  for (const part of [...shelf.parts.map(p => p.text), people]) stable.push((user += `\n\n${part}`).length)
  return { user: `${user}\n\n${thisTurn}`, stable }
}

export const soloPrompt = (w: World, text: string, more = ""): string => soloParts(w, text, more).user

export const soloJob = (w: World, text: string, rules: Rules, check: (p: Solo) => string[], atOnce = false, shelf?: Shelf): Job<Solo> =>
  ({ role: "solo", as: null, system: soloSystem(rules, atOnce), ...soloParts(w, text, rules.host?.shows?.(w), shelf), schema: soloFor(rules) as unknown as z.ZodType<Solo>, empty: { ...EMPTY, speakers: [], happens: [], blocks: [] }, first: [...leadOf(rules), "blocks"], tidy: a => ({ ...a, blocks: onlySaid(a.blocks) }), check })

/** The share of the player's rarer words that the note of a private act has at least. */
const KEPT = 0.4

/** The plan of an answer. Who speaks, and what they give, is read off the lines: only a journey names them apart. */
export function planOf(w: World, answer: Solo, idOf: (raw: string) => Id, text: string): Plan {
  const { blocks, ...written } = answer
  // What is said to somebody who stands there reaches them, whatever the record says of who heard it.
  const to = written.seenBy?.length === 0 && written.travel === null ? present(w).find(p => speaksTo(w, text, p.id)) : undefined
  const rest = to === undefined ? written : { ...written, seenBy: [to.id] }
  // What was said in private must be in what its hearers keep, or it is gone for good.
  const words = sharedWords(text, [text], [])
  const lost = rest.seenBy !== null && rest.travel === null && words.length > 0 && sharedWords(text, [rest.seen], []).length < words.length * KEPT
  const plan = lost ? { ...rest, seen: `${rest.seen} "${text}"` } : rest
  if (plan.travel !== null || blocks.length === 0) return plan
  const speakers = new Map<Id, Plan["speakers"][number]>()
  for (const b of blocks) {
    if (!b.who || !b.says?.trim()) continue
    const who = idOf(b.who)
    const cue = speakers.get(who) ?? { who, does: "answers" as const, gives: [] }
    speakers.set(who, { ...cue, gives: [...new Set([...cue.gives, ...(b.lying ? [] : (b.tells ?? []).map(idOf))])] })
  }
  return { ...plan, speakers: [...speakers.values()] }
}

/**
 * Why the scene of this answer can not stand, or null: the plan as it was allowed is not the one that the scene tells.
 * `asked`: the plan with ids. `kept`: what is left of it.
 */
export function apartFrom(w: World, blocks: Script["blocks"], asked: Plan, kept: Plan): string | null {
  // A refused line of `happens` is no reason: it is only not kept, and the walls read the scene for itself.
  if (!blocks.some(b => b.prose?.trim() || b.says?.trim())) return "it wrote no scene"
  const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b)
  if ((asked.check === null) !== (kept.check === null)) return "its check was refused"
  if ((asked.handoff === null) !== (kept.handoff === null)) return "its screen was refused"
  if (!same([...new Set(asked.clues)], kept.clues)) return "a clue was refused"
  if (!same(asked.seenBy, kept.seenBy)) return "who can see the act was refused"
  if (!same(asked.moves, kept.moves) || !same(asked.harmed, kept.harmed) || !same(asked.items.gained, kept.items.gained)) return "a change was refused"
  if (!same(asked.speakers.map(s => s.who), kept.speakers.map(s => s.who))) return "a speaker was refused"
  const refused = asked.speakers.flatMap((s, i) => s.gives.filter(f => !kept.speakers[i]!.gives.includes(f)))
  // An id that means nothing, or a fact that the hero has, costs nothing: the words are read for themselves.
  if (refused.some(f => w.facts[f] !== undefined && !knows(w, HERO, f))) return "somebody gives what they may not"
  if (kept.speakers.some(s => kept.harmed.some(h => h.who === s.who && h.state === "dead"))) return "somebody speaks who is dead by now"
  return null
}
