import { expect, it } from "vitest"
import { sneqEngine } from "../engine.mjs"

/** A library whose table writes what the player said on its shelf. */
function library() {
  const seen = []
  const Table = {
    open: (state, { shelf }) => ({
      say: async text => { seen.push([...(shelf?.said ?? ["no shelf"])]); shelf?.said.push(text); return {} },
      world: { turn: 0, here: "a", places: { a: {}, b: {} } }, save: { ...state },
    }),
  }
  return { seen, lib: { Table, emptyShelf: () => ({ said: [] }), replay: () => ({ turn: 0, here: "a", places: { a: {}, b: {} } }), heardBy: () => [] } }
}

it("keeps the shelf of a game from turn to turn, and gives each branch its own", async () => {
  const { seen, lib } = library()
  const engine = sneqEngine({ lib, provider: async () => ({}), solo: true })
  const one = await engine.play({ seed: { name: "s" }, events: [] }, "one")
  await engine.play(one.state, "a probe")
  const two = await engine.play(one.state, "two")
  await engine.play(engine.move(two.state, "b"), "three")
  expect(seen).toEqual([[], ["one"], ["one"], ["one", "two"]])
})
