import { describe, expect, it } from "vitest"
import { inTheirWords, saysName } from "../src/view.js"
import { found, HERO } from "../src/world.js"
import { line, plan, quay, table } from "./helpers.js"

/** The quay, with a family name for the watchman and the dockhand, and one for the hero. */
function named() {
  const seed = quay()
  const people = seed.places[0]!.people
  people.find(p => p.id === "corl")!.name = "Corl Vane"
  people.find(p => p.id === "maud")!.name = "Maud Vane"
  seed.hero.name = "Ines Calloway"
  return seed
}

describe("two people of one name", () => {
  it("leave the name to whoever has heard it of one of them", () => {
    const seed = named()
    seed.places[1]!.people[0]!.name = "Maud Vane"
    const w = found(seed)
    expect(inTheirWords(w, HERO, "Corl Vane's cuffs are clean.")).toBe("The tall watchman's cuffs are clean.")
    expect(inTheirWords(w, HERO, "Maud Vane's cuffs are clean.")).not.toContain("Maud")
    w.names[HERO] = ["maud"]
    expect(inTheirWords(w, HERO, "Maud Vane's cuffs are clean.")).toBe("Maud Vane's cuffs are clean.")
  })
})

describe("a first name", () => {
  it("is a name, for the hero who says it and for those who hear it", async () => {
    const { table: t } = table({
      director: [plan({ seen: 'The stranger says: "Call me Ines, Corl."', speakers: [{ who: "maud", does: "answers", gives: [] }] })],
      actor: [line({ says: "Maud, they call me." })],
    }, {}, named())
    await t.say("I say: call me Ines, Corl.")
    expect(t.world.names[HERO]).toEqual(expect.arrayContaining(["corl", "maud"]))
    expect(t.world.names["maud"]).toContain(HERO)
    expect(t.world.names["corl"]).toContain(HERO)
  })

  it("is not a word that others share, that is short, or that the label holds", () => {
    const seed = named()
    const corl = seed.places[0]!.people.find(p => p.id === "corl")!
    corl.name = "Watchman Bo Vane"
    const w = found(seed)
    expect(saysName(w, "Vane was here.", "corl")).toBe(false)
    expect(saysName(w, "Bo was here.", "corl")).toBe(false)
    expect(saysName(w, "Watchman!", "corl")).toBe(false)
    expect(saysName(w, "Ask Watchman Bo Vane.", "corl")).toBe(true)
    expect(saysName(w, "a maud of wool", "maud")).toBe(false)
    expect(saysName(w, "Maudlin talk.", "maud")).toBe(false)
  })

  it("is not read by somebody who does not know the name", () => {
    const w = found(named())
    expect(inTheirWords(w, HERO, "Maud nods to Corl Vane.")).toBe("The dockhand nods to the tall watchman.")
    expect(inTheirWords(w, "corl", "He asks Ines. Calloway shrugs.")).toBe("He asks the stranger. The stranger shrugs.")
  })
})
