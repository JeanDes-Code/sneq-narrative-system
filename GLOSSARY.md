# SNEQ

A harness that runs a role-playing turn and seats an agent in every chair. [docs/design.md](docs/design.md) says how a turn runs.

## Language

### The table

**Table**:
One campaign being played.

**Seat**:
One job at the **Table**, filled by one agent. A **Provider** fills it.

**Provider**:
What answers a **Seat**'s call: a Claude model, a script, another agent or a person.

**Host**:
The game that embeds the library. It gives its own **Rules** and may keep the **World** in its own save.

**Rules**:
What the **Host** decides about play: difficulties, traits, dice, its own screens and the extra fields of a **Plan**.

### A turn

**Turn**:
One move at the **Table**: opening the story, the player's words, a roll, or what a screen brought back. It is saved whole or not at all.

**Beat**:
What the player is shown for one **Turn**.

**Plan**:
What the **Director** decides for the player's words: ids and a few free lines. Code checks it before anyone acts on it.

**Check**:
A try whose result is uncertain, waiting for the player's roll. Its stakes are written before the dice are thrown.

**Handoff**:
A moment the **Host** plays on a screen of its own, such as a fight. The **Plan** stops there.
_Avoid_: Screen (for the moment itself)

### The seats

**Director**:
The **Seat** that sees everything and returns the **Plan**.

**Actor**:
The **Seat** that speaks for one character, with what that character has and nothing else.

**Cast**:
The **Seat**, taken only when named, that writes the whole scene, prose and the lines of all who speak and hear the same.

**Solo**:
The **Seat**, taken only when named, that returns the **Plan** and writes its scene in one call. It sees everything, and its scene is checked before it is shown.

**Shelf**:
The facts and memories that stay in the prompt of the **Solo** from turn to turn, each where it was first put, so that a provider can read them from its cache.

**Warden**:
The **Seat** that reads the free lines on their way to the player and names each **Leak**.

**Narrator**:
The **Seat** that writes what the player reads, around the spoken lines. With a **Cast**, only when nobody speaks. With a **Solo**, also one sentence that the scene lost and can not do without.

**Chronicler**:
The **Seat** that reads a **Beat** and keeps what must stay true, and what people claimed.

**Architect**:
The **Seat** that writes a place the hero goes to and nobody wrote.

**Faction**:
A power with members, wants and a **Scheme**. Its **Seat** picks one move when the next step is due.

### Truth and knowledge

**World**:
What is true, who knows it and what happened. It comes from a **Seed** and the **Events** since.

**Seed**:
A whole campaign before the first word.

**Event**:
One recorded change to the **World**.

**Fact**:
A thing that is true, or that may turn out to be.

**Question**:
Something nobody has decided yet, with two or more **Facts** as options. It settles the first time the hero learns one of them.

**Insider**:
Somebody who will turn out to have known all along, if a given option of a **Question** becomes true.

**Clue**:
Something to find, which agrees with some **Facts**. Finding it rules out the other options of their **Question**.

**Mind**:
Whoever can know things: the hero, a person or a **Faction**.

**Entry**:
Something said, done or seen in front of people. Its "heard" list is everyone who could see or hear it.
_Avoid_: Memory (for the stored thing: a memory is an **Entry** as one **Mind** recalls it)

**Aside**:
The **Entry** that those out of earshot get of a private act: who and where, never what was said.

**Confidence**:
What was said out of the hearing of somebody who was there, as those who heard it keep it. An **Aside** of the same turn tells which entries these are. The words of a note that all saw go by are one too.

**Keeper**:
The reader, on the **Warden**'s **Seat**, of one line of a **Solo** scene. It says which **Confidence** the line lets out.

**Claim**:
What a character told the hero, kept apart from the **Facts** because it may be a lie.

**Cover**:
What others see a person do about a **Fact** they keep back. It is all their **Actor** is told of it.

**Tell**:
A short phrase that would give a **Fact** away. In an **Actor**'s answer, `tells` holds the ids of the **Facts** its words give away.

**Leak**:
A line that would let the player learn a **Fact** the hero has not.

**Seal**:
The guard that stops a prompt which holds the text of a **Fact** its reader does not have.

### Factions at work

**Scheme**:
A **Faction**'s goal and its steps, one due every set number of hours. A step taken becomes a **Fact**.

**Sign**:
What anyone at a place can notice of a **Scheme** step taken there.

**Rumour**:
Talk that a **Faction** puts about at a place. It may be false.

**Report**:
The hours that pass before a **Faction** learns what a member saw or heard.
