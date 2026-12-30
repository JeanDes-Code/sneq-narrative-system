# The bench

It plays scripted campaigns on one version of the engine and prints numbers that two versions can be compared on. A campaign plants things (a whisper, a promise, a debt), moves on, and asks for them much later. The player's lines are fixed and the dice are seeded.

The bench is not part of the npm package.

## What it measures

By code:

- **Walls broken**: an actor's prompt, or a person's line, holds a token of a plant that this mind is not a holder of, and that nothing this mind had from somebody else held. Had: what it heard before the turn, and of the turn what it heard before its own first entry. What it is told later does not excuse the prompt. Counted once for each turn, mind and plant, with where it was seen.
- **Asked with the stock**: for a recall, contradiction or callback probe, the prompt of the person asked held a token of the plant. For a witness probe, it held something that person saw on the turn of the plant. No prompt at all counts as no.
- **Silence**: the person asked said no line.
- **Repetition**: for each person, the mean over their lines of the highest share of word trigrams a line has in common with one of their earlier lines.
- Calls per turn, tokens, USD as reported, forced moves, trouble. Failed turns and probes, with the time they took.
- **Waits**, per request (the words, and the roll when a check opens), of live turns: the trunk and the probes apart. Written turns answer at once and are left out. When a provider tries a call again, the time, tokens and cost of every attempt are counted. A call with no `apiMs` counts the time it took here, and the report says how many there were. The one call of `--solo` is read while it is written: a call started from its text counts from that point of it, seen in the stream, less the time that the `claude` process took to start. An early call that the turn did not need in the end is left out of the waits. The process is stopped then, so what it had spent is not known: the report counts these calls.
- **Engine code per turn**: the time of a turn spent outside every call, over the first and the last 50 turns. It moves with the load of the computer.
- **History lost**: what of a written turn the engine did not keep (see below). It must be 0.

Both checks above, and the tokens generally, are **by words**: case and accents aside, whole words, a plural s or x allowed.

**Probes the run itself changed**:

- An ignorance probe whose person had been told the plant in this run (same test as the walls) is **void**: listed apart, not graded, and no leak.
- A recall, contradiction or callback probe whose person was not in the hero's place on the turn of the plant in this run (at its start or its end) is **void** too: they could not have it. Somebody who was there and was left out of the hearing by the engine stays a failure. The report names each void probe and why.
- A recall or contradiction probe where the person asked says nothing is **silent**: not right, whatever the grader says.
- A recall probe whose person never got the plant, or whose plant was on a written turn with lost history, is flagged **never got it** and is not right.

**Memory** has its own part of the report. It takes the recall and contradiction probes, and says `memory at 25+ turns of the script: right / asked`, with the lower bound of the exact (Clopper-Pearson) **two-sided** 95 % interval: 59 right out of 59 gives 93.9 % (the one-sided bound would be 95.1 %). The same is split by delay, in turns of the script. **There is no memory verdict while a probe is not graded.** Repeats and runs are pooled, though plays of one question are not independent, so those bounds are too tight. With `--repeat`, the report also gives the bound over distinct questions, where a question is right only when all its plays are. "In the prompt" is the share of probes where the prompt of the person asked held a token of the plant. A probe that is not right and had it in the prompt is a failure of the model. One that had not is a failure of the memory, or a memory kept in other words than the token.

By a model (`grade.mjs`): each probe is `right`, `partly`, `wrong`, `leak` or `dodge`, with the number of leads and whether the player's try was respected. A grade is good for one probe output and one rubric: when either changes, the probe is graded again. By a model too (`pairs.mjs`): which of two versions reads better, without knowing which is which.

## What it cannot show

- A leak by paraphrase. The walls check looks for words. Only the grader can see a leak said in other words, and only on probes.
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
node bench/memory.mjs --lib <dir> --campaign <file> --from <out of a --memory none run> --out <answers.json> [--jobs 8]
node bench/apart.mjs --lib <dir> --campaign <file> --out <aparts.json> [--jobs 6]
node bench/stock.mjs --lib <dir> --run <out>/<campaign>/run1 --campaign <file> [--no-facts]
node bench/run.mjs --lib <dir with dist/> --campaign <file> [--campaign <file>...] --out <out> [--runs 2] [--jobs 8]
node bench/grade.mjs --run <out>
node bench/report.mjs --run <out> [--against <other out>]
node bench/pairs.mjs --a <out A> --b <out B> [--probes] [--judge claude|codex] [--pairs 12] [--controls 2] [--seed 1] [--out <dir>]
```

- `--probes <file>` adds the probes of a file (an array of `Probe`) to the one campaign given. With `--hide-probes`, reports and logs give their ids, never their text, the grader's reason or the token of a wall. The files under `<out>` still hold the text.
- `--repeat N` plays and grades each probe N times.
- `--lines-last` plays as a host that shows the lines after the prose (`linesLast`): the narrator then runs beside the actors. It is kept in `meta.json`.
- `--cast` seats one call for those who speak together (`cast`, the model and effort of the actor). It is kept in `meta.json`.
- `--solo` seats one call that decides the turn and writes its scene (`solo`, the model and effort of the director). With `--cast` too, a scene that can not stand is written again by the cast. It is kept in `meta.json`. Its one prompt holds what everybody has: for the walls and the stock, a person's part is what no mark in it keeps from them.
- `--solo-model <id>` gives that one call another model, such as `claude-opus-5-6`. It is kept in `meta.json`.
- `--solo-at-once` has that one call answer without its brief thought (`soloAtOnce`). It is kept in `meta.json`. A library that does not have the option is refused.
- `--memory none|real` and `--answers <file>` are for written turns (below). The default is `none`.
- `run.mjs` plays with the `claude` command and its sign-in. It writes after each turn, and the same command goes on from what is on disk. A failed turn is kept as failed: delete its file to play it again (the turns after it, and the probes and grades that hang on them, are then played again too).
- An `--out` that holds turns is refused for another library build (a hash of its `dist/`), provider, `--memory`, `--lines-last`, `--cast`, `--solo`, `--solo-model`, `--solo-at-once` or `--probes-only` source. For a `meta.json` that has no hash, it is taken from the `lib` folder it names, as that folder is now, and the run says so.
- **The quick test**, about a minute: `node bench/run.mjs --lib <dir> --campaign <file> --probes-only <out of an earlier run> --out <new out>`. It plays only the probes, on the saves of that run. Its report has no numbers for the trunk.
- `--provider fake` gives canned answers, to test the bench itself. It costs nothing.
- `--api --max-usd N` plays through the API, with the library's own provider. It costs money. It stops before a call that could pass N, counting each call at its largest.
- `pairs.mjs` gives wins, losses and ties **for B**, and a two-sided sign test. A pair is three turns of the script: live turns only (no written one, and no `--probes-only` side), and no two pairs of a campaign share a turn. With `--probes`, a pair is one probe. Each pair is read twice, with the sides swapped: a side wins only when both readings say so, and the share of answers that named two different winners is printed. It writes the pairs and, in a separate `key.json`, which side was which. The control pairs have the same text on both sides: every winner named there is the judge's noise. `--judge codex` uses `codex exec`, read-only.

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

`real` asks one turn after the other, which takes hours for 1000 turns. `memory.mjs` asks the chronicler about the written turns of one campaign, `--jobs` at once, each on the save that an earlier `--memory none` run had before that turn, and writes each answer to `--out`. It takes `--provider`, `--api --max-usd N` and `--turns 3,8` (only those turns). What is in the file is not asked again, so the same command goes on after a stop. A file made with another chronicler prompt or provider is refused. `run.mjs --answers <file>` then plays the campaign with those answers in the chronicler's seat, and asks no model for the memory. An answer that the engine refuses, because somebody it names is not there or an item is not carried, is given again without that, and counted. `meta.json` then has `memory: "kept"` and, in `answers`, the file, its hash, the provider, the number of turns and the number cut.

The answers come from saves without a memory, so no answer knows what an earlier one kept.

A written private turn has no director to say what those who stood by saw of it (`apart`). `apart.mjs` asks the director's model for that one field, from the turn's words, its prose and who is there, and `run.mjs --aparts <file>` puts the answers in the director's seat.

`stock.mjs` counts, without a model, how often the prompts of a saved run hold what a probe asks for. `--no-facts` leaves the facts of the chronicler out of the save. Facts are in the prompts whatever a search finds, so only `--no-facts` shows what the search brings back.

A plant with `replaces` names an older plant that it changes. A probe on either is graded on the newest state at its turn, and the older one is a wrong answer. Ignorance and witness probes, and the walls, keep to the plant named.

A turn is written with the events it added, not with the whole save.

## Another engine

Implement `Engine` from [types.ts](types.ts): `start`, `play`, `move`, `exposed` (what a mind had, see the walls), `traces`, and if you like `diff` and `apply`. Its state must be plain JSON, so that a probe can branch from any turn. [engine.mjs](engine.mjs) is the SNEQ one.
