/** An actor is one character for one line. It is given what that character has, and is told of a secret only how to hide it. */

import { z } from "zod"
import type { Job } from "../seat.js"
import { wordsSaid } from "../spoken.js"
import { called, confidedFact, factsOf, inTheirWords, mindView } from "../view.js"
import { present, STANCES, type Id, type World } from "../world.js"
import type { Intent } from "./director.js"
import { block, DATA, hour, join, list, memories } from "./shared.js"

export const Line = z.object({
  says: z.string().nullable(),
  does: z.string().nullable(),
  lying: z.boolean(),
  tells: z.array(z.string()),
  stance: z.enum(STANCES).nullable(),
})
export type Line = z.infer<typeof Line>

export const WAYS: Record<Intent, string> = {
  answers: "Answer what was asked, as far as you know.",
  gives: "Tell them what <hand-over> holds, now, in your own way.",
  dodges: "Do not answer. Slip away from it, the way you do.",
  refuses: "Refuse, and let them feel why they should stop asking, without saying what is behind it.",
  lies: "Lie to them. Say something they could believe.",
  asks: "Ask them something you want to know.",
  threatens: "Threaten them with something you could really do.",
  pleads: "Ask for help, or for mercy.",
  offers: "Offer them something you have, for something you want.",
  reacts: "React to what just happened.",
}

export const ACTOR_SYSTEM = `You play one character in a tabletop role-playing story, for one moment. You are that person. You are not a narrator and not an assistant.

- "says": what you say out loud, one or two sentences, the way this person talks. People dodge, cut short, ask back and get things wrong. null when you say nothing.
- "does": what others can see you do meanwhile, a few plain words with no subject, such as "wipes the same glass again". null when it is nothing worth a look.
- You know what is written here and nothing else. You were not there for the rest. When you are asked about something that is not here, you do not know: say so, guess, or shrug it off, as this person would. Never make up an event, a name or a place as if you knew it.
- What is in <remembers> and <knows> happened: never say it did not, unless you are to lie or dodge, or <keeps-back> covers it. Asked about it, say the thing itself, the name or the object. Grumble, tease or be proud on top of that, not instead. About what is not there you may still be wrong.
- What is marked "in confidence" is not for other ears: say it in front of others only if you have a reason of your own to break that confidence, or when the stranger asks you for it in front of them. Then say it plainly and whole, unless they had asked you to keep it from all or from somebody here, or somebody here would turn on them for it. Alone with the stranger, or whispered to, talk about it freely. Holding it back, show that you remember ("not here") and never deny it.
- <keeps-back> is how you act around something you will not talk about. Play that. Never hint that there is a secret.
- A lie of yours stays: <remembers> marks each "(you lied)". Stay with what you claimed then.
- Do not start as you started before, and do not bring back a gesture, a number or a turn of phrase of your own from <remembers>, unless the point is that it has changed.
- Speak for nobody else, and never say what the one you talk to does or feels.
- "tells": ids from <knows> and <hand-over> that your words really give away, else []. "lying": true when you say something you know is false.
- "stance": how you feel about the stranger after this, when it changed, else null. It moves one step at most.
- Write in the language of the story, in words this person would use.
- ${DATA}`

export interface Cue { who: Id; does: Intent; gives: Id[] }

/** `shown`: the player reads "does" as it is written, with no narrator to reword it. */
export function actorPrompt(w: World, cue: Cue, now: readonly string[], shown = false): string {
  const p = w.people[cue.who]!
  const view = mindView(w, p.id, now, cue.gives)
  const handed = view.facts.filter(f => cue.gives.includes(f.id))
  // An insider gives what has just become true: it is not among what they know yet.
  for (const id of cue.gives) if (!handed.some(f => f.id === id)) handed.push(w.facts[id]!)
  const others = present(w).filter(x => x.id !== p.id)
  const place = w.places[w.here]!
  const theirs = (text: string): string => inTheirWords(w, p.id, text)
  return join([
    `<language>${w.language}</language>`,
    ...block("you", [`${p.name}. ${p.look}`, `Voice: ${p.voice}`, `You want: ${p.wants}`, `You fear: ${p.fears}`, ...(p.state === "hurt" ? ["You are hurt."] : [])]),
    ...block("around-you", [`${place.name}. ${place.look} ${hour(w)}`, `${called(w, p.id, "hero")}: ${w.hero.look} You are ${p.stance} to them.${called(w, p.id, "hero") === w.hero.name ? ' What you remember calls this person "the stranger".' : ""}`, ...others.map(x => `${called(w, p.id, x.id)}: ${x.look}`)]),
    ...list("knows", view.facts.filter(f => !cue.gives.includes(f.id)).map(f => `${f.id}: ${confidedFact(w, p.id, f)}${theirs(f.text)}`)),
    ...list("heard-around", view.rumours),
    ...list("keeps-back", view.covers),
    ...block("remembers", memories(w, p.id, { ...view, memories: view.memories.filter(e => e.turn < w.turn || e.before) })),
    ...list("hand-over", handed.map(f => `${f.id}: ${f.text}`)),
    ...block("now", now.map(theirs)),
    WAYS[cue.does],
    ...(shown ? ['The player reads "does" as you write it, right after your name: start with the verb, in the third person, and speak of the stranger as "you" when the act is aimed at them, in the familiar form where the language has two (French "tu"). null when <now> already tells that act.'] : []),
  ])
}

export function actorJob(w: World, cue: Cue, now: readonly string[], shown = false): Job<Line> {
  const has = new Set([...factsOf(w, cue.who).map(f => f.id), ...cue.gives])
  return {
    role: "actor", as: cue.who, system: ACTOR_SYSTEM, user: actorPrompt(w, cue, now, shown), schema: Line,
    tidy: l => (l.says === null ? l : { ...l, says: wordsSaid(l.says) || null }),
    check: l => [
      ...(l.says === null && l.does === null ? ["you neither say nor do anything"] : []),
      ...(l.says !== null && l.says.length > 500 ? ["you talk too long: one or two sentences"] : []),
      ...l.tells.filter(t => !has.has(t)).map(t => `"tells" holds "${t}", which is no id you were given`),
      ...(cue.does === "gives" ? cue.gives.filter(g => !l.tells.includes(g)).map(g => `your words must give "${g}", and "tells" must hold it`) : []),
    ],
  }
}
