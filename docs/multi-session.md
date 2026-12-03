# Several sessions, one repository

`session-bus` carries the messages, `board` holds the cards, `card` opens one, and
`/team` is the round a lead reads. This page is the shape they make together — who
holds what, in what order, and what none of them promises. Each surface's own
page has its commands in full.

## The surfaces

| Surface | What it is for |
|---|---|
| [`session-bus`](./extensions/session-bus.md) | discovery, mail, and path claims between sessions on one machine |
| [`board`](./extensions/board.md) | the collection: one card per feature, and the round's rollup |
| [`card`](./extensions/card.md) | one card by id: take it, contract it, present it, hand it on, close it |
| [`board`](./extensions/board.md) | the `/team` round over the cards — who is live, and what waits on a decision |

Nothing in them starts a process. A message lands in an inbox, so a session
that is not running stays not running — and one listening with `wake` is woken for
it, a handoff and an ask included.

## How they are wired

No extension imports another's modules; what two of them need lives in `lib/`, and a
test fails a direct import. What is left crosses on one of three channels, each with
one owner:

```text
imports    board, team ───► lib/board/* · lib/workflow/*
           board, team ───► lib/session/client.ts   ◄─── session-bus
           session-bus ───► lib/session/mail.ts · session/roster.ts · session/who.ts
           session-bus ──╳► lib/workflow/*           the bus knows nothing of cards

files      board's Team tab ───► ~/.pi/agent/repos/<repo-id>/session-bus/   ◄── session-bus
           read through lib/session/roster.ts and mail.ts, so the page draws
           the queue with the bus extension switched off

requests   board, team ───► lib/session/client.ts
                              └─ every verb is `pi.events`, bounded by lib/bus-request.ts
           ───► requests.ts ───► runtime
```

- **Only the bus writes the bus.** A card's paths, a join, and a handoff all reach
  `session-bus`'s own operations; the board and the lead never touch a record file.
- **Reading is not asking.** The Team tab opens the same files the bus writes, which is
  why `/board` still shows the queue when `session-bus` is off — it loses the sending
  and the waking, not the view.
- **A request always settles.** It is claimed once, a caller with no listener is told the
  bus is not loaded, and a claim that never answers is bounded rather than left waiting.

## A round, in order

1. **Join.** `/team join <label>` puts a session on the team, and `/lead take` then seats it — the
   membership is its own door, and a session the bus does not hold is refused the seat; its
   `board` and `card` tools
   arrive at the next turn — a session on no team is offered neither, and its turn names
   the door. `/team` itself is a command, so it is always there to type. `/team join` takes
   the first name `team.teammates` lists that nobody holds — the default five unless the
   project states its own — and `/team join <label>` is the one door that renames a session.
2. **Put the work on the board.** `board add` lands a card in `backlog`, where
   nobody holds it.
3. **Take one card.** `card take 4` moves it to `plan` for this session, or the
   lead hands it over with `card hand 4 to billing-core`. A card designed, signed and
   then released back to the pool is `ready`: `board read round: true` names those ids, so
   a session taking the board over picks up tonight's work without the day's conversation.
4. **Design, present, then sign.** The owner records the plan and its contract, then
   presents them with `card present 4`; a card reaches `execute` only when a
   person signs that ask with `/board sign 4`, and `/board lend 4 15m` can lend
   the presenter the pen for one signature. The write that makes the contract whole
   tells the seat in its inbox, and the presentation is what the person signs, so the
   queue is a wake-up rather than a poll — a board join asks for `wake`.
5. **Claim the files before editing.** A claim is the card's: `card move <id> lane: "execute"`
   claims the `paths` it names. The bus takes a batch all or nothing, and the board asks again
   with what was free — so a card whose `paths` a peer holds enters `execute` holding the rest,
   and the move's own line says how many it took and who holds the others. It is visibility,
   not a lock: nothing refuses the write it warns about, and the three gates below say which one
   does.
6. **Work, and read the mail.** `session read` at coordination points — a
   handoff, a question, an event from a peer. To wait on one, arm `join` with
   `wake` and end the turn: a message waits in an inbox until its session runs, so
   an armed watch costs nothing once the turn is over, where a `sleep` sits inside
   a turn that mail cannot reach. While the inbox holds files, every turn starts with
   a one-line `[SESSION BUS]` waiting notice, so the read is prompted by the transcript
   rather than by the person; a board join asks for `wake`, so the turn starts on
   its own.
7. **Land, then close.** The person's `/board sign 4` is the second signature,
   taken in the card's tree; the seat lands it with `card land 4` — or merges `--no-ff` by
   hand and pushes — then the holder moves the card to `done` with `card move 4 lane: "done"`,
   which records the merge.

**Three gates, three jobs.** A bus claim is *visibility*: it puts a collision in front of a
peer before the edit, and nothing refuses the write it warns about. A card's `paths` is
*scope*: it bounds this card's file tools and shell by the lane, so the session stops its
own work at the edge it named — not a peer's. The merge is *enforcement*, and the only
one: it cannot prevent an edit, and proves the overlap afterwards, which is why the
landing's proof is the first place a collision is refused. The board's
[limits](extensions/board.md#limits) own the rule.

## Who holds what, and for how long

A card boundary is a context boundary: a session clears its transcript with `/new` once its card is
closed — never mid-card, where the plan and the diagnosis live only in the transcript — and the
record carries the name, the mail, the watch, the claims and the card across the reset.

| Thing | Held by | Ends when |
|---|---|---|
| a card | one session, by its id | released, reclaimed, or closed |
| the two signatures | the person at the keyboard, never a session holding the card | written on the card |
| a path claim | one session | released, or that session ends — and, for a claim from another machine, when that machine's heartbeat stops |
| a label | one session — the standing it joined | its heartbeat stops and ten minutes pass, or the next join takes it with `--take` |
| a retired label | a person, editing `<board>/team.json` | the same person, editing the same file |
| an inbox message | one recipient | read, or after 24 hours |

## A stopped owner

A session that stops leaves its path claims behind, and the board says so rather than implying a free
slot: over a card whose owner stopped, it prints `9 paths stay held by jack` and names the doors that
free them. **A card whose owner has stopped is not a card whose paths are free** — a peer reaching for
one is refused by a conflict naming that owner, and before this door the seat could only describe the
state.

A claim ends on its owner's heartbeat, too: ten minutes past it the prune takes the paths, and the
session that ran the prune leaves the owner one notice in its inbox naming them. So a session that
slept through the window reads what it lost instead of editing a path a peer may now hold — the row
and the mail it also lost come back on their own, and the claim is the one that does not.

A claim can change hands in one store call — `extensions/session-bus/store.ts`'s `transfer` moves it
from one owner to another, so nothing is free in between for a third session to take — but no door
runs it since the bus's `claim` and `release` left the surface (#1055). So a path a stopped owner still
holds is freed by the doors above and by nothing else: no `session` action takes a claim, and
`card release … from` frees a card rather than the paths it left.

## What none of them promise

- **No authentication.** The bus is files under
  `~/.pi/agent/repos/<repo-id>/session-bus/`, on this machine, under your OS user: any
  process with your file access can read and write it.
- **No lock.** Ownership is a session id, so two sessions can still open one file; a
  path claim is what makes the collision visible before the edit.
- **One user, and one machine per session.** A session's process is on the machine
  that wrote its record, so another machine's session is read by its heartbeat and
  never by its pid — and mailed from here it will not read it. A `/new` keeps the
  record, so a reset costs the transcript and nothing else; a quit ends the
  membership, and the label and the inbox with it.
- **No forced takeover.** Reclaiming a card takes it back to `backlog`; nobody
  takes a path claim from a session that is still running.

## Two machines, one store

A board directory can live in a folder a sync client replicates, and then two sessions are not
the only writers: the other machine's copy can land at any moment. The store is built for that
rather than around it.

**A write is verified, not assumed.** After writing a card the store reads it back and compares
the bytes, because the file can be replaced in that window; a file that is not the one this pass
wrote is a rival revision, so the operation is replayed onto what is there. A card that keeps
being replaced is refused by number with both revisions named, never forced over. That is what
makes the board **converge** — no operation is lost silently — and it is not linearizability: a
copy the client delivers after the read-back is caught by the next write on either machine.

**The bus joins the same directory.** A replicated store means `session-bus/` is shared too, so a
record names the machine that wrote it and a claim names the machine that made it. Two rules follow
from what a peer can actually see: a record from another machine is judged by its heartbeat alone
(its pid here is a local process by coincidence), and its claim lapses on *that machine's*
heartbeat, read from `session-bus/hosts/<host>.json`. Each machine's identity lives in
`~/.pi/agent/presence/host.json` — outside the store, because a client would replicate it and the
other machine would then claim this one's name. The Team tab draws those machines: a row per
machine saying when it was last seen, and the machine's name on a session that is not here.

**Ids** come from `next-id.json` beside the cards, read as the maximum of the counter and the
piles, so a stale copy cannot unspend one; the exclusive create still decides when two machines
pick the same number. **The write lock** lives in `~/.pi/agent/presence/<repo-key>/`, outside the
store, because a lock a client replicated would name a process that is not on this machine — a
`.lock-board` inside the board directory is ignored. And a name that is not a card id, such as a
client's `0042 (conflicted copy).json`, is reported as a file this build cannot read, with the
reason, rather than parsed.

## Turning it on, and off

`/lead take` puts the leading session in the seat, and `session status` reads the bus without
joining it. To stop coordinating, toggle `session-bus` in `/bytefly`: the team goes,
and the cards stay workable without it. What that costs, and what the other
extensions cost while they run, is [A minimal install](./minimal-install.md).

## Learn more

- [Work a board](./tutorials/first-board.md) — one card through both signs.
- [`board`](./extensions/board.md) — the collection, the lanes, and the store.
- [`card`](./extensions/card.md) — one card's verbs, and the write boundary.
- [`board`](./extensions/board.md) — the `/team` round, and who answers a label.
- [`session-bus`](./extensions/session-bus.md) — labels, mail, claims, and TTLs.
- [Security](./security.md) — the trust boundary the bus sits behind.
