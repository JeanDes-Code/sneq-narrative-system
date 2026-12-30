/** What a spoken line holds: the words that are said, and nothing of what is done meanwhile. */

/** A piece set off as a stage direction would be. */
const MARKED = /\*+([^*\n]{2,240})\*+|\[([^\]\n]{2,240})\]|\(([^()\n]{2,240})\)/gu
/** Words of somebody's own: that piece is said. */
const OWN = /(?<!\p{L})(?:I|me|my|mine|we|us|our|je|j['’]|moi|mon|ma|mes|nous|notre)(?!\p{L})|[?!"“”«»]\s*$/u
/** How it is said, or what the mouth and the shoulders do. */
const STAGE = /(?<!\p{L})(?:(?:sigh|laugh|chuckl|giggl|snort|whisper|murmur|mutter|nod|shrug|smil|grin|frown|cough|paus|wink|sniff|groan|gasp|soupir|rican|sour|chuchot|hauss|hoch|touss)\p{L}*|beat|silence|low|lower|low(?:er)?ed|quiet(?:er|ly)?|soft(?:er|ly)?|slow(?:er|ly)?|rit|bas|voix|voice)(?!\p{L})/iu
const DOES = /^(?:(?:sigh|laugh|chuckl|giggl|snort|whisper|murmur|mutter|nodd?|shrug|smil|grinn?|frown|cough|paus|wink|sniff|groan|gasp)(?:e?s|ing)|soupire|rit|ricane|sourit|chuchote|hausse|hoche|tousse)(?!\p{L})/iu
/** A sentence about somebody, as one tells what they do. */
const THEY = /^(?:now |then )?(?:he|she|they|il|elle|ils|elles)\s+\S/iu
const THEIRS = /^(?:his|her|their|the|son|sa|ses|le|la|les)\s+(?:\S+\s+){2}\S/iu
/** What such a sentence has early on when it is told and not shown: a past, a state. */
const TOLD = /^(?:\S+\s+){1,3}?(?:never|always|was|were|had|did|didn['’]t|would|could|should|will|won['’]t|can|can['’]t|is|are|isn['’]t|aren['’]t|owes?|knows?|wants?|needs?|likes?|thinks?|means?|lives?|\p{L}{2,}ed|est|sont|était|avait|doit|sait|veut)(?!\p{L})/iu

/** Where a gesture was. */
const CUT = "\0"

function isGesture(piece: string, round: boolean, before: string, after: string): boolean {
  if (OWN.test(piece)) return false
  const trails = /(?:…|\.\.)["”»’']*\s*$/u.test(before)
  if (!trails && !/^[\s"“«]*$|[.!?]["”»’')\]]*\s*$/u.test(before)) return false
  const opens = /^[\s"“«»”….*[(]*(?:$|[\p{Lu}\d])/u.test(after)
  if (round && !STAGE.test(piece) && !THEY.test(piece)) return false
  // Where a sentence starts, a word that is said has its capital.
  if (/^\p{Ll}/u.test(piece)) return !trails || opens
  return opens && (DOES.test(piece) || (round && STAGE.test(piece)) || ((THEY.test(piece) || THEIRS.test(piece)) && !TOLD.test(piece)))
}

/**
 * A line without the gestures that its writer put in it ("*He sighs.* Two sacks."). A word that is only stressed stays, and
 * so does whatever may be said. "" when the line was a gesture and nothing else.
 */
export function wordsSaid(text: string): string {
  let found = false
  const said = text.replace(MARKED, (all: string, star: string | undefined, square: string | undefined, round: string | undefined, at: number) => {
    const piece = (star ?? square ?? round!).trim().replace(/^[[(]\s*(.*?)\s*[\])]$/u, "$1")
    if (!isGesture(piece, round !== undefined, text.slice(0, at), text.slice(at + all.length))) return all
    found = true
    return CUT
  })
  if (!found) return text
  const clean = said.replace(/(["“])\0\s*/gu, "$1").replace(/\s*\0(?:\s|\0)*/gu, " ").trim()
  return /[\p{L}\p{N}]/u.test(clean) ? clean : ""
}
