# team — the lead's round over the board

`board` owns the cards; `team` is how a lead moves them between sessions: hand one
to a peer that is already running, offer one to whoever is free, or ask a peer a
question. Nothing here starts a process — every action is a message, and a peer
listening with `wake` is woken for it ([`session-bus`](session-bus.md) owns that).
A card's own state — `claim`, `reclaim`, the moves, the contract, the two signs — is
[`board`](board.md)'s. What outlives the round is the project's [`memory`](memory.md) store.

<img src="../../assets/screens/team.png" alt="The Team tab as three columns: AGENTS with the lead pinned first and one card per session carrying a monogram, its state, its mail and its missions; NEEDS YOU as one list of the moves only the seat can finish, each a title line with its pill, kind, reason, owner and age under it, over The board label and the BLOCKED, EXECUTE, PLAN and BACKLOG swimlanes; ACTIVITY with WAITING mail and a RECENT rail" width="1280" height="1220">

The board's Team tab is the same round as a page: three columns that count themselves and scroll as
one. **AGENTS** gives each session a card named by its record's name (`gavin`, `sam`) and titled with the
bus's own word for it, the lead pinned first — a monogram, its state and age, `lead`/`you` chips, its missions.
**NEEDS YOU** is the seat's queue over `blocked`, `execute`, `plan` and `backlog`, counting only what the
seat can finish: `approval`, `untold`, `gone`, `unwritten`; folded at five, with `The board · N open`
counting the lanes and a large pool reduced to one line and a door. **ACTIVITY** draws unread mail as a
block — a fill and an accent edge — above a flat recent history; reading consumes nothing, and
`WAITING` counts sends, one row each however many inboxes it reached, while a card's chip counts its
own inbox's files.

## What you can do

| What you want | What to do |
|---|---|
| Hand a card to a running session | `team assign 4 to billing-core` |
| Offer one to whoever is free | `team offer 5 note "whoever is free"` |
| Take a card back from a quiet owner | `board reclaim 4` |
| Take a card yourself | `board claim 5` |
| Ask a peer a question | `team ask to billing-core question "what is left on #4?"` |
| See the round | `/team` in the terminal, or the board's Team tab |
| See who is here, and what each holds | `/team` — a row per member with its state and holding; `/team billing-core` for one, and `assign`/`ask` resolve a name to the record the bus lists |
| Join the team | `/team join <label>` names yourself, bare `/team join` for a `team.teammates` name, `--take` for a peer's |
| Leave the team | `/team leave` — drops this session's bus record and its claims, refusing while a card or the seat is yours |

## Try it

Two sessions, one repository. In the first:

```text
/lead
```

It joins as the lead and takes the seat; in the second, `board claim` refuses until the session joins, and names the door. From the lead:

```text
team assign 4 to billing-core
```

The peer is told at its next turn; the card's owner is `billing-core`, and the lead's round shows it held.

## Reference

**Actions.** Four. Three reach another session — `assign`, `offer`, `ask` — and `seat` moves the lead's role.
`assign` (card, `to`, `note?`) joins, records
the owner, then sends the handoff — the owner from the one read of the team that also names the peers a message
could not reach, so the peer reads a card that already holds it — and says whether the bus took it: `told` means
written, not read, because mail is pruned after a day. That order is the point rather than a habit: a write no
rule allowed sends nobody a message at all, and a send that fails leaves the card owned with the handoff owed, so
running the same verb again is the retry rather than a second attempt at a first one. A handoff that loses the
race to a reclaim names the one condition that survives — if the board shows another owner, leave it alone and
ask the lead. A completed contract tells the lead, and `approve` tells the holder; `offer` (card, `note?`)
records only the moment it was offered, then broadcasts the card, so the first peer to claim it wins —
the same order `assign` keeps, so the two verbs agree on which half survives a failure; `ask` (`to`,
`question?`) sends one peer a question and writes nothing else: its ask id is the envelope's `key`, and the
answering session is named by id, so a reply sets `replyTo "<id>"` — one that names no ask is refused — and the bus prints it as `re: <id>`. `seat` (`verb`, `to?`, `steal?`) takes,
hands or drops the board's seat — the lead's leased role, which `/lead` holds and the page never touches: `take`
(the default) holds it, `hand` gives it to `to` in one write and stands this session down — the name must reach a
live record, whose id the lease keeps — `drop` leaves it; a live holder is displaced only with `steal`, and is told, as is a peer a seat is handed to. The word is read at print, so a rename moves it and the mode
follows on this session's next turn, because the board's runtime reads the store then.

`/team`'s stalled lines name the door: `board reclaim 1, 2 — api-core stopped`, folded at five like the
page's own queue, with `… N owners more — /board shows them` naming the surface that draws the rest —
so the round is one message whichever way a board grows. A field an action does
not read is refused, naming the verb that takes it — `offer` takes no `to`, and `assign` and `ask` refuse
`*`, which is `offer`'s broadcast.

**Who is who.** `/team` prints the team first: one row per member, carrying its name and what it holds, with the
state on the row — `quiet` once its heartbeat is ten minutes old, `not on the bus` for an owner a card names that no
record answers, `gone` once its process has stopped, and `not listening` for a live peer whose mail waits. A name
nobody answers to cannot be handed a card, and a rename is one row: a card is named by the record its owner's **id**
names, and by the name that record carries — `kate`, or the tail of its id when nobody named it. A quiet owner's card
is reclaimable; one held by a session with no record is not. A message to a quiet or not-listening peer says so:
written is not heard. `/team <label>` answers for one member by name or record label alike, and two records under one
name are refused there, naming both ids. **Joining.** `/lead` puts a session on the
team as the lead (`team.lead`) and takes the seat; `/board` is the page alone and joins nobody — its line names
`/team join`, or this seat, when the session has no record. `/team join <label>` takes a name, a bare join the first
free `team.teammates` one or the name the session already wears, and a session the list cannot name is drawn by the
tail of its id, which addresses nothing: a session with no name is reached by id. A join is one request: the record
it serves, with the name in the record's `details` block, so **no door writes a name anywhere but the session's own
record**, and `/sessions` shows that name as the row's word. A join asks for `wake`, so a handoff, an ask or a sign
starts an idle teammate's turn; `w` on the `/sessions` board stops it listening.

**One name, one owner.** A live record wearing a name is that name's claim, and the older start keeps it; a second
live claim re-takes at its next register, which is what replaced the slot file no session could outlive. A live
peer's name is refused with `--take`, one write that replaces it and tells the peer. `assign` and `ask` resolve a
name by id first, then by the word the record carries; two live records under one are refused, naming both ids.

**A retired label stays retired.** A name barred by an earlier release is still refused: the record it lives in,
`<board>/team.json`, is still read when a join picks one, and no command writes it — retire or free a name by
editing that file. `team.teammates` is the pool a bare join draws from, not who is on the team.

**The tool arrives with the team.** `team` is offered only to a session the bus holds a record of: a turn start
reads the record, adds the tool the turn after a join lands, and takes it away the turn after a leave. A session on
no team is told where the door is instead, in the line the board would have drawn — `/team join <label>`, or
`/lead` for the seat — so a missing tool reads as "not yet" rather than "this Pi has no team". All three verbs ask
the same question before they read a card or send anything; with no bus loaded nothing is offered at all, and
`/team join` names the extension to turn on. Nor is it always a door: a name a live peer wears says whose it is.

**Leaving.** `/team leave` is the inverse: the record goes, and the name with it — it lived on that row — the claims
it holds are released, the watch stops and the bar stops drawing the name. Two facts hold it back, each with the door
that frees it: a card this session holds (`board release 935`), which with no record a peer could never take back,
and the seat (`/lead drop`), which the next sign would put back on the bus. `/lead drop` is also the way out
when the seat is what still holds it: it gives the seat back and puts the roster back as the mode found it, so a
teammate stays one and a session the mode recruited leaves the team. Joining again either way puts the session back under the same
id, with a name it takes afresh; delivered mail stays until the board discards it or the TTL ends it.

**Plan mode.** Neither `team` nor `session` is read-only, so plan mode refuses both by name; `board list` still reads, and assign waits for the approval.

## Limits

- A card somebody already holds is not assignable: `board reclaim` it, then assign.
- An offer is advice: a card can stay offered indefinitely, counted unassigned until its contract is signed, when it becomes `ready`; one set aside first is never offered, so `board unshelve` it, or claim it.
- Ownership does not claim paths: the peer still claims the files it edits through `session`.
- The lead's name is the seat's, not a person's: it reaches whichever session `/lead` puts in the seat.

## Settings

The team is `bytefly.json`'s `team` section — `team.lead`, whose signature the two gates take, and
`team.teammates`, the names a bare join draws from, five by default
([configuration](../configuration-reference.md#team--the-projects-own-team)).
Toggle `team` in `/bytefly` to switch it off; `board` alone still moves cards.

## Learn more

- [Several sessions](../multi-session.md) — the whole round, from the first claim to the second signature.
- [`board`](../extensions/board.md) — the cards this round moves.
- [`session-bus`](../extensions/session-bus.md) — the bus every message travels on.
- [Work a board](../tutorials/first-board.md) — one card through both signs.
