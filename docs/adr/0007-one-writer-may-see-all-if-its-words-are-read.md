# One writer may see all, if its words are read first

With the optional `solo` seat, one call gets every secret, decides the turn and writes the scene that the player reads. This goes against [ADR 2](0002-a-mind-is-prompted-only-with-what-it-has.md) for that seat. We took it because a writer who does not know what is going on writes gestures that mean nothing, and because two long calls in a row are most of the wait.

What keeps a secret is then only the check of what was written. Code looks for the words of a fact and of a memory, the warden reads the whole scene, and a second reader checks each line against what the hero gave to only some of those here. A stopped line, or a stopped sentence of the prose, is left out or written again alone. A scene that can not stand without it is written again by those who do not have the secret.

## Consequences

A paraphrase or a faint hint that the readers miss is shown. So is a guess that happens to be right, since a line is compared only with what its writer was given. A host that can not accept this leaves the seat out, and then nothing of the turn changes. Every scene waits for the warden.

Source: [docs/design.md](../design.md#the-turn), 2026-12-29.
