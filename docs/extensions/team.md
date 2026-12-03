# team — the round over one repository's board

`/team` is the round a lead reads: who is here, what each session holds, and what waits on a
signature. It is a command and no longer a tool — a card's own state (`take`, `hand`,
`release`, the moves, the contract, the two signs) is [`card`](card.md)'s, and the collection
is [`board`](board.md)'s. Nothing here starts a process, and what outlives the round is the
project's [`memory`](memory.md) store.

<img src="../../assets/screens/team.png" alt="The Team tab as three columns: AGENTS with the lead pinned first and one card per session carrying a monogram, its state, its mail and its missions; NEEDS YOU as one list of the moves only the seat can finish, each a title line with its pill, kind, reason, owner and age under it, over The board label and the BLOCKED, EXECUTE, PLAN and BACKLOG swimlanes; ACTIVITY with the debts WAITING and a RECENT rail" width="1280" height="1220">

The board's Team tab is the same round as a page: three columns that count themselves and scroll as
one. **AGENTS** gives each session a card named by its record's name (`gavin`, `sam`) and titled with the
bus's own word for it, the lead pinned first — a monogram, its state and age, a `lead` chip, its missions.
**NEEDS YOU** is the seat's queue over `blocked`, `execute`, `plan` and `backlog`, counting only what the
seat can finish: `approval`, `untold`, `gone`, `untouched`; folded at five, with `The board · N open`
counting the lanes and a large pool reduced to one line and a door. **ACTIVITY** draws what is owed as a
block — a fill and an accent edge — above a flat recent history; `WAITING` is a debt ledger, one row
per send however many inboxes it reached — an `ask` no reply names, an offer whose card nobody took, mail
every reader has left — while a card's chip counts the news in its own inbox.

**An ask is a debt an hour after it lands.** A `replyTo` naming its id, or the key its asker minted, settles it;
with neither — and an hour gone (`ASK_BOUND_MS`) — the lead's line counts it, `1 overdue (2h)`, in place of the
unread mail it arrived in. Nothing is stored: it is read back from the bus each turn and survives `/resume`.

## What you can do

| What you want | What to do |
|---|---|
| See the round | `/team` in the terminal, or the board's Team tab |
| See one member, and what it holds | `/team kate` — one row with its state and holding; a name resolves to the record the bus lists |
| Join the team | `/team join <label>` names yourself, bare `/team join` for a `team.teammates` name, `--take` for a peer's |
| Leave the team | `/team leave` — drops this session's bus record and its claims, refusing while a card or the seat is yours |
| Take a card | `card take 4` — the card's verb, offered once you are on the team |
| Offer a card to a peer | `card hand 4 to kate` — one session hears first, or `*` for every live one |
| Take a card back from a quiet owner | `card release 4 from kate` — the round prints the line, verb and owner together |
| Take the seat | `/lead take`, `/lead drop`, `/lead hand <peer>` — one door for the office, and a bare `/lead` reports it |
| Read this session on the bus | `/sessions` — the bus's own screen, not the round |

## Try it

Two sessions, one repository. In the first:

```text
/lead take
```

It takes the seat, and it is not the membership: `/team join <label>` is that door, and `/lead take`
refuses a session the bus does not hold — a bare `/lead` reports it instead. In the second, `card take`
refuses until the session joins, and names the door. From the lead:

```text
/team
```

The round lists the lead and the peer by name, what each holds, and — where a card waits on a
person — the gate it waits on. From the lead's session, offering one is the card's own verb:

```text
card hand 4 to kate
```

The peer is told at its next turn, and the card stays unowned until one of them claims it — kate may, and so may
anybody faster.

## Reference

**The round.** `/team` prints the team first: one row per member, carrying its name and what it holds, with the
state on the row — `quiet` once its heartbeat is ten minutes old, `not on the bus` for an owner a card names that no
record answers, `gone` once its process has stopped, and `not listening` for a live peer whose mail waits. Then the
cards that need a person, and one line per owner whose record has stopped, naming every card it still holds and the
verb that takes it back — `card release 1, 2 from kate — kate has gone quiet` — folded at five, with `… N more` naming
`/sessions` and the board for the rest. So the round is one message whichever way a board grows. It writes nothing:
`/team` is a read, and every write it names is a tool's.

**Nothing a member row cannot say.** A card is owned by a session **id**, and the word printed is the name that
record carries — `kate`, or the tail of its id when nobody named it. A name nobody answers to cannot be handed a
card, and a rename is one row: the record moves, and every line follows it. A quiet owner's card is reclaimable by
the lead; one held by a session with no record is not. `/team <label>` answers for one member by name or record
label alike, and two records under one name are refused there, naming both ids.

**Joining.** `/lead take` puts a session on the team and takes the seat, a bare `/lead` reports it, and `/board` is the page
alone and joins nobody — its line names `/team join`, or the seat, when the session has no record. `/team join
<label>` takes a name, a bare join the first free `team.teammates` one or the name the session already wears, and a
session the list cannot name is drawn by the tail of its id, which addresses nothing: a session with no name is
reached by id. A join is one request: the record it serves, with the name in the record's `details` block, so **no
door writes a name anywhere but the session's own record**, and `/sessions` shows that name as the row's word. A join
asks for `wake`, so a message, an ask or a sign starts an idle teammate's turn; `w` on the `/sessions` board stops it
listening.

**One name, one owner.** A live record wearing a name is that name's claim, and the older start keeps it; a second
live claim re-takes at its next register, which is what replaced the slot file no session could outlive. A live
peer's name is refused with `--take`, one write that replaces it and tells the peer. A peer is addressed by a name
only where one record answers to it; two live records under one are refused, naming both ids.

**A retired label stays retired.** A name barred by an earlier release is still refused: the record it lives in,
`<board>/team.json`, is still read when a join picks one, and no command writes it — retire or free a name by
editing that file. `team.teammates` is the pool a bare join draws from, not who is on the team.

**The tools arrive with the team.** `board` and `card` are offered only to a session the bus holds a record of: a
turn start reads the record, adds the tools the turn after a join lands, and takes them away the turn after a leave.
A session on no team is told where the door is instead, in the line the board would have drawn — `/team join
<label>`, or `/lead take` for the seat — so a missing tool reads as "not yet" rather than "this Pi has no board". With
no bus loaded nothing is offered at all, and `/team join` names the extension to turn on. Nor is a name always a
door: one a live peer wears says whose it is.

**Leaving.** `/team leave` is the inverse: the record goes, and the name with it — it lived on that row — the claims
it holds are released, the watch stops and the bar stops drawing the name. Two facts hold it back, each with the door
that frees it: a card this session holds (`card release 4`), which with no record a peer could never take back,
and the seat (`/lead drop`), which the next sign would put back on the bus. `/lead drop` is also the way out
when the seat is what still holds it: it gives the seat back and puts the roster back as the mode found it, so a
teammate stays one and a session the mode recruited leaves the team. Joining again either way puts the session back under the same
id, with a name it takes afresh; delivered mail stays until the board discards it or the TTL ends it.

**Plan mode.** A command is not a tool, so plan mode neither hides nor refuses `/team`; the tools it does judge by
their verbs are the board's, where `board read` and `card show` still read and every write waits for the approval.

## Limits

- The round is a read: a peer's work moves through `card`'s verbs, and the seat's through `/lead`'s —
  `card land`. `/team` never claims, offers or releases one.
- A card somebody already holds cannot be offered: `card release` it, then `card hand` it on.
- An offer is advice: a card offered to `*` can stay offered indefinitely, counted unassigned until its contract is
  signed, when it becomes `ready`; one set aside first is never offered, so `card unshelve` it, or take it.
- Ownership does not claim paths: the peer still claims the files it edits through `session`.
- The seat is not a name: it reaches whichever session `/lead take` puts in it.

## Settings

The team is `bytefly.json`'s `team` section — `team.teammates`, the names a bare join draws from, five by default
([configuration](../configuration-reference.md#team--the-projects-own-team)).
Toggle `team` in `/bytefly` to switch it off; `board` and `card` alone still move cards.

## Learn more

- [Several sessions](../multi-session.md) — the whole round, from the first claim to the second signature.
- [`card`](../extensions/card.md) — one card, and the verbs the round names.
- [`board`](../extensions/board.md) — the collection and the seat.
- [`session-bus`](../extensions/session-bus.md) — the bus every message travels on.
- [Work a board](../tutorials/first-board.md) — one card through both signs.
