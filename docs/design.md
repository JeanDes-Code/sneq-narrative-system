# Design

## What went wrong before

SNEQ 0.6 was a library of ten tools that one narrator model was expected to call, in the right order, around its own writing. Four things followed from that.

1. **The rules depended on the model remembering them.** If it skipped the tool, nothing was recorded and nothing complained. The host had to run a pipeline of eight phases to make up for it.
2. **One prompt held every secret.** Knowledge was tracked by character, but one model still spoke for all of them. Containment meant searching the finished prose for forbidden tokens. A model leaks by paraphrase, which that search cannot see.
3. **The model had to write the bookkeeping.** Each turn needed a large commit with weights, carriers and surface tokens, which it filled in badly.
4. **There were no agents.** Characters and factions were records. Nobody wanted anything.

## The turn

```
player's words
  └─ director ──── a plan: ids and a few plain lines
       └─ vet() ── code: do the ids exist, is the secret earned, can both be true?
            ├─ warden ─── do the director's own lines give something away?
            ├─ actors ─── one call per speaker, in order, each with its own mind
            └─ architect  (only when the hero goes somewhere new)
                 └─ narrator ── the prose around the spoken lines
                      └─ the beat is shown
                           ├─ chronicler ── what the prose made true
                           └─ factions ──── if hours have passed
```

**Code decides who is asked and what they may see.** No agent has a tool, and none has to remember a step.

**With a `cast` seat, the scene is one call.** A narrator that writes around lines it did not write tends to describe the place again, and actors called one after the other hardly answer each other. So `src/agents/cast.ts` writes the whole scene: blocks of prose and lines, in order, for every turn in which somebody who hears speaks. The prompt holds what the hero sees and what has just happened, then a part for each speaker: who they are, their order, and what only they have. What some have and others not is written once, under their names. Each has the room of a lone actor. The director may then name four speakers instead of two. Somebody out of earshot still gets an actor call. The narrator runs when nobody speaks. When the cast call fails, the actors and the narrator run as without the seat.

This gives up the strongest wall between those speakers: one model reads all their parts. A secret that somebody keeps back is still not in their part. The prose is the riskier half: the one who writes it can see what each speaker knows. Code drops a prose block that holds a secret, or a fact of a part that the hero does not have. If no prose is left, the lines are shown with what happened. Code drops a line that holds, word for word or by a tell, a fact that its speaker lacks and another part holds, unless it was said by then. It does not see a paraphrase, a memory that is no fact, or what a line only hints at. A call for each speaker has none of these gaps.

**With a `solo` seat, the plan and the scene are one call.** The one who writes a cast scene does not know why anything happens, so its gestures tend to be decoration. `src/agents/solo.ts` asks one agent for both. It gets what the director gets and what each person present has, every item once and marked with who has it. It answers with blocks as the cast does, then the plan. Code reads who speaks and what they give from the lines.

`vet()` treats that plan like any other. The scene then has to stand:

- The plan as allowed must still be the one that the scene tells. A refused check, clue, move or speaker sends it back. So does a fact given by somebody who may not.
- The blocks go through the walls of a cast scene, on a copy of the world.
- The warden reads all of it for facts. A find is no leak when its speaker may say that fact, or somebody who may says it in the same scene. With each find it says how much of the fact the line tells. Only "all" and "most" stop a line. Asked just for the line and the fact, a small model that answers without a thought pairs people with their own secrets: on 24 clean scenes it named a line in 19, and in 5 or 6 of them it was prose. With this word, no prose was named, and it found 14 of 16 planted leaks, against 9 and 11 before.
- The keeper (`src/agents/keeper.ts`, on the warden's seat) reads each line that could let out a confidence: what the hero told, wrote or showed to only some of those here. It is one short call for each line. A holder's hint counts as much as the thing itself. The line is compared only with confidences whose words the one call had in its prompt, since the others can not slip. The rest are looked at only when the line has a rare word of one that its speaker lacks. So a free guess that happens to be right is shown. A bare question ("what did you do?") is no confidence, and neither the speaker's own words nor what they were told count against a line that the player alone hears. This keeps the list short in a long campaign: on a world of 1000 turns, most lines have nothing to be compared with, and none had more than 4. What the player asks for aloud is no longer held against the one they ask (below, "A confidence belongs to the player's character"). Code alone stops a line with a proper name out of a confidence that its speaker or a listener never met, and one that takes up a word whispered in the same turn.

The readers do not wait for the whole answer when the provider streams. The blocks come first in it, so the keeper gets a line as soon as that line is closed, and the warden gets the scene when the last block is closed, while the record is still being written. An early answer counts only if the finished scene has the same words, heard by the same people, after the same lines. Otherwise it is asked for again.

**With `onBlock`, a block of that scene is shown while the rest is written.** The conditions, in `#readAhead` of `src/table.ts`:

- The turn is known to be one with a scene, and it is known who can see or hear the act. So `heard`, `seenBy` and `travel` come first in the answer, about 20 tokens before the scene. They are required fields, because the API keeps the order of the schema for those only. An answer that has them later is shown when it is whole.
- Every wall passes the scene up to this block. The rest of the record is not there yet, so the walls are at least as strict as they are at the end.
- The warden has read the scene up to this block, and the keeper the line. That is one more short call of the warden for each block but the last.
- Every block before it was given.

An early reading can only clear a block. When it does not, nothing more is shown until the answer is whole, and the end of the turn decides with everything in hand, as it does for a host that does not read along. The record is then the same, event for event.

A block that was given is final, so no scene is written over it:

- A later line or sentence that is stopped is left out or mended in its place. When that would have cost the whole scene, it is only left out, and a person who was asked something can end up silent.
- A plan that is refused in part (a check, a clue) is played without that part. The scene stays.
- A call that dies, or an answer that is not the one that was shown, is taken as if it had ended there: the blocks that are whole are read as usual, and the fields that are whole are the record. The player's own words stand for `seen` when it is missing. A check that was not written yet is not asked for.
- When a reader fails, only what it had cleared stays.

`onTrouble` says so each time. Somebody who walks in during the turn is in `moves`, which comes late: a line that was shown early was not read with them in the room.

The one call is asked for about 90 words of prose and two to four short lines, and is told to think briefly about the people first: what each wants, what they will not say, how they talk. That thought is most of the wait. A shorter one was written 2.7 s sooner and lost to it on play, people and prose in blind pairs with two judges. It did not change how often somebody hinted at a confidence.

**What stays the same comes first in its prompt.** A provider can read the start of a prompt from its cache for a small part of the price, up to the first letter that has changed. So the prompt has the place first, then a shelf of facts and memories (`src/shelf.ts`), then the people, then this turn: what was just said comes last, right before the player's words. A line stays on the shelf where it was put while it is true, also on a turn that does not ask for it, until 12,000 characters lie there unasked. What depends on who is spoken to, such as a confidence, never goes there: it is given for one turn. The lines are not in the order it all happened, so each turn has its number and time over it. Facts that somebody here does not know go after the rest of what is added with them: their lines say who has them, and change when one more person hears of them. A journey changes the place, so everything is written again. On two recorded games of 200 turns, counted without a model, the prompt grew by 22 % and 31 % and its price on Opus fell by 26 % and 33 %, with turns less than five minutes apart. On the API, 22 turns in a row of each, with an answer of 520 tokens counted in, cost USD 0.031 and 0.040 for the call, against 0.041 and 0.048 before. `Call.stable` says where the stable parts end.

A stopped line does not cost the scene. It is left out, with any later line that takes up its rare words. When that would leave the one who was asked without a word, or nobody speaking, an actor writes that one line again and it is read again. If that one is stopped too, the actor is asked for a dodge. A new line that has more words of the confidence than the stopped one is no better, and counts as stopped even when the keeper would let it through. When the dodge fails as well, the line is left out if the same person says more, or if the player asked nothing and somebody else speaks. When the player asked something, the answer is also asked for again even if the same person says more, because a dropped answer is a memory lost. `onTrouble` says when a line was left out or asked for again. A line that is stopped every time or a reader that fails sends the whole scene back. The keeper reads the lines of the ordinary road too after that, because somebody who has only their own part can still hint at a confidence. A table with no `solo` seat has no keeper.

Stopped prose costs one sentence. The warden reads the prose by the sentence, each as a line of its own, and what it stops is left out. So is a sentence that a wall stops: code tries the sentences of a stopped block one by one, and drops the whole block when the words of the fact run over two of them. No model is asked when the rest reads on by itself. Code says that it does not in these cases (`#mended` in `src/table.ts`):

- The sentence opened the scene, and nothing after it in that block takes up the player's words.
- The next one opens on "it", "but", "elle" or a word like these, or on "he" or "she" when the lost one named that person.
- Something later has a rarer word of the lost sentence that the player has not read elsewhere: a spoken line, more prose, or what the turn changed.

The narrator then writes one sentence for that gap. It gets the rest of the scene and has the hero's eyes, so only the walls read what it wrote. When two gaps are missed, or nothing usable comes, the sentence is only left out, and so is one right after it that says "it" of what is gone. The whole scene is written again only when nothing clean is left of it.

Prose may show what somebody tells in the same scene: a red dog at the door, and then the line of the one who knows how long it has slept there. The warden says which facts it finds in which line. When it finds one in the words of somebody who may tell it, neither the warden nor a wall stops the prose that has it too. If that line has to go, the prose that leaned on it goes with it.

The prompt is narrowed first, since a writer that has read a confidence lets others guess it. The words of a confidence are in it only when somebody who has it may be the one spoken to, or when the player speaks to nobody by name and touches it. Otherwise the writer gets a note that this person has something in confidence and that it does not come up here.

**A confidence belongs to the player's character, who may ask for it aloud.** Then the one who has it says it, plainly, before everybody. `src/asked.ts` decides from the words of the act whether it is such a question: put to one person who is here, and about what the two of them said, or close to its words. The prompt then marks those memories "in confidence, open to" that person, and the keeper does not compare that person's lines with them. Everybody else is read as before. Two things close it again. One is a secret the player asked for back then ("tell nobody", "not in front of Hester" when Hester is here), and code looks for those words. The other is harm it would plainly do the player with somebody here. Code can see only a crime owned up to, so the rest is left to the writer. A held-back answer is one short line with a way to hear it apart. Once it is said aloud, those who were there have it too, and the keeper lets them speak of it.

On both roads, a fact from the record that holds the words of a note is not learnt by those who only saw the note go by.

When it can not stand, the director is not asked again: the turn goes on from the vetted plan as without the seat. If the call itself fails, the director is asked. The gaps are those of a cast scene, and larger, because the writer also reads what people keep back and what is still open. See [ADR 7](adr/0007-one-writer-may-see-all-if-its-words-are-read.md).

**A plan is checked before anyone acts on it.** `vet` in `src/plan.ts` removes what can't be and says why. The seat is asked once more with those faults. If they are still there, the rest of the plan is played without them. A stubborn model costs one call, never a turn.

**The warden runs beside the actors, not before them.** Most lines are clean, so waiting for it would slow every turn. What code can see by itself, a secret or a tell word for word, needs no wait: no prompt of the turn gets it. When the warden stops a line, the actors start over without it.

**With the lines last, the narrator runs beside the actors too.** A host that shows speech after the prose (`linesLast`) has nothing in the prose that must follow a line, so the narrator need not wait for the lines. It is told who is about to speak, by the names the hero has for them, and that their speech is shown after its prose: it must not write, guess or announce it, nor say that somebody stays silent. It never had what a person does, so code writes that as a prose block before their line ("The tall watchman spits over the rail."), and the actor is told that the player reads it as written. It starts on the same bet as the actors, that the warden stops nothing more. If a stopped line was in its prompt, it starts over on the clean ones, and the first answer is paid for and never shown. It runs beside the actors on a roll and on arrival too. What stays in sequence: the director before everything, since it says who speaks; the architect before the narrator and the actors of a new place, since it makes the place; the chronicler and the factions after the beat, since they read it. Without `linesLast` the narrator gets the lines and places them.

**The scene can be read while it is written.** With `onBlock` in the options of the table, the host gets each block once it is complete, the warden has passed the turn and every wall has passed the block. The blocks of the result are the same, first and in the same order. What was handed over is never taken back: the seat is not asked again, a later block that fails is left out, and if the call dies mid-way with a line or needed prose already shown, the turn stands and what happened and did not reach the player follows in plain words. The API seat streams. A seat that does not leaves everything as it was, with all blocks handed over at the end.

**One failed seat does not always lose the turn.** Without the narrator, the beat is what happened and what was said, in plain lines, with the clues and what is pending. With none of those, it is the director's `seen`, if the warden passed it, and otherwise the turn fails. Without an actor, that person is silent. Without the director the turn fails. Without the warden, every line it had to read counts as stopped: none is shown, the actors start over without them, and the turn goes on. `onTrouble` gets the error, which names the seat.

**What changes hands is in the plan.** The director names what the hero gets or gives up by the act itself, and code changes the items. The chronicler catches what the plan missed.

**A line holds only what is said.** Writers put gestures into speech, between asterisks, brackets or parentheses. `src/spoken.ts` takes those out before any check reads the line, and keeps a word that is only stressed. A line that was nothing but a gesture goes. The lines of an older save are cleaned when it is replayed, and the save itself stays as it was.

**Spoken lines are placed, not rewritten.** The narrator receives them numbered and says where each one goes. It can't change a word. With `linesLast` it does not get them at all, and code puts them after its prose. What a person does is left out when it holds, word for word, a fact or a tell that the hero does not have by the end of the lines: it would be on the page and not in the hero's mind. A fact that this person hands over counts in what they do as it does in what they say.

## Knowledge

Every fact has holders. A mind gets a fact by knowing it from the start, by being there when it was told or shown, or, for a faction, when a member's report arrives. `src/view.ts` builds every prompt of an actor, a faction, the narrator and the chronicler from that and from nothing else.

Knowing a fact and having it in a prompt are two things. A long campaign has more facts than a prompt should hold. An actor or a faction gets what an author or the architect wrote, what it hands over and the newest, then those of the chronicler's facts that the player's words bring back, inside a budget of characters. The director gets the true facts the same way, plus what somebody here keeps back and what a clue or the open check can lay bare. `seal`, the warden and the checks on a plan read what a mind knows (`factsOf`), never what fitted.

What the hero says of themselves is contradicted in other words than it was said in ("cook to a bishop", then "I only ever mended pumps"), which no search by words finds. The chronicler copies those pieces out of the player's words, and code keeps one only when the player did write it. When the player speaks of themselves again (code looks for "I", "my", "je", "mon" and their like; in a language other than English or French it does not look and always adds them), each mind gets the pieces of the turns it heard, on top of the searched memories, up to 9000 characters: those that share words with the cue, then the oldest. A save without them is searched as before.

An actor's words decide what was told. Code takes a fact the actor listed as told when the words hold it or one of its `tells`, word for word. Other words can be a paraphrase or a denial, so the chronicler reads them and says which facts the lines give; it counts them as told when it fails. A lie tells nothing. When the director had somebody give a fact and they did not list it, lied or said nothing, the hero reads it as a clue and nobody else learns it.

A new fact of the chronicler goes to those who were there for everything in that turn, so a whisper stays with its listener. Those who stood by get an entry of their own: who went apart with whom, where and how it looked. The director writes it, the warden reads it, and code refuses it when it quotes speech or holds a tell that one of them lacks; it then writes a plain line. So is a line that shares a rarer word with the whisper or with the answer to it, since the warden has no reason to stop what the hero knows. In a turn that played no roll, a plain line, or a stopped one, is then replaced after the scene is shown: the warden's model writes what eyes could tell, twice at most, and the same checks read it. The player does not wait for it. In the onlooker's prompt the entry is "what you saw", it has 2000 characters of its own, newest first, and an actor who knows the hero's name is told that "the stranger" there is this person. What the act changes (`happens`) is seen only by those who could see the act, and somebody out of earshot who speaks in the same turn gets the plain line and the signs, no more, since the answers that could betray the director's line are not all there yet. Of an act that nobody saw they get the signs only. The entry names people as its reader does. The one taken aside knows it was in confidence: in their prompt and the director's, what they heard out of somebody's hearing is marked so, and so is a fact noted in that turn. The mark is read from the onlookers' entry of the same turn, so old saves load unchanged and those without that entry show none. The actor is told not to say it in front of others without a reason of their own; code does not stop it. When the hero left on a journey and somebody at the start did not see how, a new fact stays with the hero and with those who saw it and came along. After a journey, somebody who came along must have had both ends, and somebody met on arrival only gets a fact that is about something there and, the hero aside, about nothing else. A companion who came along does not count as there. The hero alone gets it when the beat has clues, when the chronicler was asked about a fact and did not count it as told, or when it quotes a fact that one of the others, or a faction they report to, lacks.

A secret comes out in two ways: a check won against its holder, or a holder who is warm or loyal to the hero. Until then the actor gets a *cover* in its place: "yawns and looks at the water when anyone asks about tonight". An actor can't leak what it was never told.

The director is the one seat that sees everything. It returns mostly ids. Its free lines that can reach a reader go to the warden, and to a plain search for the phrases listed in `tells`. That includes `seen`, `travel.then`, the items gained and the free text of the host's own fields. The player's own words are no leak, and they are for the hero alone: with a stopped or blank `seen` the others only learn that the stranger did or said something, and with a stopped or blank `then` the stranger simply arrives. A private act is the exception: those who stood by get the line about it, or the plain one.

## Memory

A prompt cannot hold a long campaign, so a mind gets its last 12 entries, back to the first of that turn, and the older turns that this moment brings back, up to about 1500 tokens for an actor and 2500 for the director. Code picks them, with no model call (`recall` in `src/view.ts`). It searches only what that mind heard, so a whisper never comes back for somebody who was not there. The director's search is over what the hero heard.

What passed between the hero and one person has a room of its own in that person's prompt, 3000 characters, whatever the cue is: a later question about it often shares no word with it. The turns marked as in confidence come first, newest first, then the other turns that only those two heard. What does not fit is searched like the rest.

It is a search by words (BM25, so that a rare word weighs more than a common one). Case, accents and a plural "s" are ignored, words are cut to five letters, and a short list of English and French function words is left out. A turn is found and given whole, because a question and its answer are two entries. The rare words of the best turns are then searched as well. The first line of the cue, the player's words, weighs ten times more than what goes on around: the director's lines about the room are many and drown the question.

Words are all it has. It does not find a memory that the question names only in other words, such as "that fox" for a vixen, or a purse for a debt of fourteen pence. `bench/stock.mjs` measures how often the prompts of a saved run hold what is asked for.

## Truth

A `Question` holds two or more facts, none of them decided. When the hero learns one, it is settled, and its insiders have known from the start. A found clue strikes out the options it doesn't fit. This lets the story follow the player without contradicting itself: only what nobody has seen can still change.

A journey ends an open check, unless what it is on came along or is at the new place. A roll that only some could see keeps its result from the others, not the signs that come due. A failed check on the same thing with the same skill can't be repeated until the hero has learned something new.

## State

The world is a fold of a seed and a list of events (`src/world.ts`). `applyTo` is the only function that changes one. So a save can be replayed and inspected, undo cuts the list, and a turn is written whole or not at all. The world has no clock and no dice: hours pass when the plan says so, and dice come in as a function.

## What the played sessions changed

Tests with scripted answers passed before the first session. Playing with real models then showed five faults, all fixed:

| Seen | Now |
| --- | --- |
| The director wanted opening a crate to show who was in it, and was refused | A check on a thing can lay the fact itself bare, when a clue there fits it |
| A failed check could be tried again at once | It waits until the hero knows more |
| A crate opened in front of his aunt, and she went on asking where the boy was | Those who can see a check learn what it shows, and one of them may speak up |
| The boy in the crate was found, then dropped out of the story | A fact can bring out somebody hidden, who then has a seat |
| "I go back and ask the watchman" arrived, and nobody answered | People at the other end of a journey answer |

## What has not been shown

- The sessions were played by Claude agents, one per seat, through the `mailbox` provider. The tests of the `anthropic` provider run against a stand-in. `claude-cli` has made one live call, to check that it runs without the settings of its user.
- Three sessions of eight turns say nothing about a campaign of two hundred.
- The warden stopped nothing in them. Either there was nothing to stop, or it missed it. No leak was found when reading the transcripts.
- It has been measured against another Game Master in one test inside one game ([README](../README.md#measured)). No human player has judged it.
