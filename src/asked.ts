/**
 * Who the player's words turn to, and what they open. What the hero told somebody apart is theirs: when they ask that
 * person for it aloud, it may be said before everybody. Code decides which confidences that is true of, so that the
 * prompt that writes the answer and the reader that looks for slips go by the same list.
 */

import { calls, inConfidence, saysName, sharedWords, speechOf } from "./view.js"
import { HERO, present, type Entry, type Id, type World } from "./world.js"

/** Those here whom the player's words name, in that order. */
export const named = (w: World, text: string): Id[] => {
  const at = (name: string): number => Math.min(...name.toLowerCase().split(/\s+/).map(n => text.toLowerCase().indexOf(n)).filter(i => i >= 0), text.length)
  return present(w).filter(p => saysName(w, text, p.id)).sort((a, b) => at(a.name) - at(b.name)).map(p => p.id)
}

/** The one the player's words turn to: who is called by name, or else who is named first of those here. */
export const askedFirst = (w: World, text: string): Id | null => {
  const all = named(w, text)
  return all.find(id => calls(w, text, id)) ?? all[0] ?? null
}

/** Words for somebody spoken to. In another language only the names count. */
const YOU = /(?<![\p{L}'’])(?:you|your|yours|yourself|tu|te|toi|ton|ta|tes|t['’]\p{L}+|vous|votre|vos)(?!\p{L})/iu

/** Who the talk goes on with, when nobody is named or somebody is only spoken of. */
export function goesOnWith(w: World, text: string): Id | null {
  const here = named(w, text)
  const last = w.entries.findLast(e => e.by === HERO && e.turn < w.turn)
  const before = last === undefined || last.place !== w.here ? null : inConfidence(w, last) ? last.heard.find(id => id !== HERO) ?? null : askedFirst(w, last.typed ?? last.text)
  return here.length === 0 || (YOU.test(text) && !here.some(id => calls(w, text, id))) ? before : null
}

const word = (list: string): RegExp => new RegExp(`(?<![\\p{L}])(?:${list})(?!\\p{L})`, "iu")

/** The hero speaks of themselves, or of what is between them and somebody. */
const OURS = word("I|me|my|mine|we|us|ours?|je|j['’]\\p{L}+|moi|m['’]\\p{L}+|mon|ma|mes|nous|notre|nos|on (?:a|avait|s['’]est)")
/** "I ask Maud": what is asked is not about the hero for that. */
const I_ASK = /(?<!\p{L})(?:I|je)\s+(?:ask|demande)(?!\p{L})/giu
/** A question, or a request to say something. */
const ASKING = /[?？]|(?<!\p{L})(?:asks?|(?<!I )(?:tell|say)|(?<!je )dis|remind|repeat|demande|redis|rappelle|raconte|répète|avoue|balance|vas-y|go on|out with it)(?!\p{L})/iu
/** What was said, promised or owed before. */
const PAST = word("remind|remember|again|told|said|promised?|owe|owed|swore|offered|rappel(?:le|les|ez)|souviens|déjà|promis|dois|devais|juré")
/** What to do now is no question about what was told, unless it has a word of it. */
const NOW = word("(?:can|could|should|shall|must|may) (?:I|we)|je (?:peux|pourrais)|on (?:peut|fait|pourrait)|puis-je")

/** The hero says that they never told, promised or owed it: whoever has it puts that right, and has to name it. */
const DENIED = word("(?:I|we) (?:never|(?:did|do|have|had)(?:n['’]t| not)(?: ever)?) (?:told|tell|said|say|promised?|owed?|swore|swear|offer(?:ed)?)|(?:je|j['’]|on) ?(?:ne |n['’])?(?:(?:te|vous|t['’]|leur|lui) ?)?(?:(?:ai|avais|a) (?:jamais|pas|rien) (?:rien )?(?:dit|promis|juré)|(?:dois|devais|doit) (?:rien|pas|plus rien|aucun))")

/** The hero has forgotten what it was: a question without its mark. */
const FORGOTTEN = word("(?:forget|forgot|forgotten|(?:not|\\p{L}+n['’]t|no longer|hardly|barely) (?:quite )?(?:remember|recall|know)|(?:gone|slipped)[^.!?]{0,20}(?:head|mind))(?: (?:exactly|now|any ?more|at all))?,? (?:what|when|who|whom|where|which|how|if|whether) (?:[\\p{L}]+ ){0,3}(?:I|we)|(?:oublié|(?:sais|souviens|rappelle|rappelles) (?:même )?plus)(?: (?:du tout|trop|bien))? (?:ce que?|de ce que?|quand|qui|où|quel(?:le)?s?|combien|comment|si|pourquoi) ?(?:[\\p{L}]+ ){0,3}(?:je|j['’]\\p{L}+|on)")

const sentences = (text: string): string[] => text.match(/[^.!?？…]+[.!?？…]*/gu) ?? []

const mayAsk = (text: string): boolean => {
  if (DENIED.test(text) || FORGOTTEN.test(text)) return true
  if (!ASKING.test(text)) return false
  // "I whisper to Maud: and the ferry?" is not about the hero.
  const words = speechOf(text)?.words ?? text.replace(I_ASK, "")
  return PAST.test(words) || OURS.test(words)
}

/** Somebody named after the word for asking: "in front of Pell I ask Gudrun". */
const ASKED = /(?<!\p{L})(?:asks?|demande (?:à|au))\s+(\p{L}+)/iu

const ALL = word("everybody|everyone|all of you|you all|tout le monde|vous tous")

/** To be kept from everybody. */
const FROM_ALL = word("nobody|no[ -]one|anybody|anyone|a soul|secret|between (?:us|you and me|ourselves)|keep (?:it|this|that) (?:quiet|dark|to yourself)|burn (?:this|it)|personne|entre (?:nous|toi et moi)|garde (?:ça|le|la) pour toi|secrète?|brûle(?:-| )(?:ça|le|la)")
/** How something was whispered: that nobody else hears it now does not say that nobody may know. */
const UNHEARD = word("(?:too|so) (?:low|soft|quiet)(?:ly)? (?:for|that) (?:anybody|anyone|no[ -]one|nobody|a soul)(?: else)?(?: (?:to|can|could))?(?: hear)?(?! (?:of|about))|(?:no[ -]one|nobody|not a soul)(?: else)? (?:can |could |will )?(?:hears?|overhears?|sees?|notices?)(?! (?:of|about))|without (?:anybody|anyone)(?: else)? (?:hearing|seeing|noticing)|(?:sans que )?personne(?: d['’]autre)? (?:ne |n['’])?(?:peut |puisse )?(?:m['’]|nous )?(?:enten(?:de?|dre)|voi[te]|voir|remarque)")
/** To be kept from somebody: from those named, or from all when nobody is. */
const FROM_SOME = word("(?:don['’]?t|do not|never|not to) (?:you )?(?:ever )?(?:tell|say|mention|repeat|breathe|let|show)|not a (?:word|peep)|not in front of|(?:n['’]|ne )?(?:en )?(?:parle|parles|dis|dites|répète|montre)(?:-\\p{L}+)* (?:pas|rien|jamais)|pas un mot|pas devant|motus|chut")
/** A deed that is held against whoever did it, and one that only its victim holds against them. */
const CRIME = word("rob(?:bed)?|steal|stole|stolen|kill(?:ed)?|murder(?:ed)?|forged?|poison(?:ed)?|vol[ée]|tué|assassiné|empoisonné|braqué")
const WRONG = word("took|taken|broke|broken|cut|lost|lied|sold|burn(?:ed|t)|hid|hidden|cassé|cassée|pété|pétée|pris|prise|perdu|perdue|menti|vendu|vendue|rayé|rayée|abîmé|abîmée|brûlé|brûlée|caché|cachée|piqué|piquée")

/** Words of the request itself: two whispers that have them are not about the same thing for that. */
const TELLING = "tell say word anybody anyone nobody secret keep dis dit dire parle rien mot personne surtout"

/** Whether the hero, by these words, wanted it to stay with whoever they told: or it would turn somebody here against them. */
function heldBack(w: World, words: string, holder: Id): boolean {
  if (FROM_ALL.test(words.replace(UNHEARD, " ")) || CRIME.test(words)) return true
  const people = Object.values(w.people).filter(p => p.id !== holder && saysName(w, words, p.id))
  const near = people.some(p => present(w).includes(p))
  return (FROM_SOME.test(words) && (near || people.length === 0)) || (WRONG.test(words) && near)
}

/** What the hero gave of a private turn, in their own words where there are any. */
const wordsOf = (e: Entry): string => (e.by === HERO ? speechOf(e.typed ?? e.text)?.words ?? e.typed ?? e.text : e.text)

export interface Opened { by: Id; turns: ReadonlySet<number> }

/**
 * Who is asked aloud for what the hero told them apart, and the turns it was told in. Null when nobody is. Not among them:
 * what the hero wanted kept from everybody or from somebody here, then or in a later whisper, and what would set somebody
 * here against them. Which of those turns is meant is for the reader of the words to say.
 */
export function openedBy(w: World, text: string): Opened | null {
  if (!mayAsk(text)) return null
  const parts = sentences(text).filter(mayAsk)
  const names = [w.hero.name, ...Object.values(w.people).map(p => p.name)]
  const turnedTo = (part: string): Id | null => {
    const after = ASKED.exec(part)?.[1]
    return (after === undefined ? undefined : named(w, after)[0]) ?? askedFirst(w, part)
  }
  const part = parts.find(p => turnedTo(p) !== null)
  const by = part === undefined ? askedFirst(w, text) ?? goesOnWith(w, text) : turnedTo(part)
  if (by === null || (ALL.test(text) && named(w, text).length === 0)) return null
  const told = w.entries.filter(e => e.turn < w.turn && e.heard.includes(by) && (e.before === true || (e.by === HERO && e.kind === "did")))
  const apart = told.filter(e => inConfidence(w, e))
  const past = parts.some(p => PAST.test(p) || !NOW.test(p))
  const turns = new Set<number>()
  for (const e of apart) {
    // A note that all saw go by: what the hero typed then says how it was meant.
    const own = told.filter(x => x.turn === e.turn).map(wordsOf).join(" ")
    if ((!past && sharedWords(text, [own], names).length === 0) || heldBack(w, own, by)) continue
    // "And not a word of it": right after, with nothing else in it, or with a word of the thing.
    const since = apart.filter(x => x.turn > e.turn && heldBack(w, wordsOf(x), by))
    if (since.some(x => sharedWords(wordsOf(x), [own], [...names, TELLING]).length > 0 || (x.turn === e.turn + 1 && sharedWords(wordsOf(x), [wordsOf(x)], names).length <= 2))) continue
    turns.add(e.turn)
  }
  return turns.size === 0 ? null : { by, turns }
}

/** Those who heard it said aloud then or later, by somebody who had it, when the hero asked for it. `had`: who was told of it at first. */
export function heardSince(w: World, told: { text: string; turn: number }, had: readonly Id[]): Id[] {
  const names = [w.hero.name, ...Object.values(w.people).map(p => p.name)]
  const enough = Math.min(2, sharedWords(told.text, [told.text], names).length)
  if (enough === 0) return []
  const asked = new Set(w.entries.filter(e => e.turn >= told.turn && e.by === HERO && e.kind === "did" && mayAsk(e.typed ?? e.text)).map(e => e.turn))
  return w.entries.filter(e => asked.has(e.turn) && e.kind === "said" && !e.lie && e.by !== null && had.includes(e.by) && sharedWords(e.text, [told.text], names).length >= enough).flatMap(e => e.heard)
}
