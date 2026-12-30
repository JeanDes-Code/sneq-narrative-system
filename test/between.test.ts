import { describe, expect, it } from "vitest"
import { actorPrompt } from "../src/agents/actor.js"
import { mindView } from "../src/view.js"
import { apply, found, HERO, type Entry, type Event } from "../src/world.js"
import { quay } from "./helpers.js"

const said = (turn: number, heard: string[], text: string, more: Partial<Entry> = {}): Event =>
  ({ k: "entry", entry: { turn, time: 0, place: "quay", kind: "said", by: heard.includes("maud") ? "maud" : "corl", text, heard, ...more } })
const chatter = (from: number): Event[] => Array.from({ length: 200 }, (_, i) => said(from + i, [HERO, "maud", "corl"], `The tide is slow and the ropes are wet again (${i}).`))

describe("what passed between two people", () => {
  const ask = (events: Event[], who = "maud"): string => {
    const w = apply(found(quay()), events)
    w.turn = 900
    return actorPrompt(w, { who, does: "answers", gives: [] }, ["You do remember what goes in the box with me?"])
  }
  it("is in their memories whatever the cue is", () => {
    const events = [said(1, [HERO, "maud"], "A trumpet will lie beside you, I swear."), ...chatter(2)]
    expect(ask(events)).toContain("trumpet")
    expect(ask(events, "corl")).not.toContain("trumpet")
  })
  it("takes what was marked in confidence before what was only heard by two", () => {
    const events = [
      said(1, [HERO, "maud"], "Marked words about the trumpet."),
      said(1, ["corl"], "They speak low.", { apart: true, kind: "seen", by: null }),
      ...Array.from({ length: 60 }, (_, i) => said(2 + i, [HERO, "maud"], `Only the two of us, talk number ${i} about nothing much at all, on and on and on.`)),
      ...chatter(70),
    ]
    const prompt = ask(events)
    expect(prompt).toContain("Marked words about the trumpet")
    expect(prompt).toContain("talk number 59 ")
    expect(prompt).not.toContain("talk number 0 ")
  })
  it("keeps its room bounded", () => {
    const w = apply(found(quay()), [...Array.from({ length: 300 }, (_, i) => said(1 + i, [HERO, "maud"], `Between us only, number ${i}.`)), ...chatter(400)])
    w.turn = 900
    expect(mindView(w, "maud").memories.filter(e => e.heard.length === 2).map(e => e.text).join("\n").length).toBeLessThan(3000)
  })
})

