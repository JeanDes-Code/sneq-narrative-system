# Writing a world

A world is a JSON file. [`worlds/lantern-quay.json`](../worlds/lantern-quay.json) is a complete one. `sneq check <file>` says what is wrong with yours, in words you can act on. The types are in [`src/world.ts`](../src/world.ts).

**Places** hold everything else: `place` (with 1 or more `landmarks`), `people`, `facts`, `questions`, `clues`.

**Facts.** One plain sentence in `text`. `tells` are short phrases that would give it away; none may appear in a look, a name, a want, a fear or a cover. `about` lists the ids of whom and what it concerns.

**Questions.** `options` are ids of facts, two or more. Every option should be a good story. `insiders` are those who would have known, if that option turns out true. Nobody can simply *know* an open fact.

**People.** `called` is what a stranger would call them, and never their name. Give each one a want that will get in the hero's way, and a voice short enough to act on. `knows` lists facts. For each one they hide, `covers` says what others *see* them do about it:

```json
"covers": { "quay.bribe": "Yawns and looks at the water when anyone asks about tonight." }
```

That sentence is all their actor gets, so it must not hint at the secret.

**Hidden people.** `"absent": true` keeps somebody out of sight, and a fact with `"brings": ["arno"]` puts them there once a check lays it bare. Make them an insider of each option of their question, so that they can tell what happened to them.

**Clues** sit on a landmark, a person or the place. `fits` lists the facts they agree with. Finding one strikes out every other option of that question, so a clue that fits two of three options narrows and does not settle. `free` clues are found by looking, the others by a check.

**Factions** have a scheme: a step every `every` hours. `does` is the truth, `sign` is what can be noticed at `place`, and the hero only ever meets the sign. `report` is how many hours pass before the faction hears what its members saw.

A place the hero invents by going there is written by the architect under the same checks.
