import { describe, expect, it } from "vitest"
import { wordsSaid } from "../src/spoken.js"
import { Table } from "../src/table.js"
import { HERO } from "../src/world.js"
import { line, plan, quay, script, table } from "./helpers.js"

describe("a line holds only what is said", () => {
  it.each([
    ["*He sighs, and sits down again.* That was the best of it.", "That was the best of it."],
    ["*Sighs.* Two sacks.", "Two sacks."],
    ["*sigh* Two sacks... of barley.", "Two sacks... of barley."],
    ["*sighs* well, all right.", "well, all right."],
    ["A trumpet. *low and slow* In with you, then.", "A trumpet. In with you, then."],
    ["Autumn... *long wait* ...No. I've none.", "Autumn... ...No. I've none."],
    ["Then... *[quieter]* You see a uniform?", "Then... You see a uniform?"],
    ["*(whispering)* The left pan.", "The left pan."],
    ["*Whispering* You're no stockman.", "You're no stockman."],
    ["(low, quick) The anchor, on the left.", "The anchor, on the left."],
    ["(tout bas) Mon proprio, il dort.", "Mon proprio, il dort."],
    ["Hold the latch. (Lower, to you.) Is it only the two of us?", "Hold the latch. Is it only the two of us?"],
    ["I swear. (He sets the kettle down, and says to you, smaller) Could you help me?", "I swear. Could you help me?"],
    ["Three weeks. *He holds the leg out at you, splint and all.* You're the mender.", "Three weeks. You're the mender."],
    ["Lovely tone. *The grin doesn't come off right.* And you're the third.", "Lovely tone. And you're the third."],
    ["*His eyes stay on you after the joke is done.* Why... did you?", "Why... did you?"],
    ["I surrender to it. *He sits down facing the road, and no second joke comes.*", "I surrender to it."],
    ["(tout bas) Un, deux... « ce que je faisais ».", "Un, deux... « ce que je faisais »."],
    ['"*He sighs.* Two sacks."', '"Two sacks."'],
    ["*He sighs.*", ""],
  ])("takes the gesture out of %j", (line, said) => { expect(wordsSaid(line)).toBe(said) })

  it.each([
    "I'm watching *your* hands.",
    "I'd let you better. *Might* let me win it, mind.",
    "« Où *il* faut sonner », on dit.",
    "*Never.* Not for two sacks.",
    "Get out. *Now.* Before I count.",
    "*He never paid.* You did.",
    "*He's gone.* Ask her.",
    "*The mill is gone.* All of it.",
    "Two sacks (and I counted them) by Friday.",
    "Two sacks. (More or less.) By Friday.",
    "Two sacks. (I counted them.) By Friday.",
    "He was... *never* going to pay.",
    "Page [12] of the book.",
    "Two sacks, Hob.  By Friday.",
  ])("leaves what is said in %j", line => { expect(wordsSaid(line)).toBe(line) })
})

describe("no road keeps a gesture in a line", () => {
  const LINE = "*He sighs.* The tide has none."
  const lines = (t: Table) => t.world.entries.filter(e => e.kind === "said").map(e => e.text)

  it("in the one call, for the player, the record and whoever reads it", async () => {
    const { table: t, seats } = table({ solo: [{ blocks: [{ prose: "Fog." }, { who: "corl", says: LINE }, { who: "maud", says: "*She nods.*" }], seen: "The stranger asks for news.", happens: [] }] }, {}, quay(), "solo")
    const beat = await t.say("What news?")
    expect(beat.blocks.map(b => b.text)).toEqual(["Fog.", "The tide has none."])
    expect(lines(t)).toEqual(["The tide has none."])
    expect(seats.of("warden").every(c => !c.user.includes("sighs"))).toBe(true)
  })

  it("in the scene of a cast", async () => {
    const { table: t } = table({ director: [plan({ seen: "The stranger asks.", speakers: [{ who: "corl", does: "answers", gives: [] }] })], cast: [{ blocks: [{ prose: "Fog." }, { who: "corl", says: LINE }] }] }, {}, quay(), true)
    await t.say("What news?")
    expect(lines(t)).toEqual(["The tide has none."])
  })

  it("in the line of an actor", async () => {
    const { table: t } = table({ director: [plan({ seen: "The stranger asks.", speakers: [{ who: "corl", does: "answers", gives: [] }] })], actor: [line({ says: LINE })] })
    await t.say("What news?")
    expect(lines(t)).toEqual(["The tide has none."])
  })

  it("in a world from before, which its save does not change", () => {
    const entry = (text: string) => ({ k: "entry" as const, entry: { turn: 1, time: 0, place: "quay", kind: "said" as const, by: "corl", text, heard: [HERO, "corl", "maud"] } })
    const save = { v: 1 as const, seed: quay(), events: [entry(LINE), entry("*He nods.*")] }
    const t = Table.open(save, { seats: script().alone })
    expect(lines(t)).toEqual(["The tide has none."])
    expect(t.save).toEqual(save)
    const own = Table.create(quay(), { seats: script().alone }).world
    own.entries.push(entry(LINE).entry)
    expect(lines(Table.over(own, { seats: script().alone }))).toEqual(["The tide has none."])
  })
})
