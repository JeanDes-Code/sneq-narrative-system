import { describe, expect, it } from "vitest"
import { openedBy } from "../src/asked.js"
import { confidences } from "../src/agents/keeper.js"
import type { Solo } from "../src/agents/solo.js"
import type { Beat, World } from "../src/world.js"
import { quay, table } from "./helpers.js"

const prose = (text: string) => ({ prose: text })
const said = (who: string, says: string) => ({ who, says })
const turn = (blocks: Solo["blocks"], more: Partial<Solo> = {}) => ({ blocks, seen: "The stranger speaks.", happens: [], ...more })
const texts = (b: Beat): string[] => b.blocks.map(x => x.text)
const low = (words: string, who = "maud") => ({
  say: `I whisper to ${who === "maud" ? "Maud" : "Corl"}: ${words}`,
  turn: turn([prose("Low words."), said(who, "I have it.")], { seenBy: [who], seen: `The stranger whispers: "${words}"`, apart: "The stranger leans close to somebody." }),
})
const CHEESE = "I'll bring you a goat cheese on Sunday."
/** The keeper stops every line that it is asked about. */
const strict = (c: { user: string }) => { const id = /^- (c\d+)/m.exec(c.user); return c.user.includes("<line>") && id ? { leaks: [{ fact: id[1], gives: "all" }] } : { leaks: [], apartGivesAway: false } }

async function after(whispers: ReturnType<typeof low>[], ...then: [say: string, blocks: Solo["blocks"]][]) {
  const set = table({ solo: [...whispers.map(w => w.turn), ...then.map(([, blocks]) => turn(blocks))], warden: Array.from({ length: 60 }, () => strict) }, { linesLast: true }, quay(), "solo")
  for (const w of whispers) await set.table.say(w.say)
  const beats: Beat[] = []
  for (const [say] of then) beats.push(await set.table.say(say))
  return { ...set, beats }
}
/** The world as the next turn finds it. */
const next = (w: World): World => ({ ...w, turn: w.turn + 1 })
const opens = async (words: string, ask: string, more: ReturnType<typeof low>[] = []) => openedBy(next((await after([low(words), ...more])).table.world), ask)?.turns.has(1) ?? false
const ANSWER = "A goat cheese, on Sunday."

describe("a confidence that the player asks for aloud", () => {
  it("is said by the one who has it, and no reader stops it", async () => {
    const { beats, seats } = await after([low(CHEESE)], ["Maud, what was I going to bring you, and when?", [prose("Fog."), said("maud", ANSWER), said("corl", "Tide is late.")]])
    expect(texts(beats[0]!)).toContain(ANSWER)
    expect(seats.of("solo").at(-1)!.user).toMatch(/\(only maud; in confidence, open to maud\).*goat cheese/)
  })
  it("stays with its holder when nobody asks for it", async () => {
    const { beats, seats } = await after([low(CHEESE)], ["Maud, how is the tide?", [prose("Fog."), said("maud", ANSWER), said("corl", "Tide is late.")]])
    expect(texts(beats[0]!)).not.toContain(ANSWER)
    expect(seats.of("solo").at(-1)!.user).not.toContain("open to")
  })
  it("is not for somebody else to say, whoever is asked", async () => {
    const { beats } = await after([low(CHEESE)], ["Maud, what was I going to bring you?", [prose("Fog."), said("corl", ANSWER), said("maud", "Not from him.")]])
    expect(texts(beats[0]!)).not.toContain(ANSWER)
    const other = await after([low(CHEESE)], ["Corl, what was I going to bring Maud?", [prose("Fog."), said("corl", "No idea."), said("maud", ANSWER)]])
    expect(texts(other.beats[0]!)).not.toContain(ANSWER)
  })
  it("is with all who heard it, from then on", async () => {
    const { table: t, beats } = await after([low(CHEESE)],
      ["Maud, what was I going to bring you, and when?", [prose("Fog."), said("maud", ANSWER)]],
      ["Evening, all.", [prose("Fog."), said("corl", "I like a goat cheese myself.")]])
    expect(texts(beats[1]!)).toContain("I like a goat cheese myself.")
    expect(confidences(t.world)).toEqual([])
  })
  it("is asked for in many words, in English and French", async () => {
    for (const ask of ["Maud! remind me what day I'm coming", "I ask Maud, loud, what I promised her", "In front of Corl I ask Maud what I promised her", "Maud, that cheese of mine, is it goat?", "Tell them what I said, Maud", "Evening Corl. Maud, what did I tell you?", "Maud, tell Corl what I promised", "So Maud, am I in your debt or not?", "Maud, that cheese business of ours. Say it out loud"]) expect([ask, await opens(CHEESE, ask)]).toEqual([ask, true])
    for (const ask of ["Maud, je devais t'apporter quoi déjà ?", "Maud rappelle-moi ce que je t'ai promis", "je demande à Maud quel jour je viens", "Maud, il est à quoi déjà ce fromage ?"]) expect([ask, await opens("Dimanche je t'apporte un fromage.", ask)]).toEqual([ask, true])
  })
  it("is opened too by a player who denies it to the one who has it, and by no other statement", async () => {
    for (const say of ["Maud, I never promised you a thing.", "Maud, I didn't say I'd bring you anything.", "I don't owe you any cheese, Maud."]) expect([say, await opens(CHEESE, say)]).toEqual([say, true])
    for (const say of ["Maud, je t'ai jamais rien promis.", "Maud, je t'ai pas dit que j'apportais un truc.", "Je te dois rien du tout, Maud."]) expect([say, await opens("Dimanche je t'apporte un fromage.", say)]).toEqual([say, true])
    for (const say of ["Maud, I never eat fish.", "Maud, I told you so.", "Corl never told me about the tide, Maud.", "I don't like the look of that fog, Maud.", "Maud, je mange jamais de poisson."]) expect([say, await opens(CHEESE, say)]).toEqual([say, false])
    expect(await opens("I can't swim. Tell nobody.", "Maud, I never told you anything.")).toBe(false)
  })
  it("is asked for by a player who says that they have forgotten it", async () => {
    for (const say of ["Maud, I can't remember what I was to bring you.", "I forget which day I said, Maud.", "Maud, it's gone clean out of my head what I promised.", "I no longer know what I owe you, Maud."]) expect([say, await opens(CHEESE, say)]).toEqual([say, true])
    for (const say of ["Maud, je me rappelle plus quand je devais passer.", "J'ai oublié ce que je t'apporte, Maud.", "Maud, je sais plus quel jour j'avais dit."]) expect([say, await opens("Dimanche je t'apporte un fromage.", say)]).toEqual([say, true])
    for (const say of ["I forgot my coat, Maud.", "Maud, I don't know what to do.", "Maud, je sais pas quoi faire."]) expect([say, await opens(CHEESE, say)]).toEqual([say, false])
    expect(await opens("I can't swim. Tell nobody.", "Maud, I forget what I told you.")).toBe(false)
  })
  it("is not asked for by a greeting, an offer of help or a question about something else", async () => {
    for (const ask of ["Maud, evening.", "Maud, what can I do to help?", "Maud, what do you eat?", "I sit down next to Maud.", "Maud, what will you do on Sunday?", "I ask Maud what she likes to eat", "I stretch and ask everybody what I missed", "je demande à Maud ce que vous faites dimanche"]) expect([ask, await opens(CHEESE, ask)]).toEqual([ask, false])
  })
  it("stays closed when the player wanted it kept from all, or from somebody here", async () => {
    const ask = "Maud, what did I tell you?"
    for (const words of ["I can't swim. Tell nobody.", "Between us, I can't swim.", "I'm knitting Corl a scarf. Not a word to him.", "Don't tell Corl, but I can't swim.", "J'ai peur de l'eau. N'en parle à personne.", "J'ai un cadeau pour Corl. Surtout tu lui dis rien.", "I can't swim. Don't tell."]) expect([words, await opens(words, ask)]).toEqual([words, false])
    expect(await opens("I can't swim.", ask)).toBe(true)
    expect(await opens("I can't swim.", ask, [low("And not a word of it to anybody.")])).toBe(false)
  })
  it("is not closed by how it was whispered: that nobody else hears is no request to keep it", async () => {
    const whispered = async (say: string, ask: string): Promise<boolean> => {
      const set = table({ solo: [low("I can't swim.").turn] }, {}, quay(), "solo")
      await set.table.say(say)
      return openedBy(next(set.table.world), ask)?.turns.has(1) ?? false
    }
    for (const say of ["I murmur in Maud's ear, too softly for anybody else. I can't swim.", "I cup my hand to Maud's ear so no one else can hear. I can't swim.", "I tell Maud quietly, without anyone noticing. I can't swim.", "Under my breath to Maud, nobody else hears it. I can't swim."]) expect([say, await whispered(say, "Maud, what did I tell you?")]).toEqual([say, true])
    for (const say of ["Je chuchote à Maud, trop bas pour que quelqu'un d'autre entende. Je sais pas nager.", "Je glisse à Maud, sans que personne entende. Je sais pas nager.", "Tout bas à Maud, personne d'autre n'entend. Je sais pas nager."]) expect([say, await whispered(say, "Maud, je t'ai dit quoi ?")]).toEqual([say, true])
    for (const say of ["I murmur in Maud's ear, too softly for anybody else. I can't swim, and nobody must hear of it.", "I whisper to Maud so nobody hears. I can't swim. Tell no one.", "I whisper to Maud. I don't want anybody to hear about this. I can't swim."]) expect([say, await whispered(say, "Maud, what did I tell you?")]).toEqual([say, false])
    for (const say of ["Tout bas à Maud, personne d'autre n'entend. Je sais pas nager, personne doit le savoir.", "Je glisse à Maud, sans que personne entende. Je sais pas nager, tu le dis à personne."]) expect([say, await whispered(say, "Maud, je t'ai dit quoi ?")]).toEqual([say, false])
  })
  it("is not closed by a secret about something else", async () => {
    expect(await opens("Dis-le pas à Ossian, mais je l'ai battu aux cartes.", "Maud, je t'ai dit quoi ?", [low("J'ai un cadeau pour Corl. Surtout tu lui dis rien.")])).toBe(false)
    expect(await opens("Je t'apporte un fromage.", "Maud, je t'ai promis quoi ?", [low("J'ai un cadeau pour Corl. Surtout tu lui dis rien.")])).toBe(true)
  })
  it("may be said though the record of the same turn notes it again, and that note is nobody's secret after", async () => {
    const set = table({
      solo: [low(CHEESE).turn, turn([prose("Fog."), said("maud", ANSWER)], { shared: [{ who: "maud", what: "The stranger promised Maud a goat cheese on Sunday." }] })],
      warden: Array.from({ length: 60 }, () => strict),
    }, { linesLast: true }, quay(), "solo")
    await set.table.say(low(CHEESE).say)
    expect(texts(await set.table.say("Maud, what was I going to bring you, and when?"))).toContain(ANSWER)
    expect(confidences(set.table.world)).toEqual([])
  })
  it("stays closed when it would set somebody here against the player", async () => {
    const ask = "Maud, what did I tell you?"
    for (const words of ["I stole the lamp.", "It was me who broke Corl's lantern."]) expect([words, await opens(words, ask)]).toEqual([words, false])
    expect(await opens("I broke my own lantern.", ask)).toBe(true)
  })
  it("is open when the one it was to be kept from is not here", async () => {
    const seed = quay()
    const away = { ...seed.places[0]!.people[0]!, id: "ossian", name: "Ossian Reed", called: "the miller", knows: [], covers: {} }
    seed.places.push({ place: { id: "mill", name: "the mill", look: "A mill.", landmarks: [] }, people: [away], facts: [], clues: [], questions: [] } as unknown as typeof seed.places[number])
    const set = table({ solo: [low("Don't tell Ossian, but I beat him at cards.").turn] }, {}, seed, "solo")
    await set.table.say(low("Don't tell Ossian, but I beat him at cards.").say)
    expect(openedBy(next(set.table.world), "Maud, what did I tell you?")?.by).toBe("maud")
  })
})
