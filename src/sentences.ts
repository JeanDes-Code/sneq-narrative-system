/** Prose cut into its sentences, so that one of them can be left out, and what the ones after it need to be understood. */

const END = /(?<=[.!?…](?:\s?[»])?["”’')\]]*)\s+(?=["“«‘([—–-]?\s*[\p{Lu}\p{N}])/gu
/** A stop after one of these ends no sentence: a title, or an initial. */
const SHORT = /(?:^|[\s("“«])(?:Mr|Mrs|Ms|Dr|St|Ste|Mme|Mlle|Me|Pr|Prof|Capt|Sgt|Lt|\p{Lu})\.$/u

/** The sentences of a text, each with the space after it: put together they are the text. */
export function sentencesOf(text: string): string[] {
  const out: string[] = []
  let from = 0
  for (const m of text.matchAll(END)) {
    if (SHORT.test(text.slice(from, m.index))) continue
    out.push(text.slice(from, m.index + m[0].length))
    from = m.index + m[0].length
  }
  if (from < text.length) out.push(text.slice(from))
  return out
}

/** In French "il" and "elle" can be a thing, and these words take up what was just told, or turn against it. */
const THING = /^["“«‘(\s—–-]*(?:it|its|this|that|these|those|but|yet|so|il|elle|ils|elles|son|sa|ses|leurs?|ce|cela|ça|c['’]|celui|celle|mais|pourtant|alors)(?![\p{L}])/iu
/** The same a few words in: "Under it, paper crackles", "Halfway up, he stops". */
const LATER = /(?<![\p{L}])(?:it|them|celui|celle)(?![\p{L}])/iu
/** A place that the lost sentence told: "She leaves the hand there". Not "there is". */
const PLACE = /(?<![\p{L}])(?:there(?!['’]|\s+(?:is|are|was|were)(?![\p{L}]))|là)(?![\p{L}-])/iu
const PERSON = /(?<![\p{L}])(?:he|she|they|his|her|their|him|il|elle|ils|elles|lui)(?![\p{L}])/iu
const OPENING = 5
const first = (s: string): string => /[\p{L}]+/u.exec(s)?.[0].toLowerCase() ?? ""

/** Whether `next` is lost without the sentence `gone` that stood before it. `before`: what now stands there. `names`: those whom a text names. */
export function hangs(next: string, gone: string, before: string, names: (text: string) => readonly string[]): boolean {
  // They spoke of the same: "He frowns. He looks up."
  if (before !== "" && first(next) === first(gone)) return false
  const opening = next.trim().split(/\s+/).slice(0, OPENING).join(" ")
  // "She sets it by" speaks of what she had before: whether she is known decides.
  if (THING.test(next) || PLACE.test(opening) || (LATER.test(opening) && !PERSON.test(first(next)))) return true
  if (!PERSON.test(opening)) return false
  const had = names(before)
  return before === "" || names(gone).some(n => !had.includes(n))
}
