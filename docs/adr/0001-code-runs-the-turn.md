# Code runs the turn, and the engine is rewritten around that

SNEQ 0.6 was a library of tools that one narrator model was expected to call, in the right order, around its own writing. 1.0 throws it away: code decides which agent is asked and in what order, no agent has a tool, and no code, API or save format of 0.6.x is kept. The reasons are in [what went wrong before](../design.md#what-went-wrong-before): a skipped tool call recorded nothing, one prompt held every secret, the model filled in the bookkeeping badly, and characters were records that wanted nothing.

Source: [docs/design.md](../design.md#the-turn), [CHANGELOG.md](../../CHANGELOG.md) (1.0.0-alpha.0), commit `48f9783`, 2026-12-24.
