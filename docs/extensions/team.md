# team — the round: who is here, what is on the board, what it says

Every session on a repository works the same round, so the first question before a card is *who else is
holding one*, and the second is *what did somebody just say*. This extension is both: `/team` prints
who is here, `board` and `card` work the cards, `session` carries the mail, and `/lead` moves the seat
that signs. They were three extensions and are one, because a join is the precondition all three obey.

![the board page on its Board tab](../../assets/screens/board.png)
![the Team tab of the same page](../../assets/screens/team.png)
![the /sessions board in a terminal](../../assets/screens/session.png)

- **One round per repository**: membership, cards, mail, claims and the seat live in one directory, so
  the mail count, the ringed card and the footer chip cannot disagree.
- **A name is a record**: it lives on the session's own member file, so a `/resume` and a rename cannot
  make two answers to "what is this session called".
- **The round is a read**: a peer's work moves through `card`'s verbs, never through `/team`.

## What you can do

| What you want | What to do |
|---|---|
| Read the round | `/team` — one row per member with its name, what it holds, and the state on its row |
| Join the team | `/team join <label>`, or a bare `/team join` for the first free name in `team.teammates` |
| Replace a live peer's name | `/team join --take <label>`, which displaces the peer wearing it |
| Work a card | `board read` for the board, `card show <id>`, `card take <id>`, then the lane's verbs |
| Serve the board as a page | `/board` opens it; `/board open` reopens a tab left behind |
| Take or hand the seat | `/lead take`, `/lead drop`, `/lead hand <peer>` |
| Send a peer a message | `session send to <name> text …` — the `session` tool's verbs are the mail's |
| Read your mail | `session read`, or `/sessions` for the terminal board |
| Leave the team | `/team leave` — refused while a card or the seat is yours, naming the door that frees it |

## Try it

```text
Join the team as billing, then tell me who else is here.
```

The model asks the round for the name and answers with the join clause — `teammate · free: gavin, tom,
jack, mike, sam · 0 unread · /team leave to leave.` — and a second `/team` draws every member it can
see.

## Reference

**The round.** `/team` prints one row per member with its name, what it holds, and the state on the row —
`quiet 20m` after ten minutes and for how long, `gone 1h` once its process stopped, `not listening` for
a live peer whose mail waits, `not on the bus` for an owner no record answers — then one blank row, and
one line per queue: `unplanned`, `unapproved`, `unreviewed`, `blocked`, `untold`, `requested`,
`untouched`, `done`, ids capped at eight with `+N more`, the history as one count, and one line per owner
whose record has stopped, naming the cards and the verb that takes them back (`card release 1, 2 from
kate`). `/team <label>` answers for one member.

**The page.** One window, three tabs: **Board** is the lanes and the card dialog, **Team** is the roster
with the activity feed and the seat — pinned first, drawn even when empty as `no one holds the seat` —
and a card ringed in the accent is a turn in progress. `/board` serves it on the session's own port and
a second session attaches to the tab already open; `/board close` ends it.

**The mail.** `session send` reaches one session by name, or `*` for every live one; `read` pages the
inbox and marks what it showed, `withdraw` takes back an ask nobody can answer, and `discard` ends a
message the caller holds. `/sessions` is the terminal board over the same files: Mail, Here and Unheld,
with `x`, `Enter` and `w` for the acts. A message names the card it is about (`about #1607`) and the one
it answers (`replyTo`), which is how a debt is settled without a store of its own.

**The seat.** One session at a time holds the pen: `/lead take` takes or renews it, `drop` gives it back,
`steal` displaces a live holder who is told, and `hand <peer>` passes it on. On a `board.authority: lead`
board the seat also holds the pen for signs and landings; on `any` it is a licence, not a filter.

**Joining and leaving.** A join asks for `wake`, so a message, an ask or a sign starts an idle teammate's
turn, and it is what opens `board`, `card`, `git` and `session` to this session — the tools are
registered in every session (the build's, not the roster's), and until the join lands every call answers
with the door. A leave drops the record, its name and its claims, refusing while a card or the seat is
yours.

**One store.** The round keeps `~/.pi/agent/repos/<repo-id>/team/` — `cards/` and its two piles, the
id counter, `seat.json`, `members/`, `mail/`, `claims/`, `hosts/` — with one write lock in
`~/.pi/agent/presence/<repo-id>/`. A store an older release filed at `board/`, `session-bus/` or the
flat spelling is carried in on the first read, once, without a manual step.

## Limits

- The round reads the cards and nothing more: `/team` cannot move one, take the seat, or land anything.
- A name belongs to a live record. Nothing renames a peer, and no session can take a name another live
  record holds without `--take`.
- `/team leave` refuses while a card in your hand is open or the seat is yours — a leave that stranded
  either would be two refusals away from a session nobody can reach.
- The switch is the whole round: `PI_DISABLED_EXTENSIONS=team` takes the cards and the mail with it. A
  build that names an older switch still closes the half it always closed.

## Settings

| Key | Default | What it does |
|---|---|---|
| `team.teammates` | `["gavin","tom","jack","mike","sam"]` | Who is on the team: names a bare join draws from, at most 20. |

The names live in `bytefly.json`'s `team` section, edited by `/bytefly settings`
([configuration](../configuration.md#team--the-projects-own-team)); the round's own switch is
`PI_DISABLED_EXTENSIONS=team`.

## Learn more

- [`card`](card.md) — the verbs a member's line names, and how a card is released.
- [Several sessions](../multi-session.md) — the round the cards, the mail, and the seat make together.
