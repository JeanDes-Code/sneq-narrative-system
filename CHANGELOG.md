# Changelog

Notable changes per release. Entries up to 0.6.2 describe the earlier design, and the files they link to are in the git history.

## 1.0.0-alpha.0 (not published)

A rewrite from nothing. No code, API or save format of 0.6.x is kept, and there is no migration.

- What the player told somebody in private and asks that person for aloud is said aloud, unless they had asked for secrecy or it would plainly harm them with somebody here. Before, nearly every such question got a "not here". A secret they had asked to be kept stays kept, also when they order it told. Those who hear it may then speak of it. A player who denies it to that person's face ("I never told you I owed you anything") is put right in the same way, and one who says that they have forgotten it is told. That something was whispered too low for the others is no request to keep it.
- One stopped sentence of prose never costs the whole scene while something clean is left of it. Prose may show what somebody who may tell it says in the same scene.
- The shelf keeps each line once. One that an earlier build wrote is taken as empty, which costs one prompt at the full price.
- What the player says of themselves (a trade, a past, family, a habit, what they never did) is copied out by the chronicler (`World.selves`) and, when the player speaks of themselves again, is in the prompt of each person who heard it, whatever words they use now.
- A movement that the player kept out of the others' sight (behind the back, under a table, in the palm) is no longer in what those who stood by remember.
- Somebody who walked out can come back. The director is told how long ago they left and on what, and a move brings them in: they speak and hear in that turn, and know nothing that was said while they were away.
- The library runs the turn. Before, it was a set of tools for one narrator model to call.
- Seven seats: director, actor, warden, narrator, chronicler, faction, architect, and two more, `cast` and `solo`, that are taken only when named. Each character and each faction is an agent with its own knowledge.
- Kept from the concept: open questions that settle when the hero learns the answer, clues that rule answers out, knowledge by character, an append-only record.
- Seats can be filled by the Claude API, the `claude` command, or files. `zod` stays the only hard dependency. SQLite, embeddings, the Google provider and the skills are gone.
- `Table.over` plays one move on a world the host keeps in its own save.
- `World.claims`: what people told the hero, kept apart from the facts.
- `sneq play`, `sneq check`, `sneq look`.
- Old memories are found by a ranked search of what the mind heard: whole turns, rare words first, no model call. Actors get up to about 1500 tokens of them and the director 2500.
- A warden that fails or comes too late no longer loses the turn: every line it had to read is treated as stopped, and `onTrouble` gets the error.
- A failed narrator no longer loses a turn whose only thing to show is the director's `seen`: it is shown, when the warden passed it.
- Who stood by when somebody was taken aside remembers that, who and where, and none of the words. The plan has `apart`, an entry of this kind is marked `apart`, and what a private act changes is seen only by those who could see the act. The line is refused when it shares a rarer word with the whisper or its answer. In a prompt it is what the onlooker saw, with room of its own.
- A leak that code can see by itself (a secret or a tell word for word) reaches no prompt, also before the warden answers. What somebody does is left out when it holds a fact the hero is not getting.
- A journey ends a check left behind. The signs of a private roll are for everybody present. A faction's reports are ordered by when they reached it.
- A new fact from the record goes only to those who were there for all of the turn, so a whisper stays private. On a journey it also depends on what the fact is about (somebody met on arrival gets nothing that names what was left behind or a companion who came along), a private leaving keeps it from the other end, and it stays with the hero when the beat has clues, when a fact of the turn was not told, or the fact quotes something a witness, or a faction they report to, lacks.
- A fact counts as told when the line holds it word for word, or when the chronicler finds it in the line (`told`). What the director had somebody give is shown as a clue when they did not list it, lied or said nothing.
- A stopped or blank `seen` or `then` no longer hands the player's own words to other people.
- The warden also reads `seen`, `travel.then`, gained items and the host's lines (`HostFields.lines`). The `host` event lists the stopped ones in `leaks`.
- A failed narrator or actor no longer loses the turn. `SeatError.as` says whose seat failed. `timeoutMs` can be set for each role.
- When code or the warden stops the director's line for those who stood by, or the plan has none, the warden's model writes what eyes could tell, after the scene is shown. It is read by the same checks, and the plain line stays when it fails.
- The plan has `items`: what changes hands by the act.
- What was said out of somebody's hearing is marked "in confidence" in the memory of those who heard it and in the director's, and an actor is told not to repeat it in front of others without a reason of their own, and never to deny it.
- A first name alone is a name: a word of a name teaches it when it can only mean that person, and somebody who does not know the name does not read it either.
- Somebody with nothing to hide answers, puts right what the player got wrong, and stays with a lie told before. What the player says of their own stands, and the narrator does not say their act back.
- A `cast` seat writes the whole scene in one call, the prose and the lines of all who speak and hear the same, so that they answer one another in the place they stand in. The narrator then runs only when nobody speaks. With it up to four speak, not two. A line that gives what only another speaker has is dropped, and so is prose that holds what the hero does not have.
- A `solo` seat decides the turn and writes its scene in one call. That call reads every secret, so what it wrote is checked by code and read whole by the warden before it is shown. A scene that fails goes to the cast or the actors with the plan already made (1 and 3 of 80 turns in the last two measures).
- With a `solo` seat, each spoken line is also read against what the hero told, wrote or showed to only some of those here. A line that lets it out is left out, or asked for again alone, and the rest of the scene stands. Hints still get past it: 2 in the last test run of 80 turns and 57 questions, and a guess that happens to be right is not stopped. The writer gets the words of a confidence only when its holder may be the one spoken to, or when the player names nobody and touches it.
- A `solo` scene is asked for about 90 words of prose in two short paragraphs and two to four short lines. The second paragraph is somebody else whom the act reaches, people do things to each other, about one image a scene is allowed, and the end leaves the player something to act on. On 60 recorded turns with Opus, two blind judges preferred it to the shorter, plainer scene. It costs about 80 output tokens more a turn, and it repeats itself more within a scene.
- Somebody who is asked by a person who may hear it names the thing plainly and answers each part of the question, also when the player told it to them.
- The writer of a `solo` scene thinks briefly before it. Blind judges preferred it, and it costs time: the median wait was 12.7 s on two test campaigns, against 8.6 s without the thought. With a provider that streams, the scene is checked while the rest of the answer is still being written.
- The prompt of the `solo` seat keeps what stays the same at its start, in the same order from turn to turn, and `Call.stable` says where those parts end. The API provider reads them from the cache. A host that makes a new table for each turn passes `shelf` (`emptyShelf()`), or little of it is read from the cache. In that prompt a memory now has the number and the time of its turn, not how long ago it was.
- Prose of a `solo` scene that gives something away costs that sentence, not the whole scene. When the rest does not read on without it, the narrator writes that one sentence again.
- The warden says how much of a fact a line tells, and a line that only hints at one is no longer stopped.
- The words of a note are not learnt from the record by those who only saw it go by.
- Those who watch a private act from out of earshot remember what changed hands when eyes could tell it (a folded paper), and still none of the words.
- Looking at or trying a thing gives a finding, an act in steps is seen being done, several requests each get an answer, and a scene ends on something to do.
- What the player's words say they already share with somebody (a sign, a promise) reaches that person, as something that was there before.
- What presses (a tide, a date, a thing wearing out) is kept for its place and given back to the director, so that it moves on and ends.
- A question near what somebody keeps back gets a true answer that stops short of it, and a question gets its answer in the same turn. A lone actor does not repeat its own openings and gestures.
- The director judges who hears each act by the act itself: what is said aloud is for everyone present, also right after a whisper.
- With `linesLast`, the narrator works beside the actors, not after them: it is told who is about to speak, and code writes what they do before their line.
- The director leaves the empty fields of its plan out, and code fills them in. A plan is shorter, so the player waits less.
- `claudeCli` no longer loads the instructions, skills or output style of whoever runs it. It sets an effort for each role (`efforts`) and reports `apiMs`.
- `TableOptions.onBlock` hands over each block of the scene as soon as it has passed the warden and the walls. The API seat streams for it (`Call.onText`), and the bench reports the wait until the first words.
- The bench counts the wait until the first words from the request, not from the time the call waits for a free place in the bench.
- A scene written in one call keeps more walls: a line does not repeat what only others remember, prose does not run ahead of the line that gives, somebody made dead says nothing, and a scene with no usable line is told the other way. A fact said by words counts as told, listed or not. The player's words are kept in the save as typed (`Entry.typed`).
- A scene written in one call that leaves out somebody who was to speak is asked for again, and then that one is asked alone.
- A scene that one call writes holds a confidence that one of its speakers lacks only when it is that of the one the player speaks to, named or else first, so nobody guesses at what only another was told. A question put to everybody leaves it out unless the player looks back at it.
- Those who watched a private act remember what they could see of it: the director's sentence is now compared with the quoted words only, and the warden refuses it when it holds more than eyes could tell. The plain line no longer says that anybody went anywhere, and is in French in a French story.
- What presses no longer nags: a further step is told every third turn at most, or when time has passed; after three turns passed over the director settles it; nothing new is asked right after it ends; and the scene is told what the player has already heard.
- The director runs at low effort by default. In the bench it answers about a second sooner, and gets as many probes right.
- A spoken line holds only what is said: a gesture between asterisks, brackets or parentheses is taken out before the line is checked, kept or shown. An older save gives its lines to the prompts without them.
- A place that the director names in its own words is entered when the world has it, so the architect no longer writes it and its people a second time.
- A name that the hero has heard stays in the prose when somebody they have not met has the same name.
- A line written again that says more of a confidence than the stopped one counts as stopped. When no new line can stand, the player asked nothing and somebody else speaks, the scene is shown without it.
- A scene written in one call opens on what the player's act brings about, not on the act told again.
- With `onBlock`, a `solo` turn hands over each block as soon as the walls, the warden and the keeper have passed it, while the call still writes. What was handed over is never written again. The seat now writes `heard`, `seenBy` and `travel` before the scene, and the fields that a game adds no longer keep the scene from being read early.
- `soloAtOnce` in the options of the table has the `solo` seat answer without its brief thought, for a model that plays well without one.

## 0.6.2 (2026-09-08)

### Documentation

- Refresh the npm README and package description around narrative state and character knowledge.
- Add a runnable keyless example covering entity resolution, event commit and witness knowledge.
- Correct CLI setup: install the SQLite peer, omit the router's embeddings tier and pass the config on every call.
- Replace stale version notes and test counts with current limits, and use explicit GitHub links for documentation.

No runtime behavior changes. No campaign migration is required.

## 0.6.1 — the model stops writing its own uptake

### Breaking

- **`commit_narrative` refuses a caller-supplied `PLAYER_UPTAKE`**
  ([#52](https://github.com/JeanDes-Code/sneq-narrative-system/issues/52)).
  `PLAYER_UPTAKE` is the one promotion kind the engine derives itself:
  `detectUptake` searches `playerUtterance` for each provisional invention's
  `surfaceTokens`. The comment above the merge said a caller could not fake it
  past that detection. It could. The merge deduped by `inventionId` only and
  never read the kind, so a hand-written `PLAYER_UPTAKE` for an invention the
  engine did not detect passed straight through.

  It did not widen what can be promoted. `decidePromotion` never reads the kind
  either, so a faked `PLAYER_UPTAKE` promoted exactly what a truthful
  `WORLD_CONSEQUENCE` would. What it corrupted is the audit trail: the
  `InventionTransition` recorded a promotion route that never happened, and
  anything asking *why did this become canon* got a wrong answer. That is the
  model writing an effect, the same class as 0.5.1's token guard and 0.6.0's
  `standing` guard.

  Refusal takes the same posture as both: `SneqValidationError`, fail-closed and
  atomic. One faked entry rejects the whole bundle, a rejected bundle writes
  nothing, and the message names the corrective call. Whether the engine also
  detected uptake for that invention makes no difference; the entry is refused
  either way.

  Breaking for a caller that hand-wrote `PLAYER_UPTAKE` as a convenience. Drop
  the entry and pass the player's raw text as `playerUtterance`; the engine
  derives the evidence. The other three kinds, `WORLD_CONSEQUENCE`,
  `RECONFIRMATION` and `OFFICIAL_RECORD`, are unchanged: only the world can
  witness those, so the caller still supplies them.

## 0.6.0 — the model stops writing its own standing

0.5.0 closed the hole where the model chose what would promote its own
inventions. This closes the other one it left open, and adds the counter that
was missing on the one channel the model *should* own.

Both changes come from [#46](https://github.com/JeanDes-Code/sneq-narrative-system/issues/46),
filed while integrating the engine into a real campaign.

### Breaking

- **`commit_narrative`'s `holders[]` may create a holder, never re-price one.**
  `standing` gates carriage delivery and is 40% of the `socialPosition` salience
  factor. The bundle let a model write it on a holder that **already exists**, so
  a model could raise a holder's standing and thereby hand itself the news the
  `minStanding` gate was withholding. That is the model writing an effect.

  §5.3 already ruled holder authoring a host concern *and then* put holder
  creation in the bundle. Both halves are in the code, and together they undo the
  first. The line now runs between them: create yes, re-price no.
  `campaign.upsertHolder` and the CLI `upsert-holder` command keep full
  authority — nothing about the host path changed.

  Refusal is loud and fail-closed, in the same posture as 0.5.1's invention-token
  guard: one re-priced holder rejects the whole bundle, a rejected bundle writes
  nothing, and the message names `upsert-holder` as the corrective call.

  `standingOverride` is guarded identically. `deriveBeliefs` collapses both
  fields into a single value, so they are one effects channel wearing two field
  names. Two further ways to move that channel are refused too: **erasing** an
  existing override (the upsert writes the whole holder, so omitting the field
  wipes it), and **flipping** an existing holder's `kind`.

  Breaking for a caller that re-sent whole holder records on every turn. A caller
  should catch `SneqValidationError` and drop the holder from the bundle, or move
  the write to `upsertHolder`.

- **`CommitContext.communities` becomes `CommitContext.holders`.** Only affects
  out-of-tree adapters calling the exported `decideCommitNarrative` (§13's Convex
  adapter). It is now `Holder[]` — every holder, not just the groups — and the
  `ALL_KNOWN_COMMUNITIES` targets are derived inside. A pure decision cannot tell
  a creation from an edit against a list it was never handed. The break is a
  compile error, which is the point: an adapter that silently passed the old
  narrow list would have skipped the guard entirely.

### Added

- **`doctor` counts the gravity distribution.** `gravity` is 40% of salience and
  gates all auto-dispatch, and no counter ever looked at the answers. `doctor`
  counted uncovered and unroutable routes but never the distribution that
  produces them.

  This does **not** police it. A 0–3 band is a closed question, which is the
  shape the consuming doctrine licenses, and nothing in the ledger can derive how
  much a thing mattered — that is a narrative judgement and the model is the
  right source for it. So: count it, do not lock it, the move already made for
  `OUT_OF_BAND` and the `public` tag.

  The new `gravity-distribution` check reports the histogram always, and WARNs on
  the two degenerate shapes: **everything at `0`** (dispatch only fires above 0,
  so no carriage ever leaves and the world goes silently deaf — no other counter
  shows this) and **everything at the top band** (every event clears every rule,
  so the fan-out cap chooses who hears what instead of your policy).

  WARN rather than FAIL, deliberately: every FAIL in that file names a corrective
  call, and no call fixes a narrator's judgement — you fix the prompt. The CLI
  exits 1 on FAIL only, so this line is read, never enforced.

  Below 8 events it reports the histogram as `INFO` and judges nothing. Three
  events all at `0` is a quiet afternoon, not a deaf world, and a fresh campaign
  should not open with a warning it cannot act on. `INFO` stays out of the
  roll-up.

### Refused, with reasons

Two asks from #46 were declined and should not be re-opened without new evidence.
**`standing` derived rather than stored**: there is no ledger signal for social
position, and inventing one would mean the engine deciding what raises a person
in the world's eyes — fiction semantics SNEQ owns none of. **`sharedWith` on
`HolderContext`**: it reports another holder's knowledge state, which is the
exact class of thing the seam exists to withhold, and it is O(holders at place ×
ledger) on every read. If wanted later it should be an explicit opt-in call, not
a field riding every read.

## 0.5.1 — the model stops choosing its own promotion trigger

A patch, and one of the three is a real hole in 0.5.0's central claim.

### Fixed

- **An invention's `surfaceTokens` are validated at commit** ([#46](https://github.com/JeanDes-Code/sneq-narrative-system/issues/46)).
  Those tokens are the alphabet `detectUptake` searches the player's utterance
  for, and a match promotes the invention into canon. They arrive from the
  model, and nothing looked at them — so the model chose the string whose later
  appearance would make its own invention true. An invention tagged `"le"` was
  promoted by the next French sentence the player typed.

  Two guards, because neither catches the other's case. **Provenance**: the
  token must occur in `sourceNarration`, so it can only be something the player
  actually read. **Distinctiveness**: it must not be a stopword or a fragment,
  reusing the 204-entry list already in `core/stopwords.ts`. Provenance alone
  does not close it — `sourceNarration` is model-supplied too, and `"le"` occurs
  in nearly all French prose, so it passes a presence check trivially.

  This raises the floor; it does not make the channel safe. A common noun that
  is not a stopword still passes, and catching that needs a frequency model the
  engine does not have. The durable answer is to stop detecting uptake from raw
  prose at all.

  Breaking for a caller that was sending junk tokens — deliberately, and in the
  same posture as the event-side check it mirrors. Note the rejection is
  **fail-closed and atomic**: one bland token rejects the whole bundle, not just
  the offending invention. That is the right direction for a field whose
  permissive default created the hole, but a caller should catch
  `SneqValidationError` and re-ask rather than let it surface.

- **The forbidden set drops tokens that cannot carry a secret** ([#46](https://github.com/JeanDes-Code/sneq-narrative-system/issues/46)).
  The same list, on the containment side. Model-supplied `surfaceTokens` reach
  the forbidden set from events and records too, and a record's `key` and
  `value` join it automatically — none of those paths checked distinctiveness.
  One `"le"` on one event forbade the commonest word in French for every holder
  who had not learned that event: `assertContainment` threw on harmless
  payloads, and `filterTranscript` dropped legitimate entries **in silence**.

  Filtered at read time rather than rejected at commit, deliberately. A record
  key like `"age"` is legitimate data that merely makes a poor token, and
  filtering also repairs campaigns whose ledgers already hold such tokens.
  Removing them cannot leak — a stopword conveys nothing, which is what makes
  it a stopword.

  It does mean an entity whose *entire* name is a stopword or two letters long
  is not protected by substring containment. It never was: blocking every
  payload containing `"or"` is refusal to answer, not protection.

- **`build` now cleans first.** `tsc` never removes outputs whose source has
  been deleted, so `dist/` accumulated orphans across releases and `npm pack`
  carried them. The 0.5.0 tarball came within one command of shipping
  `dist/core/propagation.js` — the machinery its own README says was removed.
  `prepublishOnly` runs `build`, so it inherits the clean.

- **Peer ranges no longer freeze the minor.** `^0.30.0` means `<0.31` for a `0.x`
  package, so `@anthropic-ai/sdk` was bounded against `0.117.1` published, and
  `@google/generative-ai` against `0.24.1` — an `ERESOLVE` for any consumer on a
  current SDK. Both widened to `>=x.y.0 <1`. The providers use only
  `messages.create`, `getGenerativeModel` and `embedContent`, stable across the
  range. Present since 0.3.0, not a 0.5.0 regression.

## 0.5.0 — stratified knowledge

The release the whole `v0.4` design work was for. One breaking release; there is no
0.4.0, and no migration window.

Design of record: [`docs/tech/9-sneq-v04-stratified-knowledge-spec-2026-08-06.md`](./docs/tech/9-sneq-v04-stratified-knowledge-spec-2026-08-06.md).
Build order: [`docs/tech/10-v05-build-handoff-2026-08-14.md`](./docs/tech/10-v05-build-handoff-2026-08-14.md).

### The change in one paragraph

Knowledge stopped being global. An event happens at a place on a world **day**; whoever
was there witnesses it; everybody else learns it only when news physically reaches them,
along a declared route, at a declared speed, subject to standing and realm borders. So
there is no longer any call that answers *what is true* — every read of world knowledge is
for a named **holder**, and a character cannot leak a fact the API never handed over.

### Added

- **The turn pipeline (§11)**, on `CampaignContext`: `ingestPlayerInput`,
  `getHolderContext`, `renderContextBlock`, `filterTranscript`, `assertContainment`,
  `validateNarration` (holder-aware), `commitNarrative`, `advanceTurn({ days })`.
- **`sneq__get_holder_context { holderId | entityId, about?, topK? }`** — the only read of
  world knowledge, and it is always somebody's. The `entityId` form runs the resolution
  cascade in the engine and names the road it took.
- **`sneq__commit_narrative`** — the whole turn as one atomic bundle, idempotent by
  `operationId`. Replaces five order-sensitive writes in an agent loop.
- **A ledger**: events, official records, holders, carriages, carriage effects, provisional
  inventions and invention transitions. Append-only — the repository contract exposes no
  mutation method, and the contract test asserts the absence of one.
- **`CanonicalAttribute` as a deterministic fold** over that ledger, with exactly three
  producers: an act's explicit `sets`, a promoted invention, and migrated legacy facts.
  `rebuild(ledger) === projection` is a contract test.
- **A world clock.** `commit_narrative.daysElapsed` is required; `advance_turn --days` moves
  it out of band.
- **`sneq-engine doctor`** — a conformance checklist that says *why* a campaign is
  misbehaving. Exits 1 on a FAIL so a wrapper can gate on it.
- **Four CLI commands**: `doctor`, `upsert-holder`, `show-dispatch-policy`,
  `set-dispatch-policy`. Plus `--holder`, `--entity`, `--days`, and `--source out-of-band`.
- **`setEmbeddingDim` + `reindexEmbeddings`** on the repository contract — moving a campaign
  between embedding dimensions is a supported migration instead of "start a new campaign".
- **The public-token exemption.** Tag an entity `public` and its *name* stops being withheld
  by the containment floor. What happened to it is still withheld.
- **New errors, each with its own CLI exit code**: `SneqUnknownHolderError`,
  `SneqEmbeddingDimError`, and `SneqContainmentError` on the CLI as `CONTAINMENT_VIOLATION`.

### Changed

- **`sneq__get_entity` returns identity only** — and now says so. It never returned
  attributes; the description claimed it did, and agents believed it.
- **`sneq__add_constraint` requires a `role`.** 0.3 hardcoded `INFERENCE_IA` for every
  constraint, which left `REGLE_MONDE` with no producer at all. Constraints are now read for
  real: they gate invention promotion.
- **`sneq__validate_narration` can block.** Its report gains a `verdict` of `PASS` /
  `REPAIR` / `BLOCK`, an optional containment result, and a `repairHint`. `strict` is read
  for the first time — it was accepted at the schema and the hook and consulted nowhere.
- **`prepare-turn` returns the frame only** when no holder is named: day, turn, scene,
  present entities by identity. Add `--holder`/`--entity` for that holder's knowledge.
- **A canon-contradicted invention is silently rejected.** No error, no interrupt. Replacing
  a value on a key is state evolution, not a conflict — history lives in the ledger.
- **Promotion is detected by the engine.** Pass the player's raw text as
  `commit_narrative.playerUtterance`; caller-supplied `PLAYER_UPTAKE` evidence cannot
  outrank the detection that runs at commit.
- `advanceTurn(summary)` → `advanceTurn({ summary?, days? })`, returning `worldDay` and a
  world-health report.
- The skill file was **rewritten, not updated**, including its frontmatter `description` —
  the routing trigger that decides whether an agent loads it at all.

### Removed

- **`sneq__get_relevant_facts`** — the omniscient read. Keeping it would have made the whole
  seam decorative.
- **`sneq__register_fact`** — it asked a stochastic process to invent a stable
  `attributeKey` across a 400-turn campaign, and let GM narration walk into canon unchecked.
- **`AttributFige`**, with no alias. Use `CanonicalAttribute`; the old shape survives only
  as `LegacyFact`, the migration's read type.
- **`Repository.appendFact` / `getFigedAttributes` / `queryFacts`** and `FactQuery`.
- **`propagate`** and its types. Constraint propagation through the relation graph had zero
  call sites. A character reacts when they *learn*, which is what the belief layer models.
- `decideRegisterFact` and the `RegisterFact*` types from `sneq-engine/atomic`. Use
  `decideCommitNarrative`.

### Fixed

- **A migrated 0.3 campaign was never bootstrapped** — no default realm entity, no default
  group, so the holder cascade had no floor and nothing could be derived for anybody. A
  migrated campaign was unplayable. Found by the `doctor` gate during the build.
- **`operationId` now does what the docs always said.** It was written seven times and read
  zero, while being documented as shipped idempotency. `commit_narrative` is idempotent on
  it for real, through a bounded per-campaign ring.

### Migration

SQLite schema v6, JSON save format v2, both automatic on open and neither additive:
`figed` becomes `canonical_attributes`, per-entity day-0 events are synthesized, observation
blobs are rewritten, and constraints are audited for value-type coherence (findings flagged,
never auto-fixed, never deleted). **The migration never runs twice — back up your file.**

Full steps, including the out-of-tree Convex work: [`UPGRADING.md`](./UPGRADING.md).

## 0.3.1 — honest surface

Tagged for history; **never published to npm**. 0.5.0 overtook it, and publishing a package
whose skill file and tool descriptions break days later would have been the exact confusion
0.5.0 exists to clean up.

No new features. This release made the package stop claiming things it did not do.

### Changed

- **Breaking, deliberately:** the tools that take an `EntityID` now reject a value this
  campaign does not know, throwing `SneqUnknownEntityError` (CLI: `ENTITY_NOT_FOUND`, exit
  1). `EntityID` is a compile-time brand, so nothing checked it at runtime: a model typing
  `"la taverne du Cerf"` into an id field was accepted, the scene was declared with nobody
  in it, every later read came back empty, and no error was raised. `sneq__get_entity` is
  untouched — `null` is its honest answer, and an explicit null was never a silent failure.
- **All ten tool descriptions rewritten** to state what they return, what they do *not*
  return, the failure mode the caller must handle, and the call that has to come first.
- **`operationId` documented honestly**: the engine did not deduplicate on it, and the
  built-in strategy ignored the field. The code was right; the docs, including the published
  `docs/api.md`, were wrong.

### Fixed

- `docs/api.md` shipped **795 dead links** into a gitignored directory, and it is in
  `package.json#files`, so a broken copy went to npm. Root cause: the documented `pnpm docs`
  never ran the script — `docs` is one of npm's own commands, so pnpm proxied it and opened
  the homepage in a browser, exit 0. The script is now `docs:build`, it runs in CI, and the
  assembler refuses to write a file containing a dead link.

## 0.2.0

Tagged. See `git log v0.2.0`.

## 0.1.0

First tagged release. See [`UPGRADING.md`](./UPGRADING.md) for the migration notes that
shipped with it.
