import { describe, expect, it, vi } from "vitest"
import { z } from "zod"
import type { Plan } from "../src/agents/director.js"
import { vet } from "../src/plan.js"
import type { Rules } from "../src/rules.js"
import { twoDice } from "../src/rules.js"
import { Table, replay } from "../src/table.js"
import { apply, found, HERO, knows, truth, type Pending } from "../src/world.js"
import { carries, playerView } from "../src/view.js"
import type { Provider } from "../src/seat.js"
import { check, line, plan, quay, script, table } from "./helpers.js"

const bribe = quay().places[0]!.facts.find(f => f.id === "quay.bribe")!

describe("a turn", () => {
  it("shows the lines as they were spoken, and lets those who were there remember them", async () => {
    const { table: t, seats } = table({
      director: [plan({ seen: 'The stranger asks: "What is wrong?"', speakers: [{ who: "maud", does: "gives", gives: ["quay.lamp"] }] })],
      actor: [line({ says: "My nephew went to the green lamp. He never came back.", tells: ["quay.lamp"], stance: "warm" })],
      chronicler: [{ facts: [], claims: [], told: ["quay.lamp"], gained: [], lost: [] }],
    })
    const beat = await t.say("What is wrong?")
    expect(beat.blocks).toContainEqual({ kind: "line", by: "maud", name: "the dockhand", text: "My nephew went to the green lamp. He never came back." })
    expect(knows(t.world, HERO, "quay.lamp")).toBe(true)
    expect(knows(t.world, "corl", "quay.lamp")).toBe(true) // it was said out loud
    expect(t.world.people["maud"]!.stance).toBe("warm")
    expect(seats.of("actor")[0]!.user).toContain('The stranger asks: "What is wrong?"')
  })

  it("keeps a whisper from the man beside them", async () => {
    const { table: t, seats } = table({
      director: [
        plan({ seen: "The stranger whispers to Maud: \"Tell me.\"", seenBy: ["maud"], speakers: [{ who: "maud", does: "gives", gives: ["quay.lamp"] }] }),
        plan({ seen: "The stranger asks the watchman about a boy.", speakers: [{ who: "corl", does: "answers", gives: [] }] }),
      ],
      actor: [line({ says: "Arno went to the green lamp.", tells: ["quay.lamp"] })],
    })
    await t.say("I whisper to her: tell me.")
    await t.say("I ask the watchman about a boy.")
    expect(knows(t.world, "corl", "quay.lamp")).toBe(false)
    const asked = seats.of("actor", "corl")[0]!
    expect(asked.user).not.toMatch(/Arno|whispers|went to the/)
  })

  it("tells an actor that what it remembers happened, and to say it when asked", async () => {
    const { table: t, seats } = table({ director: [plan({ speakers: [{ who: "maud", does: "answers", gives: [] }] })] })
    await t.say("What is your family name? I had it and I lost it.")
    const { system } = seats.of("actor")[0]!
    expect(system).toContain("<remembers> and <knows> happened")
    expect(system).toContain("say the thing itself")
  })
  it("never puts a secret in the prompt of an actor who keeps it, or of the narrator", async () => {
    const { table: t, seats } = table({ director: [plan({ seen: "The stranger asks about tonight.", speakers: [{ who: "corl", does: "dodges", gives: [] }] })] })
    await t.say("What are you hiding?")
    for (const c of [...seats.of("actor"), ...seats.of("narrator"), ...seats.of("chronicler")]) for (const tell of [bribe.text, ...bribe.tells, "drugged"]) expect(c.user).not.toContain(tell)
    expect(seats.of("actor")[0]!.user).toContain("Yawns and looks at the water")
    expect(seats.of("director")[0]!.user).toContain(bribe.text)
  })

  it("drops a line the warden stops, and has the actors start over without it", async () => {
    const said = "The watchman pats the silver he got for looking away."
    const { table: t, seats } = table({
      director: [plan({ seen: "The stranger waits.", happens: [said, "A gull lands."], speakers: [{ who: "maud", does: "reacts", gives: [] }] })],
      warden: [{ leaks: [{ line: 1, fact: "quay.bribe" }] }],
    })
    await t.say("I wait.")
    expect(seats.of("actor", "maud")).toHaveLength(2)
    expect(seats.of("actor", "maud")[1]!.user).not.toContain(said)
    expect(seats.of("narrator")[0]!.user).not.toContain(said)
    expect(seats.of("narrator")[0]!.user).toContain("A gull lands.")
    expect(JSON.stringify(t.world.entries)).not.toContain(said)
    expect(t.world.entries.filter(e => e.by === "maud")).toHaveLength(1)
  })

  it("answers a question to the Game Master and changes nothing else", async () => {
    const { table: t, seats } = table({ director: [plan({ heard: "question-to-gm", answer: "It is night." })] })
    const beat = await t.say("GM, what time is it?")
    expect(beat).toMatchObject({ answer: "It is night.", blocks: [] })
    expect(t.world.entries).toEqual([])
    expect(seats.of("narrator")).toHaveLength(0)
  })

  it("finds a clue once, and closes what it speaks against", async () => {
    const { table: t } = table({ director: [plan({ seen: "The stranger listens at the crates.", clues: ["quay.c-scrape"] }), plan({ clues: ["quay.c-list"] })] })
    const beat = await t.say("I listen at the crates.")
    expect(beat.clues).toEqual(["From somewhere behind the boards comes a small, regular scraping."])
    expect((await t.say("I look under the seat.")).clues).toEqual([])
    expect(truth(t.world, "quay.enlisted")).toBe("false")
    expect(playerView(t.world).journal).toEqual(beat.clues)
  })
})

describe("a check", () => {
  it("wins what it was for, by the voice of the one who had it", async () => {
    const { table: t, seats } = table({
      director: [plan({ seen: "The stranger leans on him.", check: check() })],
      actor: [line({ says: "Ten silver. For one crate. I never looked.", tells: ["quay.bribe"] })],
      chronicler: [{ facts: [], claims: [], told: [], gained: [], lost: [] }, { facts: [], claims: [], told: ["quay.bribe"], gained: [], lost: [] }],
    })
    const asked = await t.say("Talk, or I throw you in.")
    expect(asked.pending).toEqual({ kind: "check", tries: "Lean on the watchman", why: "He is bigger than you.", trait: null, skill: "Intimidate" })
    expect(JSON.stringify(playerView(t.world))).not.toMatch(/medium|quay\.bribe|gives up/)
    const beat = await t.roll()
    expect(beat.roll).toBe("6 + 6 + 1 = 13")
    expect(beat.pending).toBeNull()
    expect(knows(t.world, HERO, "quay.bribe")).toBe(true)
    expect(seats.of("actor")[0]!.user).toContain(bribe.text)
    await expect(t.roll()).rejects.toThrow("no check is open")
  })
  it("gives nothing on a failure, and the actor is still not told the secret", async () => {
    const { table: t, seats } = table({ director: [plan({ check: check() })] }, { random: () => 0 })
    await t.say("Talk.")
    await t.roll()
    expect(knows(t.world, HERO, "quay.bribe")).toBe(false)
    expect(seats.of("actor")[0]!.user).not.toContain(bribe.text)
    expect(seats.of("narrator").at(-1)!.user).toContain("Someone on the ship lifts a lantern.")
  })
  it("lays bare what was open, on the thing itself", async () => {
    const { table: t, seats } = table({ director: [plan({ check: check({ on: "quay.crates", wins: ["quay.c-slat", "quay.taken"] }) })] })
    await t.say("I pry the crate open.")
    await t.roll()
    expect(truth(t.world, "quay.taken")).toBe("true")
    expect(truth(t.world, "quay.hiding")).toBe("false")
    expect(seats.of("narrator").at(-1)!.user).toContain("nailed into a crate")
  })
  it("shows those who are there what it lays bare, and brings out who was hidden", async () => {
    const opens = plan({ check: check({ on: "quay.crates", wins: ["quay.taken"], onlooker: "maud" }) })
    const { table: t, seats } = table({ director: [opens, plan({ speakers: [{ who: "arno", does: "reacts", gives: [] }] })] })
    await t.say("I pry the crate open.")
    expect(t.world.people["arno"]!.place).toBeNull()
    await t.roll()
    expect(seats.of("actor", "maud")[0]!.user).toContain("nailed into a crate")
    expect(t.world.people["arno"]!.place).toBe("quay")
    expect(t.world.knows["corl"]!["quay.taken"]).toBeDefined()
    await t.say("Are you hurt?")
    expect(seats.of("actor", "arno")[0]!.user).toContain("nailed into a crate")
  })
  it("ends unseen when it was tried unseen", async () => {
    const { table: t } = table({ director: [plan({ seenBy: [], check: check({ on: "quay.crates", wins: ["quay.taken"], onlooker: "maud" }) })] })
    await t.say("While nobody looks, I pry the crate open.")
    await t.roll()
    expect(t.world.knows["corl"]!["quay.taken"]).toBeUndefined()
    expect(t.world.entries.filter(e => e.heard.includes("maud"))).toEqual([])
  })
  it("is not thrown again until the hero knows more", async () => {
    const again = () => plan({ check: check() })
    const { table: t } = table({ director: [again(), again(), again(), plan({ clues: ["quay.c-purse"] }), again()] }, { random: () => 0 })
    await t.say("Talk.")
    await t.roll()
    expect((await t.say("Talk!")).pending).toBeNull()
    await t.say("I look at his purse.")
    expect((await t.say("Who paid you?")).pending?.kind).toBe("check")
  })
  it("stays open while the hero talks", async () => {
    const { table: t } = table({ director: [plan({ check: check() }), plan({ seen: "The stranger asks his name." }), plan({ dropsCheck: true })] })
    await t.say("Talk.")
    expect((await t.say("What is your name?")).pending?.kind).toBe("check")
    expect((await t.say("Forget it.")).pending).toBeNull()
  })
})

describe("a screen of the host's own", () => {
  const rules: Rules = { ...twoDice, screens: [{ id: "fight", when: "Somebody attacks." }] }
  it("waits for its result and tells it", async () => {
    const { table: t, seats } = table({ director: [plan({ handoff: { screen: "fight", against: "corl", why: "He swings.", goal: "Get to the door." } })] }, { rules })
    expect((await t.say("I hit him.")).pending).toMatchObject({ kind: "handoff", screen: "fight" })
    await expect(t.say("And now?")).rejects.toThrow(/fight screen is open/)
    await t.resolve({ happened: ["The stranger knocked the watchman out."], harmed: [{ who: "corl", state: "hurt" }] })
    expect(t.world.people["corl"]!.state).toBe("hurt")
    expect(seats.of("narrator").at(-1)!.user).toContain("knocked the watchman out")
    expect(t.world.entries.at(-1)!.heard).toContain("maud")
  })
})

describe("time and powers", () => {
  it("lets a faction act on the hours that passed, and shows its sign when the hero is there", async () => {
    const { table: t, seats } = table({ director: [plan({ seen: "The stranger waits.", hours: 4 }), plan({ seen: "The stranger looks around." })] })
    await t.say("I wait four hours.")
    expect(seats.of("faction", "tidemen")).toHaveLength(2)
    expect(t.world.factions["tidemen"]!.scheme.at).toBe(2)
    expect(JSON.stringify(playerView(t.world))).not.toContain("muffled")
    await t.say("What do I see?")
    expect(seats.of("narrator").at(-1)!.user).toContain("Something bumps softly against the quay steps")
    expect(t.world.due).toEqual([])
  })
  it("puts a rumour about, which people there can repeat", async () => {
    const { table: t, seats } = table({
      director: [plan({ hours: 2 }), plan({ hours: 1 }), plan({ speakers: [{ who: "maud", does: "answers", gives: [] }] })],
      faction: [{ move: "spread", rumour: "They say the stranger drowned her own brother.", place: "quay" }],
    })
    await t.say("I wait."); await t.say("I wait."); await t.say("What do they say of me?")
    expect(seats.of("actor", "maud").at(-1)!.user).toContain("drowned her own brother")
    expect(seats.of("actor", "maud").at(-1)!.user).not.toContain("Tidemen")
  })
})

describe("a journey", () => {
  it("lets the people of the other end answer, and keeps a sign for the hero's return", async () => {
    const to = (id: string, then: string | null, who?: string) =>
      plan({ seen: "The stranger leaves.", hours: 3, travel: { to: id, somewhereNew: null, then }, speakers: who === undefined ? [] : [{ who, does: "answers", gives: [] }] })
    const { table: t, seats } = table({ director: [to("inn", "The stranger asks for a bed.", "ysolde"), to("quay", null)], actor: [line({ says: "Two coppers." })] })
    const beat = await t.say("I go to the inn and ask for a bed.")
    expect(beat.blocks.at(-1)).toMatchObject({ kind: "line", by: "ysolde", text: "Two coppers." })
    expect(seats.of("actor", "ysolde")[0]!.user).toContain("asks for a bed")
    expect(t.world.entries.find(e => e.text.includes("asks for a bed"))!.heard).toEqual(["hero", "ysolde"])
    expect(t.world.due).toHaveLength(1)
    await t.say("I go back.")
    expect(seats.of("narrator").at(-1)!.user).toContain("bumps softly against the quay steps")
  })
})

describe("a place nobody wrote", () => {
  const mill = {
    place: { id: "mill", name: "The Slack Mill", look: "A mill with still sails.", landmarks: [{ id: "mill.stone", name: "the millstone", look: "Cold, and wet." }] },
    facts: [{ id: "mill.f1", text: "The miller grinds bones for the tanner at night.", tells: ["grinds bones"], about: ["mill.bram"] }],
    people: [{ id: "mill.bram", name: "Bram", called: "the miller", look: "A pale man in flour.", voice: "Slow.", wants: "Quiet.", fears: "Visitors.", stance: "wary", knows: ["mill.f1"], covers: [{ fact: "mill.f1", cover: "Stands in front of the stone." }] }],
    questions: [], clues: [{ id: "mill.c1", at: "mill.stone", text: "The flour in the groove is grey.", fits: ["mill.f1"], free: true }],
  }
  const go = () => plan({ seen: "The stranger leaves for the mill.", travel: { to: null, somewhereNew: "the old mill", then: null }, hours: 1 })
  it("is written, checked and then entered", async () => {
    const { table: t, seats } = table({ director: [go()], architect: [{ ...mill, people: [{ ...mill.people[0], look: "A man who grinds bones." }] }, mill] })
    await t.say("I go to the old mill.")
    expect(seats.of("architect")).toHaveLength(2)
    expect(seats.of("architect")[1]!.user).toContain('the tell "grinds bones"')
    expect(t.world.here).toBe("mill")
    expect(t.world.people["mill.bram"]).toMatchObject({ place: "mill", covers: { "mill.f1": "Stands in front of the stone." } })
    expect(seats.of("narrator")[0]!.user).toContain("The Slack Mill")
    expect(seats.of("narrator")[0]!.user).not.toContain("grinds bones")
  })
  it.each(["INN", "up to INN, by the low road", "INN."])("is not written a second time when the world has it unseen: %j", async words => {
    const inn = quay().places.find(p => p.place.id === "inn")!.place.name
    const { table: t, seats } = table({ director: [plan({ seen: "The stranger leaves.", travel: { to: null, somewhereNew: words.replace("INN", inn), then: null }, hours: 1 })] })
    await t.say("I go to the inn.")
    expect(seats.of("architect")).toHaveLength(0)
    expect(t.world.here).toBe("inn")
  })
  it("is another one when its words only start from a place of the world", () => {
    const inn = quay().places.find(p => p.place.id === "inn")!.place.name
    for (const where of [`the cellar behind ${inn}`, `${inn} Hill`]) expect(vet(found(quay()), plan({ travel: { to: null, somewhereNew: where, then: null } }), twoDice).plan.travel?.to).toBeNull()
  })
  it("is not entered when it does not hold together", async () => {
    const bad = { ...mill, clues: [{ ...mill.clues[0], at: "nowhere" }] }
    const { table: t } = table({ director: [go()], architect: [bad, bad] })
    await expect(t.say("I go to the old mill.")).rejects.toThrow(/does not hold together/)
    expect(t.world.here).toBe("quay")
    expect(t.save.events).toEqual([])
  })
})

describe("a save", () => {
  it("is what the events make of the seed, and opens again", async () => {
    const { table: t } = table({ director: [plan({ seen: "x", clues: ["quay.c-scrape"], hours: 5 })], chronicler: [{ facts: [{ text: "The lid of one crate is broken.", about: ["quay.crates"] }], claims: [], told: [], gained: ["a nail"], lost: [] }] })
    await t.say("I break a crate.")
    expect(replay(t.save.seed, t.save.events)).toEqual(t.world)
    const again = Table.open(JSON.parse(JSON.stringify(t.save)), { seats: script().provider })
    expect(again.world).toEqual(t.world)
    expect(again.world.hero.items).toContain("a nail")
    expect(knows(again.world, HERO, "turn1.1")).toBe(true)
  })
  it("does not move when a call fails", async () => {
    const { table: t } = table({ director: [plan({ hours: 5 })], narrator: [() => { throw new Error("offline") }] })
    const before = t.world
    await expect(t.say("I look.")).rejects.toThrow("narrator: offline")
    expect(t.world).toEqual(before)
    await t.say("I look.") // and the table is not stuck
    expect(t.world.turn).toBe(1)
  })
  it("keeps the beat when only the record keeping fails", async () => {
    const { table: t, troubles } = table({ chronicler: [() => { throw new Error("offline") }] })
    await t.say("I look.")
    expect(t.world.beats).toHaveLength(1)
    expect(troubles).toHaveLength(1)
  })
  it("takes a turn back, with all it changed", async () => {
    const { table: t } = table({ director: [plan({ hours: 1 }), plan({ clues: ["quay.c-scrape"], hours: 5 })] })
    await t.say("One.")
    const before = t.world
    await t.say("Two.")
    expect(await t.undo()).toBe(true)
    expect(t.world).toEqual(before)
    await t.undo()
    expect(await t.undo()).toBe(false)
  })
  it("plays one request once", async () => {
    const { table: t, seats } = table()
    const [a, b] = await Promise.all([t.say("I look.", "r1"), t.say("I look.", "r1")])
    expect(b).toEqual(a)
    expect(seats.of("director")).toHaveLength(1)
    await expect(t.say("Something else.", "r1")).rejects.toThrow(/other words/)
  })
  it("shows the beat before the record is tidied", async () => {
    const order: string[] = []
    const onBeat = vi.fn(() => order.push("beat"))
    const { table: t } = table({ chronicler: [() => { order.push("chronicler"); return { facts: [], claims: [], told: [], gained: [], lost: [] } }] }, { onBeat })
    await t.say("I look.")
    expect(order).toEqual(["beat", "chronicler"])
  })
})

describe("the record of a scene", () => {
  it("keeps what somebody claimed apart from what is so", async () => {
    const { table: t } = table({
      director: [plan({ speakers: [{ who: "maud", does: "answers", gives: [] }] })], actor: [line({ says: "He never came home." })],
      chronicler: [{ facts: [], claims: [{ by: "maud", text: "Her nephew never came home." }], told: [], gained: [], lost: [] }],
    })
    await t.say("What is wrong?")
    const view = playerView(t.world)
    expect(view.told).toEqual([{ by: "the dockhand", text: "Her nephew never came home." }])
    expect(view.journal).toEqual([])
  })
  it("tells the narrator nobody's name before the hero has heard it", async () => {
    const { table: t, seats } = table({ director: [plan({ happens: ["Corl drops his lamp. Corl swears."] })] })
    await t.say("I wait.")
    expect(seats.of("narrator")[0]!.user).toContain("The tall watchman drops his lamp. The tall watchman swears.")
  })
  it("names the hero only to those who heard the name", async () => {
    const ask = plan({ speakers: [{ who: "maud", does: "answers", gives: [] }] })
    const { table: t, seats } = table({ director: [plan({ seen: "The stranger breaks the lamp." }), ask], chronicler: [{ facts: [{ text: `${quay().hero.name} broke the lamp.`, about: [] }], claims: [], told: [], gained: [], lost: [] }] })
    await t.say("I break the lamp.")
    await t.say("Well?")
    const { user } = seats.of("actor")[0]!
    expect(user).toContain("The stranger broke the lamp")
    expect(user).not.toContain(quay().hero.name)
  })
})

describe("a world the host keeps", () => {
  it("is played for one move, and says what changed", async () => {
    const seats = script({
      director: [plan({ check: check({ on: "Corl" }), host: { edges: 1 } } as Partial<Plan>)],
    })
    const world = found(quay())
    world.due.push({ place: "quay", text: "A bell rings out on the water." }, { place: "quay", text: "His boots are new.", quiet: true })
    const asked: string[] = []
    const rules: Rules = {
      ...twoDice, travels: false, trustOpens: false,
      host: { fields: z.object({ edges: z.number() }), rules: '- "edges": how much helps.', shows: () => "<pace>slow</pace>", problems: p => { asked.push(p.check!.on); return [] } },
    }
    const t = Table.over(world, { seats: seats.provider, rules })
    const beat = await t.say("I lean on him.")
    expect(beat.pending?.kind).toBe("check")
    expect(asked).toEqual(["corl"]) // names are ids by then
    expect(t.changes).toContainEqual({ k: "host", value: { edges: 1 } })
    expect(world.turn).toBe(0) // the one given is left as it was
    const [director] = seats.of("director")
    expect(director!.system).toContain("how much helps")
    expect(director!.system).not.toContain("warm or loyal")
    expect(director!.user).toContain("<pace>slow</pace>")
    expect(JSON.stringify(director!.schema)).toContain("edges")
    expect(seats.of("narrator")[0]!.user).toContain("His boots are new.")
    expect(t.world.entries.some(e => e.text === "His boots are new.")).toBe(false)
    expect(() => t.save).toThrow(/host keeps/)
    await expect(t.undo()).rejects.toThrow(/host keeps/)
  })
  it("keeps a secret from a friend, when the game says so", () => {
    const w = apply(found(quay()), [{ k: "stance", who: "corl", to: "loyal" }])
    const gives = plan({ speakers: [{ who: "corl", does: "gives", gives: ["quay.bribe"] }] })
    expect(vet(w, gives, twoDice).problems).toEqual([])
    expect(vet(w, gives, { ...twoDice, trustOpens: false }).problems).toHaveLength(1)
    expect(vet(w, plan({ travel: { to: "inn", somewhereNew: null, then: null } }), { ...twoDice, travels: false }).plan.travel).toBeNull()
  })
  it("asks for the lines last when the page shows them last", async () => {
    const mixed = { blocks: [{ prose: null, line: 1 }, { prose: "Then fog.", line: null }] }
    const { table: t, seats } = table({
      director: [plan({ speakers: [{ who: "maud", does: "answers", gives: [] }] })], narrator: [mixed, { blocks: [{ prose: "Fog.", line: null }, { prose: null, line: 1 }] }],
    }, { linesLast: true })
    const beat = await t.say("Well?")
    expect(seats.of("narrator")).toHaveLength(2)
    expect(beat.blocks.map(b => b.kind)).toEqual(["prose", "line"])
  })
  it("shows on a roll what was due", async () => {
    const world = found(quay())
    world.pending = { kind: "check", ...check(), stakes: { won: "w", lost: "l", cost: "", boon: "" }, seenBy: null } as Pending
    world.due.push({ place: "quay", text: "A bell rings out on the water." })
    const seats = script()
    await Table.over(world, { seats: seats.provider, random: () => 0.99 }).roll()
    expect(seats.of("narrator")[0]!.user).toContain("A bell rings")
  })
})

describe("what the chronicler keeps", () => {
  const seen = { facts: [{ text: "The lid of one crate is broken.", about: ["quay.crates"] }], claims: [], told: [], gained: [], lost: [] }
  const toMaud = () => plan({ seen: "The stranger whispers to Maud.", seenBy: ["maud"], speakers: [{ who: "maud", does: "answers", gives: [] }] })
  const holders = (w: Table["world"]) => ["hero", "maud", "corl"].filter(m => knows(w, m, "turn1.1"))

  it("is known only to the listener of a whisper", async () => {
    const { table: t, seats } = table({
      director: [toMaud(), plan({ seen: "The stranger turns to both.", speakers: [{ who: "corl", does: "answers", gives: [] }, { who: "maud", does: "answers", gives: [] }] })],
      chronicler: [seen],
    })
    await t.say("I whisper.")
    expect(holders(t.world)).toEqual(["hero", "maud"])
    await t.say("Well?")
    expect(seats.of("actor", "corl")[0]!.user).not.toContain("lid of one crate")
    expect(seats.of("actor", "maud")[1]!.user).toContain("lid of one crate")
  })
  it("is known to all who heard a public turn", async () => {
    const { table: t } = table({ director: [plan({ seen: "The stranger breaks a lid." })], chronicler: [seen] })
    await t.say("I break a lid.")
    expect(holders(t.world)).toEqual(["hero", "maud", "corl"])
  })
  it("of a private roll is known to those who saw it, even when nothing was written", async () => {
    const nothing = check({ on: "quay.crates", wins: [], won: "", cost: "", boon: "" })
    for (const c of [check({ on: "quay.crates", wins: [] }), nothing]) {
      const { table: t } = table({ director: [plan({ seenBy: ["maud"], check: c })], chronicler: [{ facts: [], claims: [], told: [], gained: [], lost: [] }, seen] })
      await t.say("Unseen by him, I try the lid.")
      await t.roll()
      expect(["hero", "maud", "corl"].filter(m => knows(t.world, m, "turn2.1"))).toEqual(["hero", "maud"])
    }
  })
  const leave = plan({ seen: "The stranger mutters and leaves.", travel: { to: "inn", somewhereNew: null, then: "The stranger asks for a bed." } })
  const about = (...ids: string[]) => ({ facts: [{ text: "A lid is broken.", about: ids }], claims: [], told: [], gained: [], lost: [] })

  it.each([["the place", "inn", true], ["a landmark", "inn.bar", true], ["somebody there", "ysolde", true], ["the hero", "hero", false], ["what was left behind", "quay.crates", false], ["nothing", "", false]])(
    "of a journey reaches the people met only when it is about %s", async (_, id, got) => {
      const { table: t } = table({ director: [leave], chronicler: [about(id)] })
      await t.say("I go.")
      expect(knows(t.world, "ysolde", "turn1.1")).toBe(got)
      expect(knows(t.world, "corl", "turn1.1")).toBe(false)
    })
  it("of a journey reaches a follower only when they heard all of it, at both places", async () => {
    const follows = plan({ moves: [{ who: "corl", to: null, follows: true }] })
    for (const [seenBy, got] of [[null, true], [["maud"], false]] as const) {
      const { table: t } = table({
        director: [follows, plan({ seen: "The stranger leaves.", seenBy: seenBy === null ? null : [...seenBy], travel: { to: "inn", somewhereNew: null, then: "The stranger asks for a bed." } })],
        chronicler: [{ facts: [], claims: [], told: [], gained: [], lost: [] }, about("inn")],
      })
      await t.say("Come."); await t.say("I go.")
      expect(knows(t.world, "corl", "turn2.1")).toBe(got)
    }
  })
  it.each([["a companion who came along", ["corl"]], ["a companion and the place", ["corl", "inn"]]])("of what was done before leaving does not reach the people met when it is about %s", async (_, ids) => {
    const { table: t } = table({
      director: [plan({ moves: [{ who: "corl", to: null, follows: true }] }), plan({ seen: "The stranger hits Corl behind the crates.", seenBy: ["corl"], travel: { to: "inn", somewhereNew: null, then: "The stranger asks for a bed." } })],
      chronicler: [{ facts: [], claims: [], told: [], gained: [], lost: [] }, about(...ids)],
    })
    await t.say("Come."); await t.say("I break his hand, then we go to the inn.")
    expect(["hero", "corl", "ysolde"].filter(m => knows(t.world, m, "turn2.1"))).toEqual(["hero", "corl"])
  })
})

describe("a new fact that could say too much", () => {
  const facts = quay().places[0]!
  const lamp = facts.facts.find(f => f.id === "quay.lamp")!.text
  const keep = (text: string) => ({ facts: [{ text, about: [] }], claims: [], told: [], gained: [], lost: [] })
  const corl = () => plan({ seen: "The stranger turns to him.", speakers: [{ who: "corl", does: "answers", gives: [] }] })

  it("goes to the hero alone when the beat has clues", async () => {
    const { table: t } = table({ director: [plan({ seen: "The stranger listens.", clues: ["quay.c-scrape"] })], chronicler: [keep("Something alive is in the crates.")] })
    await t.say("I listen.")
    expect(t.world.knows["maud"]!["turn1.1"]).toBeUndefined()
    expect(knows(t.world, HERO, "turn1.1")).toBe(true)
  })
  it.each([["the text", `The hero learned this: ${lamp}`], ["a tell", "Somebody said the boy went to the green lamp at dawn."]])("goes to the hero alone when it holds %s of a fact a witness lacks", async (_, text) => {
    const { table: t, troubles } = table({
      director: [plan({ seen: "The stranger asks her.", speakers: [{ who: "maud", does: "gives", gives: ["quay.lamp"] }] }), corl()],
      actor: [line({ says: "Fine night.", lying: true }), line({ says: "Fine night.", lying: true })], chronicler: [{ facts: [], claims: [], told: [], gained: [], lost: [] }, keep(text)],
    })
    await t.say("Where is he?")
    await t.say("Well?")
    expect(knows(t.world, HERO, "turn2.1")).toBe(true)
    expect(t.world.knows["corl"]!["turn2.1"]).toBeUndefined()
    expect(t.world.knows["maud"]!["turn2.1"]).toBeUndefined()
    await t.say("And now?")
    expect(troubles).toEqual([])
  })
  it("goes to the hero alone when it quotes a fact that the faction of a witness lacks", async () => {
    const bought = `The watchman admitted it: ${bribe.text}`
    const { table: t, troubles } = table({
      director: [plan({ check: check() }), plan({ seen: "The stranger waits." }), plan({ hours: 5 }), plan({ hours: 5 })],
      actor: [line({ says: "I was paid ten silver.", tells: ["quay.bribe"] })],
      chronicler: [keep("A gull."), keep("A rope."), { ...keep(bought), facts: [{ text: bought, about: ["corl"] }] }],
    })
    await t.say("Talk."); await t.roll(); await t.say("one"); await t.say("two"); await t.say("three")
    expect(troubles).toEqual([])
    expect(t.world.factions["tidemen"]!.scheme.at).toBeGreaterThan(0)
  })
})

describe("a fact is told only when the words carry it", () => {
  const lamp = quay().places[0]!.facts.find(f => f.id === "quay.lamp")!
  const gives = plan({ speakers: [{ who: "maud", does: "gives", gives: ["quay.lamp"] }] })

  it("reads the words for it", () => {
    expect(carries("She went to the green lamp at dawn.", lamp)).toBe(true) // a tell
    expect(carries("Arno, my nephew, went to the green lamp and never came back.", lamp)).toBe(false) // shared words are not the fact
    expect(carries("Fine night for a lamp.", lamp)).toBe(false)
    expect(carries("", lamp)).toBe(false)
  })
  it("ignores an id that the words do not carry", async () => {
    const { table: t } = table({ director: [plan({ speakers: [{ who: "maud", does: "answers", gives: [] }] })], actor: [line({ says: "Fine night.", tells: ["quay.lamp"] })] })
    await t.say("Well?")
    expect(knows(t.world, HERO, "quay.lamp")).toBe(false)
    expect(knows(t.world, "corl", "quay.lamp")).toBe(false)
  })
  it.each([["lies", "Fine night.", true, ["quay.lamp"]], ["says nothing", null, false, ["quay.lamp"]]])("shows the player what was to be given when the speaker %s", async (_, says, lying, tells) => {
    const said = line({ says, does: "shrugs", lying, tells })
    const { table: t } = table({ director: [gives], actor: [said, said] })
    const beat = await t.say("Where is the boy?")
    expect(beat.clues).toEqual([lamp.text])
    expect(knows(t.world, HERO, "quay.lamp")).toBe(true)
    expect(knows(t.world, "corl", "quay.lamp")).toBe(false)
    expect(t.world.names["hero"]).toContain("maud")
  })
  it("counts the words as told when the speaker does not list them", async () => {
    const said = line({ says: "Arno went to the green lamp at dawn." })
    const { table: t } = table({ director: [gives], actor: [said, said] })
    expect((await t.say("Where is the boy?")).clues).toEqual([])
    expect(knows(t.world, HERO, "quay.lamp")).toBe(true)
    expect(knows(t.world, "corl", "quay.lamp")).toBe(true)
  })
  it("adds no clue when the words say it", async () => {
    const { table: t } = table({ director: [gives], actor: [line({ says: "Arno went to the green lamp at dawn.", tells: ["quay.lamp"] })] })
    expect((await t.say("Where is the boy?")).clues).toEqual([])
    expect(knows(t.world, "corl", "quay.lamp")).toBe(true)
  })
})

describe("a fact told in other words", () => {
  const ask = () => plan({ speakers: [{ who: "maud", does: "gives", gives: ["quay.lamp"] }] })
  const heard = (told: string[], facts: { text: string; about: string[] }[] = []) => ({ facts, claims: [], told, gained: [], lost: [] })
  const holders = (w: Table["world"]) => [HERO, "maud", "corl"].filter(m => knows(w, m, "quay.lamp"))

  it.each([
    ["English", "My boy took a job lighting that lantern this morning. Nobody has seen him since."],
    ["French", "Le petit est parti gagner une pièce à la lanterne, ce matin. Pas rentré."],
  ])("is learned when the chronicler finds it in the lines, in %s", async (_, says) => {
    const { table: t, seats } = table({ director: [ask()], actor: [line({ says, tells: ["quay.lamp"] })], chronicler: [heard(["quay.lamp"])] })
    const beat = await t.say("Where is the boy?")
    expect(beat.clues).toEqual([])
    expect(seats.of("chronicler")[0]!.user).toContain("<perhaps-told>\n- quay.lamp (the dockhand): The boy, the dockhand's nephew")
    expect(holders(t.world)).toEqual([HERO, "maud", "corl"])
    expect(replay(t.save.seed, t.save.events)).toEqual(t.world)
  })
  it("is asked about without a name the hero has not heard", async () => {
    const { table: t, seats } = table({ director: [ask()], actor: [line({ says: "My boy left for the lantern.", tells: ["quay.lamp"] })] })
    await t.say("Where is the boy?")
    const asked = /<perhaps-told>[\s\S]*?<\/perhaps-told>/.exec(seats.of("chronicler")[0]!.user)![0]
    expect(asked).not.toMatch(/Arno|Maud/)
  })
  it("is not learned from a denial with the same words", async () => {
    const says = "Arno never went to the green lamp. He never came back for a coin."
    const { table: t } = table({ director: [ask()], actor: [line({ says, tells: ["quay.lamp"] })], chronicler: [heard([])] })
    expect((await t.say("Where is the boy?")).clues).toEqual([])
    expect(holders(t.world)).toEqual(["maud"])
  })
  it("stays with those of a whisper", async () => {
    const { table: t } = table({
      director: [plan({ seenBy: ["maud"], speakers: [{ who: "maud", does: "gives", gives: ["quay.lamp"] }] })],
      actor: [line({ says: "My boy left for the lantern.", tells: ["quay.lamp"] })], chronicler: [heard(["quay.lamp"])],
    })
    await t.say("I whisper: where is the boy?")
    expect(holders(t.world)).toEqual([HERO, "maud"])
  })
  it("counts as told when the chronicler fails", async () => {
    const { table: t, troubles } = table({
      director: [ask()], actor: [line({ says: "My boy left for the lantern.", tells: ["quay.lamp"] })], chronicler: [() => { throw new Error("offline") }],
    })
    await t.say("Where is the boy?")
    expect(holders(t.world)).toEqual([HERO, "maud", "corl"])
    expect(troubles).toHaveLength(1)
  })
  it("takes no answer that leaves `told` out, and counts the fact as told", async () => {
    const without = { facts: [], claims: [], gained: [], lost: [] }
    const { table: t, troubles } = table({ director: [ask()], actor: [line({ says: "My boy left for the lantern.", tells: ["quay.lamp"] })], chronicler: [without, without] })
    await t.say("Where is the boy?")
    expect(holders(t.world)).toEqual([HERO, "maud", "corl"])
    expect(troubles).toHaveLength(1)
  })
  it("costs no second call when the chronicler names something it was not asked about", async () => {
    const { table: t, seats } = table({ chronicler: [heard(["maud"])] })
    await t.say("I wait.")
    expect(seats.of("chronicler")).toHaveLength(1)
  })
  it("keeps the new facts of that turn to the hero when it was not told", async () => {
    const { table: t } = table({
      director: [plan({ seen: "The stranger asks her.", speakers: [{ who: "maud", does: "gives", gives: ["quay.lamp"] }] })], actor: [line({ says: "My boy left for the lantern.", tells: ["quay.lamp"] })],
      chronicler: [heard([], [{ text: "A boy left for a lantern.", about: [] }])],
    })
    await t.say("Where is the boy?")
    expect([HERO, "maud", "corl"].filter(m => knows(t.world, m, "turn1.1"))).toEqual([HERO])
  })
  it("is not kept again as a new fact, told or not", async () => {
    for (const told of [["quay.lamp"], []]) {
      const { table: t } = table({
        director: [ask()], actor: [line({ says: "My boy left for the lantern.", tells: ["quay.lamp"] })],
        chronicler: [heard(told, [{ text: `The dockhand said it: ${quay().places[0]!.facts.find(f => f.id === "quay.lamp")!.text}`, about: [] }])],
      })
      await t.say("Where is the boy?")
      expect(t.world.facts["turn1.1"]).toBeUndefined()
    }
  })
})

describe("every free line of the director", () => {
  const said = "The stranger sees the watchman count his silver for looking away."
  const stops = (needle: string) => (c: { user: string }) => {
    const found = /<lines>\n([\s\S]*?)\n<\/lines>/.exec(c.user)![1]!.split("\n").findIndex(l => l.includes(needle))
    return { leaks: found < 0 ? [] : [{ line: found + 1, fact: "quay.bribe" }] }
  }

  const NEUTRAL = "The stranger does or says something that cannot be made out."
  const thought = "I watch him. I think to myself that I will rob the inn."

  it.each([["stopped", said], ["blank", " "]])("keeps the player's words to the hero when `seen` is %s", async (_, seen) => {
    const { table: t, seats } = table({ director: [plan({ seen, speakers: [{ who: "maud", does: "reacts", gives: [] }] })], warden: [stops(said)] })
    await t.say(thought)
    for (const c of seats.of("actor")) expect(c.user).not.toContain("rob the inn")
    expect(seats.of("actor").at(-1)!.user).toContain(NEUTRAL)
    expect(t.world.entries[0]).toMatchObject({ kind: "did", text: thought, heard: [HERO] })
    expect(t.world.entries[1]).toMatchObject({ kind: "seen", text: NEUTRAL, heard: ["maud", "corl"] })
    expect(t.world.entries.filter(e => e.by === "maud")).toHaveLength(1)
  })
  it("has `seen` read by the warden, with the player's own words beside it", async () => {
    const { table: t, seats } = table({ director: [plan({ seen: said, speakers: [{ who: "maud", does: "reacts", gives: [] }] })], warden: [stops(said)] })
    await t.say("I watch him.")
    const [warden] = seats.of("warden")
    expect(warden!.user).toContain("<player-wrote>\nI watch him.\n</player-wrote>")
    expect(warden!.system).toContain("not a leak")
    expect(seats.of("actor")).toHaveLength(2)
    expect(seats.of("actor")[1]!.user).not.toContain(said)
    expect(JSON.stringify(t.world.entries)).not.toContain(said)
  })
  it.each([["stopped", "The stranger tells them the watchman was bought."], ["empty", ""]])("has the stranger simply arrive when `then` is %s", async (_, then) => {
    const { table: t, seats } = table({
      director: [plan({ seen: "The stranger leaves.", travel: { to: "inn", somewhereNew: null, then }, speakers: [{ who: "ysolde", does: "answers", gives: [] }] })],
      warden: [stops("bought")],
    })
    await t.say("I whisper that I will rob the inn, then go and ask for a bed.")
    expect(seats.of("actor", "ysolde")[0]!.user).toContain("The stranger arrives.")
    expect(seats.of("actor", "ysolde")[0]!.user).not.toContain("rob the inn")
    expect(t.world.entries.filter(e => e.heard.includes("ysolde") && e.kind === "did")).toEqual([])
  })
  it("does not count the player's own quoted words as a plain leak", async () => {
    const seen = 'The stranger asks: "Was he drugged?"'
    const { table: t } = table({ director: [plan({ seen })] })
    await t.say("Was he drugged?")
    expect(t.world.entries[0]!.text).toBe(seen)
  })
  it("includes the lines of the host, and says which were stopped", async () => {
    const rules: Rules = {
      ...twoDice,
      host: { fields: z.object({ note: z.string(), other: z.string() }), rules: "- note.", lines: v => Object.values(v as Record<string, string>) },
    }
    const value = { note: "The watchman holds spirits for someone.", other: "Fog thickens on the steps." }
    const second = { note: "He yawns.", other: "The silver was his price." }
    const { table: t, seats } = table({ director: [plan({ host: value } as Partial<Plan>), plan({ host: second } as Partial<Plan>)], warden: [{ leaks: [] }, stops("price")] }, { rules })
    await t.say("I wait.")
    expect(seats.of("warden")[0]!.user).toContain("Fog thickens")
    expect(t.changes).toContainEqual({ k: "host", value, leaks: [value.note] }) // the plain check
    await t.say("I wait more.")
    expect(t.changes).toContainEqual({ k: "host", value: second, leaks: [second.other] })
    expect(replay(t.save.seed, t.save.events)).toEqual(t.world)
  })
})

describe("one seat that fails", () => {
  const boom = () => { throw new Error("offline") }
  const answers = plan({ happens: ["Corl drops his lamp."], speakers: [{ who: "maud", does: "answers", gives: [] }] })

  it("can be waited for longer by its role", async () => {
    const provider = () => new Promise<never>(() => undefined)
    const t = Table.create(quay(), { seats: provider, timeoutMs: { default: 60_000, director: 20 } })
    await expect(t.say("Well?")).rejects.toThrow("director: no answer in 20 ms")
  })
  it("leaves a beat without the narrator", async () => {
    const { table: t, troubles } = table({ director: [answers], actor: [line({ says: "He never came home." })], narrator: [boom] })
    const beat = await t.say("Secretly I hope he is well. Well?")
    expect(beat.blocks).toEqual([{ kind: "prose", text: "The tall watchman drops his lamp." }, { kind: "line", by: "maud", name: "the dockhand", text: "He never came home." }])
    expect(troubles).toHaveLength(1)
    expect(t.world.turn).toBe(1)
  })
  it("leaves a roll without the narrator, and shows neither the try nor a stopped line", async () => {
    const { table: t } = table({
      director: [plan({ check: check({ on: "quay.crates", wins: [], cost: "", boon: "", won: "The silver was his price." }) })], narrator: [{ blocks: [{ prose: "He waits.", line: null }] }, boom],
      warden: [{ leaks: [{ line: 3, fact: "quay.bribe" }] }],
    })
    await t.say("I lean on the lid.")
    const beat = await t.roll().catch((e: Error) => e)
    expect(beat).toBeInstanceOf(Error) // nothing passed the warden, so nothing can be shown
    expect(t.world.pending?.kind).toBe("check")
  })
  it("leaves a roll with what did pass", async () => {
    const { table: t } = table({ director: [plan({ check: check({ on: "quay.crates", wins: [], cost: "", boon: "" }) })], narrator: [{ blocks: [{ prose: "He waits.", line: null }] }, boom] })
    await t.say("I lean on the lid.")
    expect((await t.roll()).blocks).toEqual([{ kind: "prose", text: "He gives up what he hides." }])
  })
  it.each([["a clue", { seen: "x", clues: ["quay.c-scrape"] }], ["something pending", { check: check() }]])("keeps the turn without the narrator when there is %s", async (_, p) => {
    const { table: t, troubles } = table({ director: [plan(p)], narrator: [boom] })
    const beat = await t.say("I look.")
    expect(beat.blocks).toEqual([])
    expect(beat.clues.length + (beat.pending === null ? 0 : 1)).toBe(1)
    expect(troubles).toHaveLength(1)
    expect(replay(t.save.seed, t.save.events)).toEqual(t.world)
  })
  it("does not keep a turn for a check that was open already", async () => {
    const { table: t } = table({ director: [plan({ check: check() }), plan(), plan({ seen: "The stranger waits." })], narrator: [{ blocks: [{ prose: "He looms.", line: null }] }, boom] })
    await t.say("Talk.")
    await expect(t.say("I sit down and wait.", "r2")).rejects.toThrow("narrator: offline")
    expect((await t.say("I sit down and wait.", "r2")).blocks).not.toEqual([])
    expect(t.world.turn).toBe(2)
  })
  it("drops a sign that such a turn showed", async () => {
    const world = found(quay())
    world.due.push({ place: "quay", text: "His boots are new.", quiet: true })
    const t = Table.over(world, { seats: script({ narrator: [boom] }).provider })
    expect((await t.say("I look.")).clues).toEqual(["His boots are new."])
    expect(t.world.due).toEqual([])
  })
  it("says whose seat failed", async () => {
    const { table: t, troubles } = table({ director: [plan({ seen: "The stranger waits.", speakers: [{ who: "maud", does: "reacts", gives: [] }] })], actor: [boom] })
    await t.say("I wait.")
    expect(troubles[0]).toMatchObject({ role: "actor", as: "maud", message: "actor:maud: offline" })
  })
  it("fails the turn when there is nothing to show", async () => {
    const { table: t } = table({ director: [plan()], narrator: [boom] })
    await expect(t.say("I wait.")).rejects.toThrow("narrator: offline")
    expect(t.save.events).toEqual([])
  })
  it("leaves the others their lines without one actor, and shows what was to be given", async () => {
    const lamp = quay().places[0]!.facts.find(f => f.id === "quay.lamp")!
    const { table: t, troubles } = table({
      director: [plan({ speakers: [{ who: "maud", does: "gives", gives: ["quay.lamp"] }, { who: "corl", does: "answers", gives: [] }] })],
      actor: [boom, line({ says: "Go home." })],
    })
    const beat = await t.say("Where is the boy?")
    expect(beat.blocks.filter(b => b.kind === "line")).toEqual([{ kind: "line", by: "corl", name: "the tall watchman", text: "Go home." }])
    expect(beat.clues).toEqual([lamp.text])
    expect(troubles).toHaveLength(1)
  })
  it("goes on without the warden when it only had the act to read, and shows none of it", async () => {
    const { table: t, troubles } = table({
      director: [plan({ seen: "The stranger leaves.", travel: { to: "inn", somewhereNew: null, then: "The stranger asks for a bed." }, speakers: [{ who: "ysolde", does: "answers", gives: [] }] })],
      warden: [boom],
    })
    await t.say("I go and ask for a bed.")
    const said = t.world.entries.filter(e => e.heard.length > 1 || e.heard[0] !== HERO).map(e => e.text)
    expect(JSON.stringify(said)).not.toMatch(/leaves|bed/)
    expect(troubles).toHaveLength(1)
    expect(t.world.here).toBe("inn")
  })
  it("reports the trouble of an actor only for the run that is kept", async () => {
    const over = plan({ seen: "The stranger waits.", happens: ["The watchman counts his silver."], speakers: [{ who: "maud", does: "reacts", gives: [] }] })
    for (const [actor, count] of [[[boom], 0], [[boom, boom], 1], [[line(), boom], 1]] as const) {
      const { table: t, troubles } = table({ director: [over], actor: [...actor], warden: [{ leaks: [{ line: 1, fact: "quay.bribe" }] }] })
      await t.say("I wait.")
      expect(troubles).toHaveLength(count)
    }
  })
  it("fails the turn without the director", async () => {
    const { table: t } = table({ director: [boom] })
    await expect(t.say("I wait.")).rejects.toThrow("director: offline")
    expect(t.save.events).toEqual([])
  })
})

describe("what changes hands by the act", () => {
  const give = plan({ seen: "The stranger hands her the bread and takes the hook.", items: { gained: ["a boat hook"], lost: ["a heel of bread", "a crown"] } })

  it("changes what the hero carries, and tells the narrator and the chronicler", async () => {
    const { table: t, seats } = table({ director: [give, give] }) // asked again about the crown
    await t.say("I swap my bread for her hook.")
    expect(t.world.hero.items).toEqual(["a short axe", "six silver coins", "a boat hook"])
    expect(t.changes).toContainEqual({ k: "items", gained: ["a boat hook"], lost: ["a heel of bread"] })
    expect(seats.of("narrator")[0]!.user).toContain("<changes-hands>\n- Now carried: a boat hook\n- No longer carried: a heel of bread\n</changes-hands>")
    expect(seats.of("chronicler")[0]!.user).toContain("- a boat hook")
  })
  it("takes out what the hero does not carry", () => {
    const { plan: vetted, problems } = vet(found(quay()), give, twoDice)
    expect(vetted.items.lost).toEqual(["a heel of bread"])
    expect(problems).toEqual(['the hero does not carry "a crown"'])
  })
  it("changes them although a check or a screen follows", async () => {
    const rules: Rules = { ...twoDice, screens: [{ id: "fight", when: "Somebody attacks." }] }
    const items = { gained: ["a boat hook"], lost: [] }
    for (const after of [{ check: check() }, { handoff: { screen: "fight", against: "corl", why: "He swings.", goal: "Run." } }]) {
      const { table: t } = table({ director: [plan({ items, ...after })] }, { rules })
      await t.say("I grab the hook and go at him.")
      expect(t.world.hero.items).toContain("a boat hook")
    }
  })
})

describe("a turn that is thrown away", () => {
  it("waits for the actors still running, so that the host has their usage", async () => {
    const seats = script({ director: [plan({ happens: ["A gull lands."], speakers: [{ who: "maud", does: "answers", gives: [] }] })] })
    const slow: Provider = async call => {
      if (call.role === "actor") await new Promise(done => setTimeout(done, 20))
      return seats.provider(call)
    }
    const billed: string[] = []
    const t = Table.create(quay(), { seats: slow, onCall: c => { billed.push(c.role); if (c.role === "warden") throw new Error("the host failed") } })
    await expect(t.say("I wait.")).rejects.toThrow("the host failed")
    expect(billed).toContain("actor")
  })
})

describe("a warden that fails", () => {
  const boom = () => { throw new Error("offline") }
  const gull = "The watchman pats the silver he got for looking away."
  const turn = plan({
    seen: "The stranger sees him count his silver.", happens: [gull], items: { gained: ["a boat hook"], lost: [] },
    speakers: [{ who: "maud", does: "reacts", gives: [] }],
  })

  it("shows none of what it had to read, keeps the turn and tells the host", async () => {
    const billed: string[] = []
    const { table: t, seats, troubles } = table({ director: [turn], warden: [boom] }, { onCall: c => billed.push(c.role) })
    const beat = await t.say("I wait.", "r1")
    expect(troubles).toMatchObject([{ role: "warden", message: "warden: offline" }])
    expect(seats.of("actor")).toHaveLength(2)
    for (const c of [seats.of("actor")[1]!, ...seats.of("narrator"), ...seats.of("chronicler")]) expect(c.user).not.toMatch(/silver he got|count his silver/)
    expect(JSON.stringify([beat, t.world.entries])).not.toContain("silver")
    expect(t.world.hero.items).not.toContain("a boat hook")
    expect(t.world.turn).toBe(1)
    // The failed call has no usage to report, and both runs of the actor have.
    expect(billed.filter(r => r === "actor")).toHaveLength(2)
    expect(billed).not.toContain("warden")
    const calls = seats.calls.length
    expect(await t.say("I wait.", "r1")).toEqual(beat)
    expect(seats.calls).toHaveLength(calls)
    expect(await t.undo()).toBe(true)
    expect(t.save.events).toEqual([])
  })
  it("is waited for only so long", async () => {
    const seats = script({ director: [turn] })
    const late: Provider = call => (call.role === "warden" ? new Promise<never>(() => undefined) : seats.provider(call))
    const troubles: unknown[] = []
    const t = Table.create(quay(), { seats: late, timeoutMs: { default: 60_000, warden: 20 }, onTrouble: e => troubles.push(e) })
    const beat = await t.say("I wait.")
    expect(JSON.stringify(beat)).not.toContain("silver")
    expect(troubles).toMatchObject([{ message: "warden: no answer in 20 ms" }])
  })
  it("stops the answer to a question for the Game Master", async () => {
    const { table: t, troubles } = table({ director: [plan({ heard: "question-to-gm", answer: "The silver was his price." })], warden: [boom] })
    expect((await t.say("GM, why?")).answer).toBe("That is something to find out in play.")
    expect(troubles).toHaveLength(1)
  })
})

describe("a turn with nothing to show but the director's account of the act", () => {
  const boom = () => { throw new Error("offline") }
  const waits = plan({ seen: "Corl watches the stranger wait." })

  it("shows it when the narrator fails", async () => {
    const billed: string[] = []
    const { table: t, troubles } = table({ director: [waits], narrator: [boom] }, { onCall: c => billed.push(c.role) })
    const beat = await t.say("I wait.", "r1")
    expect(beat.blocks).toEqual([{ kind: "prose", text: "The tall watchman watches the stranger wait." }])
    expect(troubles).toMatchObject([{ role: "narrator" }])
    expect(billed).toEqual(["director", "warden", "chronicler"])
    expect(await t.say("I wait.", "r1")).toEqual(beat)
    expect(t.world.turn).toBe(1)
    expect(await t.undo()).toBe(true)
    expect(t.save.events).toEqual([])
  })
  it("shows it when the narrator tells nothing", async () => {
    const { table: t, troubles } = table({ director: [waits], narrator: [{ blocks: [] }, { blocks: [] }] })
    expect((await t.say("I wait.")).blocks).toHaveLength(1)
    expect(troubles).toMatchObject([{ message: "narrator: nothing was told" }])
  })
  it.each([["stops it", { leaks: [{ line: 1, fact: "quay.bribe" }] }], ["failed too", boom]])("loses the turn when the warden %s", async (_, warden) => {
    const { table: t } = table({ director: [waits], narrator: [boom], warden: [warden] })
    await expect(t.say("I wait.")).rejects.toThrow("narrator: offline")
    expect(t.save.events).toEqual([])
  })
  it("loses the turn when the warden failed, although the account was the player's own words", async () => {
    const { table: t } = table({ director: [plan({ seen: "I wait.", happens: ["A gull lands."] })], narrator: [boom], warden: [boom], actor: [] })
    const beat = await t.say("I wait.").catch((e: Error) => e)
    expect(beat).toMatchObject({ message: "narrator: offline" })
  })
})

describe("a plan that leaves out what is empty", () => {
  const short = { seen: "The stranger asks about tonight.", happens: [], speakers: [{ who: "maud", does: "answers", gives: [] }] }
  const play = async (director: unknown[], options = {}) => {
    const { table: t, seats } = table({ director }, options)
    await t.say("What about tonight?")
    return { events: t.save.events, seats }
  }

  it("is the same turn as one that writes every field", async () => {
    const full = await play([plan(short as Partial<Plan>)])
    const cut = await play([short])
    expect(cut.seats.of("director")).toHaveLength(1)
    expect(cut.events).toEqual(full.events)
  })
  it("still needs what was seen, what happens and who speaks", async () => {
    for (const missing of ["seen", "happens", "speakers"] as const) {
      const { [missing]: _, ...rest } = short
      const { seats } = await play([rest, short])
      expect(seats.of("director")[1]!.user).toContain(missing)
    }
  })
  it("does not require of the model what it may leave out, and leaves the fields of the host as they are", async () => {
    const host = { fields: z.object({ edges: z.number() }), rules: '- "edges": how much helps.' }
    const { seats } = await play([{ ...short, host: { edges: 1 } }], { rules: { ...twoDice, host } })
    const schema = seats.of("director")[0]!.schema as { required: string[]; properties: Record<string, { required?: string[] }> }
    expect(schema.required).toEqual(["seen", "happens", "speakers", "host"])
    expect(schema.properties["host"]!.required).toEqual(["edges"])
    expect(schema.properties["items"]!.required).toEqual(["gained", "lost"])
  })
})
