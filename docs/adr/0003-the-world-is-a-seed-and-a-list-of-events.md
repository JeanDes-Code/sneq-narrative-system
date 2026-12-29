# The world is a seed and a list of events

The world is not stored and edited: it is a fold of a seed and a list of events, and one function, `applyTo`, changes it. So a save can be replayed and inspected, undo cuts the list, and a turn is written whole or not at all. 0.6 kept its state in SQLite, which 1.0 drops. No source records another alternative that was weighed.

## Consequences

Old saves must still replay, so a new event needs a case in `applyTo` and an old event keeps its meaning.

Source: [docs/design.md](../design.md#state), [CHANGELOG.md](../../CHANGELOG.md) (1.0.0-alpha.0), [AGENT.md](../../AGENT.md), commit `48f9783`, 2026-12-24.
