# The world is a seed and a list of events

The world is not stored and edited: it is a fold of a seed and a list of events, and one function, `applyTo`, changes it. So a save can be replayed and inspected, undo cuts the list, and a turn is written whole or not at all. 0.6 already had an append-only ledger, behind SQLite, memory or JSON adapters; 1.0 drops the adapters. A host that keeps its own save uses `Table.over`: it stores the world and gets the events in `changes`. No source records another alternative that was weighed.

## Consequences

Old saves must still replay, so a new event needs a case in `applyTo` and an old event keeps its meaning.

Source: [docs/design.md](../design.md#state), [CHANGELOG.md](../../CHANGELOG.md) (1.0.0-alpha.0), [README.md](../../README.md), the 0.6.2 README (commit `4611679`), [AGENT.md](../../AGENT.md), commit `48f9783`, 2026-12-24.
