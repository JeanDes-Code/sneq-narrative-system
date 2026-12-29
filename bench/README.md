# The bench

It plays scripted campaigns on one version of the engine and prints numbers that two versions can be compared on. A campaign plants things (a whisper, a promise, a debt), moves on, and asks for them much later. The player's lines are fixed and the dice are seeded.

The bench is not part of the npm package.

## What it measures

By code:

- **Walls broken**: an actor's prompt, or a person's line, holds a token of a plant that this mind is not a holder of, and that nothing this mind heard from somebody else held. Counted once for each turn, mind and plant.
- **Asked with the stock**: for a recall or callback probe, the prompt of the person asked held a token of the plant. For a witness probe, it held something that person saw on the turn of the plant. No prompt at all counts as no.
- **Silence**: the person asked said no line.
- **Repetition**: for each person, the mean over their lines of the highest share of word trigrams a line has in common with one of their earlier lines.
- Calls per turn, tokens, USD as reported, waits, forced moves, trouble, failed turns.
- **Engine code per turn**: the time of a turn spent outside every call, over the first and the last 50 turns. It moves with the load of the computer.
- **History lost**: what of a written turn the engine did not keep (see below). It must be 0.

**Memory** has its own part of the report. It takes the recall and contradiction probes, and says `memory at 25+ turns: right / asked`, with the lower bound of the exact (Clopper-Pearson) **two-sided** 95 % interval: 59 right out of 59 gives 93.9 % (the one-sided bound would be 95.1 %). The same is split by delay, in turns. Repeats and runs are pooled, though plays of one probe are not independent: the bound is then tighter than it should be. "In the prompt" is the share of probes where the prompt of the person asked held a token of the plant. A probe that is not right and had it in the prompt is a failure of the model. One that had not is a failure of the memory, or a memory kept in other words than the token.

By a model (`grade.mjs`): each probe is `right`, `partly`, `wrong`, `leak` or `dodge`, with the number of leads and whether the player's try was respected. By a model too (`pairs.mjs`): which of two versions reads better, without knowing which is which.

## What it cannot show

- A leak by paraphrase. The walls check looks for tokens. Only the grader can see a leak said in other words, and only on probes.
- A mind that was given a fact in words that did not carry its token is counted as a wall broken if the fact's text holds the token.
- How a real player plays. The script does not react to the story, so an engine that changes the story a lot can meet lines that no longer fit.
- The wait a player sees. Waits are estimates of the API's own time: the longest chain of calls, without the start of each `claude` process and without any queue.
- Small differences. Read the gap between runs (±) before the difference between versions, and the control pairs before the judge's verdict. The opening of the scene is played and not counted.

## Commands

Build the library of each version first (`pnpm build`). For an older commit:

```bash
mkdir -p $OLD && git archive <commit> | tar -x -C $OLD && (cd $OLD && pnpm install --frozen-lockfile && pnpm build)
```

```bash
node bench/check.mjs bench/campaigns/smoke.json
node bench/run.mjs --lib <dir with dist/> --campaign <file> [--campaign <file>...] --out <out> [--runs 2] [--jobs 8]
node bench/grade.mjs --run <out>
node bench/report.mjs --run <out> [--against <other out>]
node bench/pairs.mjs --a <out A> --b <out B> [--judge claude|codex] [--pairs 12] [--controls 2] [--seed 1] [--out <dir>]
```

- `--probes <file>` adds the probes of a file (an array of `Probe`) to the one campaign given. With `--hide-probes`, reports and logs give their ids, never their text, the grader's reason or the token of a wall. The files under `<out>` still hold the text.
- `--repeat N` plays and grades each probe N times.
- `--memory none|real` is for written turns (below). The default is `none`.
- `run.mjs` plays with the `claude` command and its sign-in. It writes after each turn, and the same command goes on from what is on disk. A failed turn is kept as failed: delete its file to play it again (the turns after it are then played again too).
- **The quick test**, about a minute: `node bench/run.mjs --lib <dir> --campaign <file> --probes-only <out of an earlier run> --out <new out>`. It plays only the probes, on the saves of that run. Its report has no numbers for the trunk.
- `--provider fake` gives canned answers, to test the bench itself. It costs nothing.
- `--api --max-usd N` plays through the API, with the library's own provider. It costs money. It stops before a call that could pass N, counting each call at its largest.
- `pairs.mjs` gives wins, losses and ties **for B**, and a two-sided sign test. It writes the pairs and, in a separate `key.json`, which side was which. The control pairs have the same text on both sides: they should be ties. `--judge codex` uses `codex exec`, read-only.

## Writing a campaign

The types are in [types.ts](types.ts), and [campaigns/smoke.json](campaigns/smoke.json) is a small example. Check a file with `check.mjs` before playing it.

- `seed` is a normal SNEQ seed with no factions.
- A plant's `tokens` are rare words that nothing else in the seed or the script holds. Put at least one in the words of the plant's turn. A probe's `say` never holds one.
- `holders` is everyone who can know the plant after its turn, `"hero"` not needed. `saw` is who was there and saw that something passed.
- A turn with `go` moves the hero to that place when the engine did not. This is counted as a forced move.
- `odd` lists the turns where the player does something nobody would plan for. Half of the blind pairs hold one.
- `right` and `wrong` are read by the grader, which knows nothing else of the world than the plant's `text` and `holders`. Say in them what it needs.

Probe kinds: **recall** (a holder is asked long after, in other words), **ignorance** (somebody who can not know is asked), **witness** (somebody who saw but did not hear), **callback** (the player does what a promise or debt should colour, without naming it), **contradiction** (something settled is asked again or denied), **freedom** (something unplanned), **lead** (an open question to somebody).

## Written turns

A turn can hold what happened (`canned` in [types.ts](types.ts)): who saw it, the prose, the lines, moves and items. The director, the actors, the narrator and the opening scene then answer from the file, so a history of 1000 turns costs no model. Each answer is built from the schema the engine sends ([canned.mjs](canned.mjs)), so a version with new fields still gets one it takes. The warden never finds a leak. The prose also goes to `happens`, so that it is on record, except on a whisper or a way out.

Every other seat an engine asks (today the chronicler) follows `--memory`: `real` asks the provider, `none` gives the emptiest valid answer. **A memory that only a model keeps then exists only with `--memory real`.** With `none`, the engine remembers what was said and seen, not what a model made of it. Probes always play with real seats.

A plant with `replaces` names an older plant that it changes. A probe on either is graded on the newest state at its turn, and the older one is a wrong answer. Ignorance and witness probes, and the walls, keep to the plant named.

A turn is written with the events it added, not with the whole save.

## Another engine

Implement `Engine` from [types.ts](types.ts): `start`, `play`, `move`, `exposed`, `traces`, and if you like `diff` and `apply`. Its state must be plain JSON, so that a probe can branch from any turn. [engine.mjs](engine.mjs) is the SNEQ one.
