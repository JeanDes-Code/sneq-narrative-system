# SNEQ

A harness that seats AI agents at a role-playing table. One agent directs, one tells the story, and every character and every faction has an agent of its own that knows only what that character or faction knows.

> **1.0.0-alpha.** This is a full rewrite. The library published as 0.6.x is a different design with a different API. See [why it was replaced](docs/design.md#what-went-wrong-before) and the [changelog](CHANGELOG.md).

## The idea

One model that plays the whole world knows every secret while it speaks for everyone. It leaks them, it makes the guard aware of what you whispered to the thief, and it bends the plot to what you just said.

Here the code runs the turn, and each agent gets a prompt built only from what it is allowed to know:

| Seat | Does | Sees |
| --- | --- | --- |
| **director** | decides what happens, as a plan of ids | everything, but never speaks to the player |
| **actor**, one per character | says one line, in character | what that character knows and was there for |
| **cast**, if seated | writes the whole scene, prose and lines, in one call, so people answer one another in the place they stand in | what the hero sees, and for each speaker what an actor gets, in a part of its own |
| **solo**, if seated | decides what happens and writes the scene, in one call | everything, as the director. What it wrote is checked before it is shown |
| **warden** | reads the director's free lines for leaks | the secrets and those lines |
| **narrator** | writes what the player reads | what the hero sees and knows |
| **chronicler** | keeps the details the prose showed, so they stay true | what the player read |
| **faction**, one each | takes a step of its plan, spreads talk, or holds, as hours pass | its own plan, and its members' reports once they arrive |
| **architect** | writes a place the hero goes to and nobody wrote | what is true, secrets included, the hero, the name of everyone, the open questions and the tone |

An actor that hides something isn't told "do not reveal X". It is told only how the character behaves around the subject. X is not in the prompt, and `seal()` throws if a fact's text ever gets into the prompt of a mind that lacks it.

## What SNEQ keeps from its first concept

- **Superposition.** A question such as "what became of Arno?" has several possible answers, and nobody has decided yet.
- **Collapse.** It settles the moment the hero learns one of them, and never moves again. Those who were in on that answer knew all along.
- **Constraint.** A clue that has been found rules out the answers it does not fit.

## Try it

Node 20 or later, and `pnpm`.

```bash
pnpm install
pnpm play                      # uses the `claude` command and its sign-in
```

To use the Claude API instead, `pnpm build` and then `node dist/cli.js play worlds/lantern-quay.json --seats anthropic`. For credentials, run `ant auth login`, or set `ANTHROPIC_API_KEY` (ant CLI: https://platform.claude.com/docs/en/cli-sdks-libraries/cli/quickstart).

At the table, write what you say or do. `/roll` throws an open check, `/undo` takes a turn back, `/journal` lists what you know.

```bash
node dist/cli.js check my-world.json            # what is wrong with a world
node dist/cli.js look my-save.json --as corl    # what one character knows, and remembers
```

Two sessions played by real models: [in English](docs/sessions/lantern-quay-en.md) and [in French](docs/sessions/lantern-quay-fr.md).

## In a game

```ts
import { Table, playerView } from "sneq-engine"
import { anthropic } from "sneq-engine/anthropic"

const table = Table.create(seed, { seats: anthropic(), rules: myRules })
await table.open()

const beat = await table.say("I ask the watchman who paid him.")
beat.blocks    // prose, and lines with who says them
beat.pending   // a check to roll, or a screen of yours to open

if (beat.pending?.kind === "check") await table.roll()
if (beat.pending?.kind === "handoff") await table.resolve({ happened: ["The hero won the fight."], hours: 0 })

await db.put(id, table.save)          // plain JSON: the seed and the events
playerView(table.world)               // the only thing to send to a browser
```

- A turn is saved whole or not at all. When a call fails, the story has not moved and the player can send the turn again.
- Pass a request id, `say(text, id)`, and a repeated request returns the same beat instead of playing twice.
- `save` and `world` hold every secret. Keep them on the server and send `playerView`.

**Your rules.** A `Rules` object names the difficulties, the traits, the screens you play yourself (a fight, a rest), and throws the dice. The default is 2d6. A check can be won or lost, and either can carry a cost or a boon, so most systems with degrees of success fit.

**Your save.** When your game already keeps its own state, build a `World` from it, play one move, and write down what changed:

```ts
const table = Table.over(world, { seats, rules })
const beat = await table.say(text)
table.changes   // the events: what was said and who heard it, stances, facts learned
```

`Rules.host` adds fields of your own to the director's plan, such as an edge on a roll. `trustOpens: false` and `travels: false` leave secrets and journeys to your rules, and `linesLast` puts the spoken lines after the prose. The narrator then works beside the actors, so the turn is shown sooner: it is told who is about to speak and never sees their words, and what somebody does is a short sentence made by code before their line. A scene written in one call by the `cast` seat keeps its prose and lines mixed, in the order written.

**Your agents.** A seat is a function from a prompt and a JSON schema to an answer. Mix them as you like:

```ts
const seats = { default: anthropic(), narrator: myOwnModel, "actor:corl": mailbox("./corl") }
```

**People in company.** By default each speaker is a call of its own, two speak at most, and the narrator writes around their lines. Name a `cast` seat and one call writes the prose and the lines together, up to four speakers: `{ default: anthropic(), cast: anthropic() }`. The narrator is then called only when nobody speaks, or when that call fails. One prompt holds what each speaker knows, so the wall between two of them is the prompt's rules and a check of words, not two prompts.

**One call for the turn.** Name a `solo` seat and one call decides what happens and writes the scene: `{ default: anthropic(), cast: anthropic(), solo: anthropic() }`. There is one long call to wait for, not two, and a gesture can mean something because its writer knows what is going on. If the provider streams, the checks run while the answer is still being written. That writer reads every secret, so nothing stands between a secret and the page but the checks on what it wrote: the same check of words, and the warden's seat, which reads the whole scene, and each line that could give away what you told somebody else in confidence. A line that fails, or a sentence of the prose, is left out or written again alone. When the scene can not stand without it, the turn goes on from its plan with the cast, or the actors and the narrator. `onTrouble` gets the reason. Journeys always go that way. With `onBlock`, each block of the scene is handed over as soon as it has been read, while the rest is still being written. What the player has read is never written again: if something goes wrong after it, the turn ends on what can stand.

That call thinks briefly first, which a model of the size of Sonnet needs to play well. With `soloAtOnce: true` in the options of the table it answers at once: sooner and cheaper, for a larger model such as Opus.

The prompt of that call starts with what the last one started with, so that it can be read from a cache. `anthropic()` does this by itself. A provider of your own gets `call.stable`, the places in `call.user` where a stable part ends: cut the text there, and mark the first and the last two parts as cacheable. If you make a new table for each turn, as with `Table.over`, make one `emptyShelf()` for each game and pass it as `shelf` every time. It is JSON. Losing it costs one full prompt and nothing else.

`mailbox` writes each call to a file and waits for an answer file, so another agent, a script or a person can take a seat.

## Read next

- [docs/design.md](docs/design.md): how a turn runs, and why it is built this way.
- [docs/worlds.md](docs/worlds.md): how to write a world.
- [SNEQ/](SNEQ/): the original concept, in French.

## Limits

- One hero. No fights: hand them to a screen of your own.
- The seal compares text. It stops a fact from reaching the wrong prompt. It can't stop the director from hinting at one in new words, which is the warden's job, and the warden is a model.
- A turn is about 4 calls, up to 7 or so with two speakers and a new place. The beat can be shown before the last ones (`onBeat`), and each block of a scene as soon as it has passed the walls (`onBlock`).

MIT
