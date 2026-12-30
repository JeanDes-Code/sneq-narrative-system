# AGENT.md

Instructions for coding agents working in this repository.

## What this is

`sneq-engine`: a harness that runs a role-playing turn and seats an AI agent in every chair. Read [docs/design.md](docs/design.md) before you change how a turn runs. ESM only, Node 20+, one hard dependency (`zod`). `@anthropic-ai/sdk` is an optional peer, and `src/index.ts` must never import it.

## Commands

```bash
pnpm install --frozen-lockfile
pnpm test            # vitest; no network, no model
pnpm typecheck       # src and test
pnpm lint            # oxlint; warnings fail too (.oxlintrc.json)
pnpm build
pnpm vitest run -t "keeps a whisper"         # one test by name
git config core.hooksPath .githooks          # once per clone
```

With that setting, `.githooks/pre-commit` runs `pnpm typecheck` and `pnpm lint` before each commit. They check the working tree, not the staged files.

## Where things are

- [GLOSSARY.md](GLOSSARY.md): the words of the engine. Use them.
- [docs/adr/](docs/adr/): decisions already made, and why.
- `src/world.ts`: types, and `applyTo`, the only function that changes a world.
- `src/view.ts`: what one mind has. `seal` guards it.
- `src/plan.ts`: what the director may ask for.
- `src/table.ts`: the turn.
- `src/agents/`: one file per seat, with its prompt, its schema and its checks.
- `src/providers/`: what can fill a seat.

## Rules

- A prompt for an actor, a faction, the narrator or the chronicler is built from `src/view.ts` and goes through `#as` in `table.ts`, which seals it. Never put a secret in one with an instruction to keep it. `solo` is the exception: it sees all, as the director does, and its scene is shown only once code and the warden have read it.
- The prompt of `solo` has two endings, a brief thought (the default) and `soloAtOnce`. The host picks, because only it knows the model.
- After a change to that prompt, count or play it with both: Sonnet with the thought, Opus at once (`bench/run.mjs --solo --solo-model <id> --solo-at-once`).
- No agent has to remember a step. If something must happen, code does it.
- What goes wrong in a plan is taken out and named. It never fails the turn.
- A new event needs a case in `applyTo`, and old saves must still replay.
- Tests script the seats (`test/helpers.ts`) and look at the prompts that were sent. After a change to a prompt, play a session too: scripted tests don't show what a model does with it.
- One PR per change. Jean gates every merge. Tags and npm releases are Jean's to make.
