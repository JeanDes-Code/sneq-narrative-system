# SNEQ

SNEQ runs the turns of a role-playing story in your game. The player writes anything, and you get back a scene to show: prose, and lines that say who speaks. The library keeps the record of who heard and knows what, and checks what a model wrote for your secrets before the player reads it.

> **1.0.0-alpha, not on npm yet.** `npm install sneq-engine` gives 0.6.x, an [older design](docs/design.md#what-went-wrong-before) with another API. See [Install](#install) and the [changelog](CHANGELOG.md).

## Recommended setup

One writer, `solo`, gets the whole story, decides the turn and writes its scene in one call.

```ts
import { emptyShelf, Table } from "sneq-engine"
import { anthropic } from "sneq-engine/anthropic"

const claude = anthropic()
// Every seat runs on the provider's defaults, here with Opus as the writer.
const writer = anthropic({ seats: { solo: { model: "claude-opus-5-6", effort: "low" } } })

const table = Table.create(seed, {
  seats: { default: claude, cast: claude, solo: writer },
  soloAtOnce: true, // for a model like Opus. Leave it out for one like Sonnet
  onBlock: block => send(block), // each block, once it has been checked
})
await table.open()

const beat = await table.say("I ask the watchman who paid him.")
beat.blocks    // prose, and lines with who says them
beat.pending   // a check to roll, or a screen of yours to open

if (beat.pending?.kind === "check") await table.roll()
if (beat.pending?.kind === "handoff") await table.resolve({ happened: ["The hero won the fight."], hours: 0 })
```

- **`soloAtOnce`.** By default the writer thinks briefly before it writes, which a model the size of Sonnet needs to play well. With `soloAtOnce: true` it answers at once, sooner and cheaper.
- **`onBlock`.** With a provider that streams, such as `anthropic()`, a `say` turn hands over each block while the rest is still being written. What the player has read is never written again. Other turns hand over their blocks at the end.
- **`cast`** writes a scene after a dice roll or a journey, and steps in when the writer's scene can't be shown.

If you make a new table for each turn, keep one shelf for each game and pass it every time. The shelf holds the stable start of the writer's prompt, so the API can read it from its cache. It is JSON, and losing it costs one full-price prompt.

```ts
const shelf = saved.shelf ?? emptyShelf()
const table = Table.over(world, { seats, shelf }) // a World you built from your own save
const beat = await table.say(text)
table.changes   // the events to write down: what was said, who heard it, what was learned
```

### What the one writer costs you

That writer's prompt holds your secrets. The wall is the check of what it wrote, not the prompt. Code looks for the words of a secret, the **warden** (a second model) reads the whole scene, and another reading of each line catches what you told one character in confidence and somebody else would repeat. A line or sentence that fails is left out or written again. A faint hint or a paraphrase can still get through.

## One agent per character

```ts
const table = Table.create(seed, { seats: anthropic() })
```

Without `solo` and `cast`, a director plans the turn, each speaker is a call of its own, and a narrator writes around their lines. A character's prompt never holds a secret that character does not have. One who hides something is told only how they behave around the subject.

Prefer this mode when a leak costs you more than flat scenes and a longer wait. The director still sees everything, and the warden reads its free lines, so this is not a proof either. Seating `cast` alone is the middle way: one call writes all the speakers, up to four instead of two, so the wall between them is weaker.

## Memory

- **The record.** A campaign is a seed and an append-only list of events. `table.save` is plain JSON, and `undo()` takes a turn back.
- **Who heard what.** Each thing said, done or seen lists who could see or hear it. A whisper never comes back for somebody who was not there.
- **Ranked search.** A prompt gets the latest entries and the older turns that this moment calls up, found by a word search (BM25) with no model call. It does not find a memory that is asked for only in other words.
- **The chronicler** reads each scene and keeps what must stay true: details the prose showed, what characters claimed, what the player said about themselves.

Questions can stay open: "what became of Arno?" is settled only when the hero learns an answer, and never changes after.

## Seats

A seat is a job filled by a model call. Seats you don't name use `default`; `solo` and `cast` are used only when named.

| Seat | Does | Sees | In a `say` turn with `solo` |
| --- | --- | --- | --- |
| **solo** | decides the turn and writes the scene | the story, secrets included | 1 call |
| **warden** | looks for leaks, in scenes and in single lines | the secrets and what it reads | with `anthropic()`, usually 2 (the scene, the plan's lines). With `onBlock`, one more for each block but the last. 1 for each line that could give away a confidence |
| **chronicler** | keeps the record | what the player read | 1, after the beat |
| **director** | plans the turn | everything | only if `solo` fails |
| **cast** | writes prose and all the lines | what the hero sees, and each speaker's part | only when the writer's scene can't be shown, or on a journey |
| **actor** | says one character's line | what that character knows and witnessed | only for a repair, or without `cast` |
| **narrator** | writes prose | what the hero sees and knows | a sentence the scene lost, or a turn with no other writer |
| **faction** | takes a step of its plan | its plan and its members' reports | 1 for each step due |
| **architect** | writes a place nobody wrote | what is true | only for a new place |

With `anthropic()`, a `say` turn with `solo` is usually four calls: the writer, two warden readings and the chronicler. A scene of four blocks handed over with `onBlock` takes three more short warden calls, and each confidence at risk one more. A `say` turn with one agent per character is director, up to two actors, narrator and chronicler, plus the warden when the director wrote lines that could leak. A new place adds the architect. A call with a faulty answer may be made once more.

## Measured

One test inside a game that uses the library, both sides writing with Claude Opus 5.6 (the warden and the chronicler on Haiku), on two campaigns nobody had seen, against that game's own single-prompt Game Master:

| | SNEQ with `solo` | That Game Master |
| --- | --- | --- |
| Memory questions answered right | 37 of 38 | 23 of 38 |

SNEQ leaked no secret in that test. At the median, the first words came after 3.0 s and the whole turn after 8.1 s (14.6 s at the 90th percentile), for about USD 0.042 a turn. With Sonnet and the brief thought, the median was 10.9 s to the first words and 12.7 s for the whole turn, for USD 0.028.

Read this with care. The samples are small (30 turns for the times), we ran the test ourselves, and no human player has judged it yet. Known weak points:

- About one turn in nine, Opus thinks for a while with nothing on screen.
- People rarely bring up the past unasked (1 of 4 in that test).
- The turn after a dice roll is not streamed.
- Hints can still get past the checks: the [changelog](CHANGELOG.md) counted 2 in a run of 80 turns and 57 questions.

## Install

Node 20 or later, ESM only. Until the alpha is on npm, build a package from source with `pnpm`:

```bash
git clone https://github.com/JeanDes-Code/sneq-narrative-system.git
cd sneq-narrative-system
pnpm install && pnpm build && pnpm pack

# then, in your game
npm install ../sneq-narrative-system/sneq-engine-1.0.0-alpha.0.tgz @anthropic-ai/sdk
```

`@anthropic-ai/sdk` is needed only for `sneq-engine/anthropic`. For credentials, run `ant auth login` or set `ANTHROPIC_API_KEY` ([ant CLI](https://platform.claude.com/docs/en/cli-sdks-libraries/cli/quickstart)).

To try a story in the terminal, run `pnpm play` in the clone. It uses the `claude` command and its sign-in, in the one-agent-per-character mode. `/roll` throws a check, `/undo` takes a turn back, `/journal` lists what you know. Two recorded sessions: [English](docs/sessions/lantern-quay-en.md), [French](docs/sessions/lantern-quay-fr.md).

## In your game

- `save` and `world` hold every secret. Keep them on the server and send the browser only `playerView(table.world)`.
- A turn is saved whole or not at all. If it fails, send it again. With `say(text, id)`, a repeated request returns the same beat.
- `rules` sets your difficulties, traits, dice and your own screens (a fight, a rest). The default is 2d6.
- A seat is a function from a prompt and a JSON schema to an answer, so you can plug in your own. Ready ones: `anthropic`, `claudeCli`, and `mailbox` (files that a person or a script answers).
- A provider of your own gets `call.stable`, the places in `call.user` where a cacheable part ends.

## Read next

- [docs/design.md](docs/design.md): how a turn runs, and why.
- [docs/worlds.md](docs/worlds.md): how to write a world.
- [SNEQ/](SNEQ/): the original concept, in French.

One hero, and no combat system: hand fights to a screen of your own.

MIT
