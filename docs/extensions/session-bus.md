# session-bus — coordinate sessions on one repository

Two sessions on one repository can block each other. The bus is the local channel
that prevents it: each discovers the other, exchanges messages, claims paths before
editing — and the board refuses a write outside the card's `paths` in `execute`.

<img src="../../assets/screens/session.png" alt="The /sessions board on its Mail tab: the title rule reads Sessions · Mail, a strip beneath counts Mail 4, Here 3 and Unheld 1 with Mail accented, a waiting ask from integrator under the cursor with three notices beneath it, and the footer's keys: x discard, Enter reply, w watch off, Tab section" width="1840" height="476">

- **Local and pull-based.** Files under the agent directory — no service, no network.
- **The tool is not a member.** The bus is the transport under `/team` and the board: the `session` tool reads, sends, and reports, and it is never handed the bus's `register` or `unregister`, so no tool call joins a session. Joining is explicit — the board opens empty, and only `/team join` puts a session on it: `send` and the rest refuse a session that has not been through it.
- **Listening is a mode**: mail reported at the next turn, or — with `wake` — one raised turn when
  idle. `w` on the board switches listening off and on; `wake` is what a `/team join` asks for, and
  the chip reads `you: watch wake` for a session that has it.
- **Waiting mail**: a listening session's turn starts with the count until a `read` marks it told.
- **Claims are all-or-nothing per batch**, on a file or a directory prefix, and they expire with the session (`card advance <id>` asks again with what was free, so a card can enter `execute` holding some of its paths).

## What you can do

| What you want | What to do |
|---|---|
| See who is working here | `/sessions` — the board, or the listing outside the TUI |
| Join under a name | `/team join billing-core` |
| Message one session | `session send to billing-web text "the API route is free"` |
| Broadcast an event | `session send to "*" kind "event" text "…"` |
| End an ask nobody can answer | `session withdraw <id>` |
| Read your mail | `session read` — the newest page, marked told; every file stays, and the tail names the `before` that walks back from it; a cursor the inbox cannot use continues your own last page and says so |
| Clear one message | `x` on its row, after a y/N — in your mail, or in `Unheld` where no record can read it again; `session discard ids: ["…"]` ends the ones a model was shown, naming the holder of any copy a live record still has |
| Answer an ask | `Enter` on the ask's row — one line, sent back as a reply the asker reads at its next turn |
| Lock the files a card names | `card advance <id>` — the card's `paths` are claimed as it enters, and released as it leaves: by the move, by the landing that closes it, and at the holder's next turn when a peer landed it |
| Release a claim | `x` on the claim's row, under your own session |
| Be woken by mail | `/team join` asks for it; `w` on the board switches listening off and on |
| Choose the listen mode | `w`, on the board — off and on; `wake` is `/team join`'s question, and it never joins you |

## Try it

```text
/sessions
```

The board shows one of three scopes at a time, and the strip under the title says which — `Mail` is what is waiting on you, `Here` is every session with its word — `working` inside a turn, `gone`, `not listening` — and its own claims under it, and `Unheld` is mail whose recipient's record is gone, so nothing can read it again. Each tab carries its count, so the two scopes you are not reading still say how much they hold, and the title rule names the one you are (`Sessions · Mail`). `Tab` and `Shift+Tab` walk them in that order, each scope comes back to the row you left it on, and the board opens on the first one with a row — your mail if there is any, else who is here. Opening a row prints the record's facts, and opening an ask is how you answer it.

`Enter` is the row's own door — a pane for a session or a message, one line for an ask — `x` ends the row under the cursor (your claim, a message, a gone record) after a y/N, `w` switches listening, `Tab` changes scope, and `Esc` closes. It joins nothing by itself.

The board is the bus's whole door, and `/sessions` takes no argument. `x` releases a claim you hold, discards a message from this inbox, or clears one no record holds — the copy another session still has is refused, with its holder named. Neither key touches a live session's row, and the board opens even when a step was skipped, saying which: `no host identity`, or `no start token` when the host refused to date the process — a platform with no `ps` at all answers nothing, and that absence is not a skipped step.

## Reference

**Actions.** `session status` reads without joining; `session send` writes one message per
recipient — `key` folds a resend into the waiting copy, `replyTo` names the message it answers,
`about` is what it concerns (a card's `#673`), and `paths` names the files it is about; the id a send answers with is the message's, which its recipient holds, and not a cursor to read after;
`session read` shows a bounded page of the inbox — `limit` is 1–50, twenty by default — and **marks it told without consuming it**: the files stay, so the count falls and a second read shows that page again. With no cursor it is the newest page, which is what a waiting notice is asking about; `after: "<id>"` walks newer from an id and `before: "<id>"` walks older, so an inbox is readable from the end a session is standing at, and a page names the cursor that continues it — the last row it printed — in the tail and in `details.after` or `details.before`. A call naming both is refused, because a page walks one way. A cursor this inbox cannot use — the id of a message it sent, which names the copy its recipient holds; an id a person's `x` or the TTL took away; a value that is not an id at all — does not refuse the read: the page continues from the position this session showed last, else from the newest page, and one line above the rows names the value it could not use and where the page started instead, so a cursor a model misremembers costs it a sentence rather than a turn. Mail is one direction per message and two-way across a pair: a reply is a `send` with `replyTo`, never a mutation of what arrived. `session withdraw <id>` ends an ask this session sent: it removes only the copies no live record can read, leaves a copy a live peer holds and names that peer, and refuses an ask this session did not send. Neither membership nor a claim is an action: `/team join` puts this session on the bus, and a path is claimed by the card that names it — `card advance <id>` takes its `paths`, `card release <id> from <owner>` takes them back from a stopped owner.

**Message kinds.** `message`, `event`, `ask`, and `handoff`. An `ask` does not
block the sender, and its own id rides the envelope as the ask's `key`; a `handoff` owes the card it
assigns as `about`, and a `replyTo` belongs only to a `message` and must name an ask this inbox holds or one a `read` showed it.
A broadcast is one file per recipient sharing one message id: `to "*"`, which is refused unless `kind` is `event`.

**Mail is told, not taken.** The Team tab removes nothing and marks nothing told — only `session read` advances the count — and a row's state comes from its recipient's id, not its label.

**Records.** `session status` lists each session with its state — `live` while its heartbeat
holds, `quiet` once it has aged, `gone` once its process is not running — and whether its watch
is armed, so a peer that will not be woken reads as one. The record carries the turn too: stamped on `agent_start`,
dropped on `agent_settled` and counted only beside a fresh heartbeat — it is the `working` a row draws — plus a `details` block the bus stores and never reads.
A record that cannot be written says so: one `session-bus: heartbeat failed: …` line on stderr when
a streak starts, and one `… recovered` when a whole tick beats again — never one per tick, so a
failing write is visible without owning the terminal.
**A write replaces a row; only a join creates one.** The beat, a turn's two edges and the mail cursor
all write through the same replace, so a row a peer's prune took cannot come back without the claims
that lapsed with it. The write answers that the row is gone, and the pane says so once —
`session-bus: a peer pruned this session's row; it is off the bus until /team join` — and ends its
membership the way a leave does: the store and the id stay, the watch stops, and the pane reads as a
guest until a join mints the row again and a card's advance re-takes its paths.
It names the machine that wrote it: another machine's record — a store can live where a sync client
replicates it — is judged by its heartbeat alone, so it reads `quiet`, never `gone`, once that ages.
The Team tab draws a row per machine saying when it was last seen, and names it on a session there.

It also carries what its session was told, and that is what unread counts: `session read` marks its
burst told, so the number falls with nothing deleted, and both surfaces draw that one number. Told is not read — the notice that announces a burst settles it too, so the set cannot say where a session's reading stopped; the position a page continues from is the session's own, kept in memory and scoped to its record — it remembers which way the page walked — which is why a stale cursor costs a line and not a refusal.
The next turn opens with one line from [`pending`](./pending.md) — `session-bus: N new
messages — session read` — and a handoff carries its own head, because that is work; a file this build
cannot parse is named rather than counted, and the clock is the only thing that ends it. Mail whose
recipient's record was pruned has no row to hang a number on: `session status` names it under
`Unaccounted (N)`, and the board rows it under `Unheld`, `x` to end one — needing no membership: a
copy no record holds has no reader, so no peer's mail is taken. A session with no dock ends the same
ones by id, `session discard`.

A stopped inbox is swept once its record ages out: a `message` and an `event` end a grace an hour after
that record dies, while an `ask`, a `handoff` and an unparsable file wait `messageTtlMinutes` (a day).

**Addresses.** A record's label is the bus's own word for a session: the name a team door put on it (`/team
join`), else the **tail of its id**, which cannot be forgotten, guessed or shared. No register, command or tool
chooses it, and the id is what pairs everything — claims, mail, a card's owner and the board's joins. A label that
two records answer to is a question, not an address: `session send` and `/team <label>` refuse it, naming both
ids. A name dies with its row, so a stopped session's word is free when the prune takes the record — no door frees one.

**Claims.** A claim names the machine that made it and ends on that machine's heartbeat: another machine's is judged
by its row in `hosts/`, this machine's by the owner's record, never by a pid. A claim that lapses that way is not
lost silently: the session whose prune took it leaves its owner one notice in its inbox, naming the paths, and the
next claim says where a path went. A claim is drawn under the label its owner's record holds now, so a record that
moved moves its row and the conflict sentence together; it keeps the name it captured only for a reader with no
record of the id. All-or-nothing: if one path conflicts, nothing is claimed. A directory claim conflicts with claims below and
above it. Two sessions claiming overlapping paths at once both pass the check — `src` and `src/api` are two files —
so each batch re-reads after publishing: the claim written first keeps, the smaller session id decides a tie in one
tick, and the loser gives its batch back and is told who holds the path. Paths resolve against your working
directory and are stored relative to the repository root; the repository itself cannot be claimed, and there is no
forced takeover. A claim is visibility, never enforcement: nothing refuses a write to a path it holds. A card's
`paths` bounds that card's own file tools and shell, never a peer's write, and a merge is the only place an overlap
is refused — the board's [limits](board.md#limits) state all three.

**Where it lives.** `~/.pi/agent/repos/<repo-id>/session-bus/`, beside the board, so never committed —
`sessions/`, `hosts/<host>.json`, `claims/`, `inbox/`. This machine's name is `presence/host.json`,
outside the store, because a replicated identity would arrive as the other machine's. A beating store
needs no maintenance — the clock ends what is expired and `x` ends what is nobody's — and to empty it
whole, stop the sessions and delete that directory: it is the one door that can take a live peer's
mail and a live claim, so no key offers it.

## Limits

- Same machine and OS user only: any process with your file access can read or rewrite it, with no
authentication between sessions; the [agent directory](../security.md#the-agent-directory) is trusted input.
- A replicated store shows another machine's sessions and machines, and nothing more: mail reaches the sessions here.
- Pull-based for a session that joined without `wake`: a message waits for it. A board
or team join asks for `wake`, so a handoff, an ask, or a sign starts a turn in an idle teammate.
- Reading is not joining: `/sessions` shows a board you are not on until you join or act.
- Mail is kept, not consumed: a `read` marks it told so the count falls, and the files stay until a person clears one or the clock ends it. An unusable `after` or `before` continues from the last page rather than refusing the read.
- Membership belongs to the process, not the transcript: a `/new` and a `/reload` keep the record — its name, its watch, its claims, its unread count — so a reloaded pane is still on the bus and its next start beats it, while a quit, a `/resume` and a `/fork` give the row up. A row a peer's prune takes ends it the same way a quit does: the pane keeps its store, its id and what a card names, reads as a guest, and its next beat says so once instead of putting the row back. A join then takes back the id a process that died left under the transcript, so a resumed pane's address resolves again; every read names the row this process serves rather than a dead one its transcript id still names, and a record whose process has ended is nobody's membership, so no surface draws its name.
- A pane that loads this package from a checkout can hold modules from either side of a landing: the entry imports `status.ts`, `open.ts`, the record writer, the mail family and `overlap.ts` on first use, so one of those is read from disk *later* than the `runtime.ts` that hands it its arguments. Nothing shows until a landing changes what one expects of the other, and then it is one sentence — `recordTypes is not a function` on the first `session status` after it, and on a `send` of an `ask`, which reads status first. Nothing is broken and no suite can see it: `/reload`, or a restart, re-imports the entry as one commit, and a pane started after the landing cannot hit it. The [troubleshooting index](../troubleshooting.md) keys the sentence.
- The board acts on your own state only — it never consumes mail or touches a peer's claims.
- Two listening peers can wake each other in a loop; stop listening on one.
- A fan-out is one file per inbox, so it can be partial; the result names the delivered and the missed.

## Settings

The `session-bus` section states the two mail ages — `messageTtlMinutes` (a day) and
`unheldGraceMinutes` (an hour) — read once at the start, so a change lands on the next session or
`/reload`. Every other limit is fixed: heartbeat (10 s), poll (2 s), session TTL (10 min). Off, in
`/bytefly`, the team goes ([what that costs](../minimal-install.md#what-switching-one-off-costs)).

## Learn more

- [Several sessions](../multi-session.md) — the bus, the cards, and the lead's round together.
- [`board`](../extensions/board.md) — the `/team` round over this bus, and the membership door.
- [`board`](../extensions/board.md) — the collection a card is taken from.
- [`card`](../extensions/card.md) — one card, and the paths its move claims.
- [`subagent`](../extensions/subagent.md) — delegation inside one session.
