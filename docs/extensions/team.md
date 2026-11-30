# team — the lead's round over the board

`board` owns the cards; `team` is how a lead moves them between sessions: hand one
to a peer that is already running, offer one to whoever is free, or ask a peer a
question. Nothing here starts a process — every action is a message, and a peer
listening with `wake` is woken for it ([`session-bus`](session-bus.md) owns that).
A card's own state — `claim`, `reclaim`, the moves, the contract, the two signs — is
[`board`](board.md)'s. What outlives the round is the project's [`memory`](memory.md) store.

<img src="../../assets/screens/team.png" alt="The Team tab as three columns: AGENTS with the lead pinned first and one card per session carrying a monogram, its state, its mail and its missions; NEEDS YOU as one list of the moves only the seat can finish, each a title line with its pill, kind, reason, owner and age under it, over The board label and the BLOCKED, EXECUTE, PLAN and BACKLOG swimlanes; ACTIVITY with WAITING mail and a RECENT rail" width="1280" height="1220">

The board's Team tab is the same round as a page: three columns that count themselves and scroll as
one. **AGENTS** gives each session a card named by its slot (`gavin`, `sam`) and titled with its bus
address, the lead pinned first — a monogram, its state and age, `lead`/`you` chips, its missions.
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
| See who is here, and what each holds | `/team who` — one row per session, `- none` for an empty group; `/team who billing-core` for one, and `assign`/`ask` resolve a name to the record the bus lists |
| Join the team | `/team join billing-core` names yourself, `/team join` for a `team.teammates` name, `/team help` for the words |
| Leave the team | `/team exit` — drops this session's bus record and its claims, refusing while a card or the seat is yours |

## Try it

Two sessions, one repository. In the first:

```text
/lead
```

It joins as the lead and takes the seat; in the second, `board claim` joins it under its own name. From the lead:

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
`question?`) sends one peer a question and writes nothing else: its own ask id, and the answering session by id,
so a reply sets `replyTo "<id>"` and the bus prints it as `re: <id>`. `seat` (`verb`, `to?`, `steal?`) takes,
hands or drops the board's seat — the lead's leased role, which `/lead` holds and the page never touches: `take`
(the default) holds it, `hand` gives it to `to` in one write and stands this session down, `drop` leaves the
seat; a live holder is displaced only with `steal`, and is told, as is a peer a seat is handed to. The mode
follows on this session's next turn, because the board's runtime reads the store then.

`/team`'s stalled lines name the door: `board reclaim 1, 2 — api-core stopped`, folded at five like the
page's own queue, with `… N owners more — /board shows them` naming the surface that draws the rest —
so the round is one message whichever way a board grows. A field an action does
not read is refused, naming the verb that takes it — `offer` takes no `to`, and `assign` and `ask` refuse
`*`, which is `offer`'s broadcast.

**Who is who.** `/team` lists who is live, who is live but not listening, who is quiet (a heartbeat past ten
minutes), and who is absent from the bus — an owner a card names that no record answers. A label nobody answers to
cannot be handed a card, and a rename is one row: a card is named by the record its owner's **id** names. A quiet
owner's card is reclaimable; one held by a session with no record is not — a live session that never joined looks
the same. A message to a quiet or not-listening peer says so: written is not heard. `/team who` prints that answer
as rows — `live (n)`, `quiet (n)`, `not on the bus (n)`, `gone (n)`, nothing elided — and `/team who <label>`
answers for one by address or slot name alike; two records under one name are refused there, naming both ids.
The round closes with `2 of 4 sessions live — /team who lists them`. **Joining.** `/lead` puts a session on the team as the lead (`team.lead`) and takes the seat; `/board` is the page alone. Another session takes a name with `/team join <label>`, or a bare one for the first free `team.teammates` name, the id-derived `team-agent-` name when none is free. That name is the slot the join writes; the bus's address is derived from Pi's title, the repository and
the id, and **no door sets one** — a join never renames a session, and `/sessions` shows the address beside the name.
A recordless board session is named the same way, so card and join agree; a join writes the record and the slot, never
the transcript title. A team join asks for `wake`, so a handoff, an ask, or a sign starts an idle teammate's turn; `w`
on the `/sessions` board stops it listening.

**A standing.** The join writes the label down: one file per name under the board's `standings/`, with the holder,
the grants it joined with and when it took them — and that file is the teammate the bar and `/team who` name.
Liveness is the bus's rule, so a `gone` holder's slot is released by the next join that takes it; a live or quiet
one is refused by name, with `--take` as the door that replaces it in one write.

**A name resolves to the record the bus lists.** `assign` and `ask` take a teammate's name and answer with the
session the roster says is running under it: the slot's holder while the bus still carries it, the live record that
answers to the name when the bus no longer carries the slot's holder, and nobody when two live records share it —
that refusal names both ids rather than picking one. A name is derived at every start, so a session that renames
leaves its slot behind: the slot is a claim on the name, never evidence that the session it names is still there.
Retirement is a write, not a read — the next join that takes the name frees a gone holder, and a person retires
the label otherwise.

**Retiring a label.** `/team retire <label> --because <why> --ask <who>` bars a name for good: the refusal
names the reason and the person, and only `/team lift <label>` frees it. Both are the seat's verbs; a session
without the seat is refused and told the door. `team.teammates` is the pool a bare join draws from — not who
is on the team, which is the standing.

**The tool arrives with the team.** `team` is offered only to a session the bus holds a record of: a turn start
reads the record, adds the tool the turn after a join lands, and takes it away the turn after a leave. A session on
no team is told where the door is instead, in the line the board would have drawn — `/team join <label>`, or
`/lead` for the seat — so a missing tool reads as "not yet" rather than "this Pi has no team". All three verbs ask
the same question before they read a card or send anything, and with no bus loaded nothing is offered at all: there
is no team to be on. Nor is `/team join` always a door — with no bus it names the extension to turn on, and a held
label says whose it is.

**Leaving.** `/team exit` is the inverse: the record goes, the standing it held goes with it, the claims it holds
are released, the watch stops and the bar stops drawing the name. Two facts hold it back, each on its own line with
the door that frees it: a card this session holds (`board release 935`), which with no record a peer could never
take back, and the seat (`/lead`), which the next sign would put back on the bus. `/lead` is also the way out of
the team when the seat is the thing still holding it: the toggle gives the seat back and leaves in one word, and
`team seat drop` is the narrower door for a lead who stays a teammate. Joining again — `/team join` or `/lead` —
puts the session back under the same id, and the tool returns with it at the next turn; delivered mail stays until
`/sessions drop` clears it.

**Plan mode.** Neither `team` nor `session` is read-only, so plan mode refuses both by name; `board list` still reads, and assign waits for the approval.

## Limits

- A card somebody already holds is not assignable: `board reclaim` it, then assign.
- An offer is advice — a card can stay offered indefinitely, counted as unassigned until its contract is signed, when it becomes `ready`; one set aside first is never offered, so `board unshelve` it, or claim it.
- Ownership does not claim paths: the peer still claims the files it edits through `session`.
- The lead's name is a slot, not a person: it reaches whichever session `/lead` puts in the seat.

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
