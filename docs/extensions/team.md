# team — the round: who is here, what is on the board, what it says

> Ships in [`@gavin-hu/pi-bytefly-team`](../packages/pi-bytefly-team.md).

Every session on a repository works the same round, so the first question before a card is *who else is
holding one*, and the second is *what did somebody just say*. This extension is both: `/team` prints
who is here, `card` works the cards, `team` carries the mail, and `/lead` moves the seat that signs.
They were three extensions — `board`, `session-bus` and `team` — and are one, because a join is the
precondition all three obey.

![the round's window on its Works tab](../../assets/screens/board.png)
![the roster sheet over the Works tab](../../assets/screens/team.png)
![the Mails tab of the same window](../../assets/screens/mail.png)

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
| Work a card | `card list` for the board, `card show <id>`, `card take <id>`, then the lane's verbs |
| Serve the round as a window | `/board open` serves one window at `/team`, on the session's own port; a second session attaches to the tab already open |
| Take or hand the seat | `/lead take`, `/lead drop`, `/lead hand <peer>` |
| See what needs the pen | `team state` — the seat's four sections, unfitted: what needs a decision, what is owed a sign |
| Send a peer a message | `team send to <name> text …` |
| Read your mail | `team read`, or `/mails` for the terminal board |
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

**The window.** One window, two tabs, and the address names the one you are on. **Works** is the round:
the band at the top, then the lanes and the card dialog. The band is what waits on this reader — the asks
that reached this session's inbox and the cards a pen owes — and its head is the reader's: a session
holding the seat reads **NEEDS YOU**, every other reads **WAITING**. A lane head counts its
cards and states what the lane owes — `· 2 to sign` for the pens, the pool's own split `· 2 ready ·
1 shelved`, `· 1 to sweep` on Done — and a lane holding claimed work ends with one line that judges it,
`stranded 2 · oldest 26h`, absent on a lane with nothing wrong. Every head is drawn one way: its role as
a rule under the word, its text on the lanes' own left edge. Who is here is the chrome's presence button — the count, with the names on its hover and in the sheet — and
it opens the **roster sheet**: the seat pinned first (drawn even when empty), a card ringed in the accent is
a turn in progress, what each session holds under its name, and the machines the bus has seen. **Mails** is
the bus's desk, in three columns: **Cards**, the cards the mail is about; **Mails**, the mail that names
them; and the **message**. Cards is the index — one card a row, newest first, the uncarded mail in a bucket
of its own — carrying the card's lane and owner, the debt it holds, and the count of messages the mails
column will draw under it. Its head is the kit's `cards` caption, and the page's one filter is what narrows it: `filter cards` in the bar (or `/`, or Ctrl/Cmd+K, on either tab) narrows the cards by title, note, owner or `#id`, the mails sections under them follow that set, and the caption states the share (`2/6`) while a query is in force. A card the desk holds no mail for is never a row: mail is what earns one. The mails column draws one row per message: its kind, the two ends, what it still owes, when, and the subject; a card with two or
more messages is a section under the card's own head, and a single message's card is the `#card` chip its
row wears; a row prints both ends, because no filter states one for it. The message is four blocks. Its head
is its identity — the kind, both ends, the card it is about as a `#id` chip one press from its record, and
the time at the column's right edge — and under that rule its state: the debt, alone, because the head
already says who it is for. Then the subject and the body at the measure, and a second rule, under which the
rest is reference: the card's or the reply's other messages as one-line fences a press opens, read from the
set the list is drawing so a fence never names a message filtered out, and then the register — the files it
named, one to a line, and every recipient of a broadcast with its state — with the doors a reader types
under it (`team read`, `team send … replyTo`, `card show`). No fact is said twice: the recipient and the
answered message are in the head and in the fence, and the card is in the head, so the pane does not print
them again. The register is always drawn — a fact a narrow window cannot reach is a fact the desk did not
print — and from 1400px the reference block takes the width the line leaves, beside the text and holding
still while the message scrolls under it; the line itself never grows past 68 characters of its own face,
and the column fills at every width, so a gap beside the text is a gutter under a rule rather than a column
that stopped short. A row says what the
message still owes — `owes an answer`, `owes a start`, `nobody to read` — and the list's foot names the mail
nobody holds and the door that ends it, `/mails · Unheld`. `j` and `k` walk the list, `h` and `l` move between
the columns, and the address is `?view=mails&card=<id>&id=<message>` (a `who` from before the session
scope retired is ignored, and the next selection deletes it); below three columns the cards are a strip
over the mails, and at one column one pane at a time, with `← mail` and `Esc` back to it and the measure
centred, because a pane with the window to itself is a page rather than a column. The tab
lists and never writes: the page answers `GET` and `HEAD`, and a post is refused before the token is
read. The two tabs are two bodies in one document, so a switch costs no request and moves nothing, and
the address names the tab: `/team?view=mails` opens Mails, while the names the window answered to before
it had two tabs still resolve — `?view=cards` and `?view=roster` open Works, and `roster` opens the roster
sheet with it, so a link written last month is not a 404. The page writes the tab a reader switches to
into the address, so a link copied out of the strip opens where it was copied. `/board open` serves it at
`/team` on the session's own port, and a second session attaches to the tab already open; `/board close`
ends it. `/board` is not an address.

**The mail.** `team send` reaches one session by name, or `*` for every live one; `read` pages the inbox
and marks what it showed, `withdraw` takes back an ask nobody can answer, and `discard` ends a message
the caller holds. `team status` prints this session's standing — its name, its mail and its watch — and
`join`, `leave`, `name`, `claim` and `unclaim` are the membership's verbs. `join` and `name` take a word
`team.teammates` states and ask you to confirm it, so a model cannot rename a session on its own word;
`/mails` is the terminal board over the same files: Mail, Here and Unheld, with `x`, `Enter` and `w` for
the acts. A message names the card it is about (`about #1607`) and the one it answers (`replyTo`), which
is how a debt is settled without a store of its own.

**The seat.** One session at a time holds the pen: `/lead take` takes or renews it, `drop` gives it back,
`steal` displaces a live holder who is told, and `hand <peer>` passes it on. On a `board.authority: lead`
board the seat also holds the pen for signs and landings; on `any` it is a licence, not a filter.

**Joining and leaving.** A join asks for `wake`, so a message, an ask or a sign starts an idle teammate's
turn, and it is what opens `card`, `git` and `team` to this session — the tools are offered in every
session — the build ships them — and until the join lands every call answers with the door. The tool's
`join` draws from `team.teammates` and asks first: a name the project does not state is refused with the
list, nothing is written when you say no, and a turn with nobody to ask names `/team join` instead. The
`name` verb is that door's rename half and takes the same two rules; a typed `/team join <label>` is a
person's own word, so it neither asks nor is held to the list. A leave
drops the record, its name and its claims, refusing while a card or the seat is yours.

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
| `team.teammates` | `["gavin","tom","jack","mike","sam"]` | Who is on the team: the names a bare join draws from and the only ones the `team` tool's `join` may take, at most 20. |

The names live in `bytefly.json`'s `team` section, edited by `/bytefly settings`
([configuration](../configuration.md#team--the-projects-own-team)); the round's own switch is `PI_DISABLED_EXTENSIONS=team`.

## Learn more

- [`card`](card.md) — the verbs a member's line names, and how a card is released.
- [Several sessions](../multi-session.md) — the round the cards, the mail, and the seat make together.
