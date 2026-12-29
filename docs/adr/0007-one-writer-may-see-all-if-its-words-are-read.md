# One writer may see all, if its words are read first

With the optional `solo` seat, one call gets every secret, decides the turn and writes the scene that the player reads. This goes against [ADR 2](0002-a-mind-is-prompted-only-with-what-it-has.md) for that seat. We took it because a writer who does not know what is going on writes gestures that mean nothing, and because two long calls in a row are most of the wait.

What keeps a secret is then only the check of what was written. Code looks for the words of a fact and of a memory, the warden reads the whole scene, and a scene that either stops is written again by those who do not have the secret.

## Consequences

A paraphrase that the warden misses is shown. A host that can not accept this leaves the seat out, and then nothing of the turn changes. Every scene waits for the warden.

Source: [docs/design.md](../design.md#the-turn), 2026-12-29.
