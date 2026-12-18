# Several sessions, one repository

`team` carries the messages, holds the cards, and is the round a lead reads; `card` opens one.
This page is the shape they make together — who holds what, in what order, and what neither
promises. Each surface's own page has its commands in full.

## The surfaces

| Surface | What it is for |
|---|---|
| [`team`](./extensions/team.md) | the round: membership, mail, and path claims between sessions on one machine |
| [`card`](./extensions/card.md) | one card by id: take it, contract it, present it, hand it on, close it |

Nothing in them starts a process. A message lands in an inbox, so a session that is not
running stays not running — and one listening with `wake` is woken for it.

Three rules hold them together: **only the round writes the round**, so a card's paths, a join,
and a handoff all reach `team`'s own operations; **reading is not asking**, so the round's Team
tab still draws the queue when the older `session-bus` switch takes the mail, and loses only the
sending; and **a request always settles**, so a caller with no listener is told the round is not
loaded rather than waiting.

## A round, in order

1. **Join.** `/team join <label>` puts a session on the team, and `/lead take` then seats it.
   On a loaded bus the `card` and `team` tools stay hidden until the join lands: no `[BOARD]` line
   and no turn-start board side effect runs before it, a stale call answers the door —
   `/team join <label>` — and a leave or lapse withdraws the tools at the next run boundary. With no
   bus loaded the board is solo and keeps `card`. A join asks for `wake`, so a handoff or a sign
   starts an idle teammate's turn.
2. **Put the work on the board.** `card add` lands a card in `backlog`, where nobody holds it.
3. **Take one card.** `card take 4` moves it to `plan` for this session, or the lead hands it
   over with `card hand 4 to billing-core`.
4. **Design, present, then sign.** The owner writes the plan (`plan` action `write`), has it
   approved with `plan` action `present` (the plan's review, not `card present`), records the
   contract that points at the approved plan, then presents the contract with `card present 4`;
   a card reaches `execute` only when a person signs that ask with `/board sign 4`, typed at the
   keyboard.
5. **Claim the files before editing.** The approval that opens `execute` claims the `paths` the
   card names. A claim batch is taken whole or not at all, and the board asks again with what was
   free, so the move's own line says what it took and who holds the rest.
6. **Work, and read the mail.** `team read` at a handoff, a question, an event. To wait on one,
   arm `join` with `wake` and end the turn: mail waits in an inbox, where a `sleep` sits inside a
   turn that mail cannot reach. `team send` can also address a role: `lead` reaches the live seat
   holder, `reviewer` one eligible session, and `person` the shared human queue — a role word wins
   over a session label, which is still reachable by its id. A vacant `lead` or `reviewer` parks in
   Unheld/Unaccounted; `person` mail shows in the Works band's **NEEDS YOU** from any pane and in
   `team status`. A send to `person` needs a reason code (`authority`, `judgment`, `context` or `risk`);
   it is recorded in the round's `escalations/` ledger and `team state` reports those agent escalations
   separately from the structural pen gates.
7. **Land, then close.** The person's `/board sign 4` is the second signature, taken in the
   card's tree; the keyboard publishes it with `/board land 4` — the seat lands it too, `card land 4`,
   and a hand merge `--no-ff` is the same act — and the holder closes it with `card close 4`, which
   records the merge.

**Debt dispatch.** Three debts — an unowned ready card, an unanswered ask and an owed review — find
one deterministic idle `wake`-armed session when they arise, or go to the person's **NEEDS YOU**
human queue when no qualified session is idle. Dispatch is event-driven (a card write, a send, a
session start or settle), never a broadcast to `*`, and keeps one wake per debt in
`<team>/dispatch.json`; it adds no daemon, spawned process or timer polling. A ready card never wakes
the live seat holder or a session holding an open card, a review never wakes the card's holder, a
direct ask records its recipient's inbox path, and a parked role ask is re-filed to a chosen reviewer
(or the live seat for `lead`). `team state` prints the active `DISPATCH:` entries the board view
carries, and resolving a debt discards the person message dispatch wrote for it.

**Three gates, three jobs.** A claim is *visibility*: it puts a collision in front of a peer and
refuses nothing. A card's `paths` is *scope*: it bounds this card's own file tools and shell by
the lane, so a session stops at the edge it named — not a peer's. The merge is *enforcement*, and
the only one: it cannot prevent an edit, and proves the overlap afterwards, which is why the
landing's proof is the first place a collision is refused.

## Who holds what, and for how long

A card boundary is a context boundary: a session clears its transcript with `/new` once its
card is closed — never mid-card, where the plan and the diagnosis live only in the transcript
— and the record carries the name, the mail, the watch, the claims and the card across it.

| Thing | Held by | Ends when |
|---|---|---|
| a card | one session, by its id | released, reclaimed, or closed |
| the two signatures | the person at the keyboard, never a session holding the card | written on the card |
| a path claim | one session | released, or that session ends — and, for a claim from another machine, when that machine's heartbeat stops |
| a label | one session — the standing it joined | its heartbeat stops and ten minutes pass, or the next join takes it with `--take` |
| the seat | one session, as `<board>/seat.json`; `/new` keeps it through the pane row id | dropped, stolen, or lapsed after ten minutes — taken only by hand (`/lead take`, `/lead hand`, `/lead steal`), never elected automatically |
| an inbox message | one recipient | read, or after 24 hours |
| a human-queue message | the shared `human/` queue, visible to every pane | discarded, or after 24 hours |
| an escalation | the round's `escalations/` ledger, one file per ask/park/decision | nothing prunes it |
| a dispatch debt | one deterministically chosen idle session, or the human queue, recorded in `<team>/dispatch.json` | the card is taken/signed or the ask answered; the entry is pruned and its own human message discarded |

## A stopped owner

A session that stops leaves its path claims behind, and the board says so rather than implying
a free slot: over a card whose owner stopped it prints `9 paths stay held by jack` and names
the doors that free them. **A card whose owner has stopped is not a card whose paths are
free.** A claim also ends ten minutes past its owner's heartbeat, and the session that ran the
prune leaves the owner one notice naming what it lost.

## What none of them promise

- **No authentication.** The round is files under `~/.pi/agent/repos/<repo-id>/team/`, on this
  machine, under your OS user: any process with your file access can read and write it.
- **No lock.** Ownership is a session id, so two sessions can still open one file; a path
  claim is what makes the collision visible before the edit.
- **One user, and one machine per session.** A session's process is on the machine that wrote
  its record, so another machine's session is read by its heartbeat and never by its pid — and
  mailed from here it will not read it. A `/new` keeps the record, so a reset costs the
  transcript and nothing else; a quit ends the membership, and the label and the inbox with it.
- **No forced takeover.** Reclaiming a card takes it back to `backlog`; nobody takes a path
  claim from a session that is still running.

## Two machines, one store

A board directory can live in a folder a sync client replicates, and then the other machine's
copy can land at any moment. The store is built for that: after writing a card it reads it
back, so a file replaced in that window is replayed onto rather than overwritten, and a card
that keeps being replaced is refused by number with both revisions named, never forced over.
Each record names the machine that wrote it and is judged by that machine's heartbeat, and the
round's write lock lives outside the replicated directory, in `~/.pi/agent/presence/`, because a
lock a client copied would name a process that is not on this machine. A filename that is not a
card id — `0042 (conflicted copy).json` — is reported as a file this build cannot read, with the
reason, rather than parsed.

## Turning it on, and off

`/lead take` puts the leading session in the seat, and `team status` reads the round without
joining it. To stop coordinating, toggle `team` in `/bytefly`: the cards, the mail and the seat
go with it, and a `/team leave` you typed is refused while either is yours. A build that names
the older `board` or `session-bus` switch still closes the half each one owned — the cards, or
the mail — and leaves the rest of the round working. What that costs, and what the other
extensions cost while they run, is [Install](./install.md#what-a-part-costs).

## Learn more

- [Work a board](./tutorials/first-board.md) — one card through both signs.
- [`team`](./extensions/team.md) — the round, the lanes, the mail, and the store.
- [`card`](./extensions/card.md) — one card's verbs, and the write boundary.
- [Security](./security.md) — the trust boundary the round sits behind.
