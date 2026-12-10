# team — the round: who is here, and who is on the team

Every session on a repository works the same board, so the first question before a card is *who else is
holding one*. This tool is that answer: `/team` prints the round, `join` puts this session on the team
under a name, `leave` takes it off, and `/team <name>` answers for one member. The cards themselves —
and the seat that signs them — are [`board`](board.md)'s.

- **One round per repository**, read from the same files the board writes: nothing here is cached.
- **A name is a record**: it lives on the session's own bus record, so a `/resume` and a rename cannot
  make two answers to "what is this session called".
- **The round is a read**: a peer's work moves through `card`'s verbs, never through `/team`.

## What you can do

| What you want | What to do |
|---|---|
| Read the round | `/team` — one row per member with its name, what it holds, and the state on its row |
| Answer for one member | `/team kate` — that member's line alone |
| Join the team | `/team join <label>`, or a bare `/team join` for the first free name in `team.teammates` |
| Replace a live peer's name | `/team join --take <label>` — the older start keeps a name, so this displaces one |
| Leave the team | `/team leave` — refused while a card or the seat is yours, naming the door that frees it |
| See who a lapsed session was | `/team` draws a stopped process as `gone 1h`, and a quiet one as `quiet 20m` |
| Read it in the transcript | the footer's chip, or `board read round: true` on the board's tool |

## Try it

```text
Join the team as billing, then tell me who else is here.
```

The model asks the bus for the name and answers with the join clause — `teammate · free: gavin, tom,
jack, mike, sam · 0 unread · /team leave to leave.` — and a second `/team` draws every member it can
see.

## Reference

**The round.** `/team` prints one row per member with its name, what it holds, and the state on the row —
`quiet 20m` after ten minutes and for how long, `gone 1h` once its process stopped, `not listening` for
a live peer whose mail waits, `not on the bus` for an owner no record answers — then one blank row, and
one line per queue: `unplanned`, `unapproved`, `unreviewed`, `blocked`, `untold`, `requested`,
`untouched`, `done`, ids capped at eight with `+N more`, the history as one count with one capped
dropped-history line, and one line per owner whose record has stopped, naming the cards and the verb
that takes them back (`card release 1, 2 from kate`), folded at thirteen with `… N lines more`. No
headline: a reader asked for the round, so it does not restate itself. `/team <label>` answers for one
member. The Team tab is that same round as a page: three columns that scroll as one.

**The Team tab.** ACTIVITY · WAITING draws only mail in an inbox a session record holds — a stopped
session's row waits for the resume that can read it — and a copy whose record the bus pruned is one grey
line under the queue naming `/sessions · Unheld`, where `x` ends it. The AGENTS column pins the lead
first, draws a monogram per member with its state and how long it has been so, its mail and its missions,
and **draws the office even when it is empty**: with no lease it carries `no one holds the seat` and
`unheld 12m` where the lead's card would be. A card ringed in the accent is a turn in progress, held for
the whole turn rather than for the breath that one lasts.

**Joining.** `/team join <label>` names this session; a bare join draws the first free
`team.teammates` name, and `--take` replaces a live peer wearing one. One live record keeps a name — the
older start wins — so a session nobody named is drawn by the tail of its id and addresses nothing. A
join asks for `wake`, so a message, an ask or a sign starts an idle teammate's turn. A join is what
opens `board`, `card`, `git` and `session` to this session: the tools are registered in every session
(the build's, not the roster's), and until the join lands every one of their calls answers with the door.

**Leaving.** `/team leave` drops the record, its name and its claims, refusing while a card or the seat
is yours and naming the door that frees it (`card release 4`, `/lead drop`). A leave closes those four
surfaces again — the tools stay, and each call is refused with the reason. A name an earlier release retired stays retired in `<board>/team.json`,
so a leave frees a name without freeing a decision.

**A debt that waits.** An ask nobody answers is a debt once an hour has passed (`ASK_BOUND_MS`), and the
round counts it — `1 overdue (2h)` — in place of the mail it arrived in; a `replyTo` naming its id or
the key its asker minted settles it, and nothing is stored.

## Limits

- The round reads the board and nothing else: it cannot move a card, take the seat, or land anything.
- A name belongs to a live record. Nothing renames a peer, and no session can take a name another live
  record holds without `--take`.
- `/team leave` refuses while a card in your hand is open or the seat is yours — a leave that stranded
  either would be two refusals away from a session nobody can reach.
- The bus must be loaded for a join to mean anything: with `session-bus` off, `/team` still prints the
  board's round and a join answers with the bus's refusal.

## Settings

| Key | Default | What it does |
|---|---|---|
| `team.teammates` | `["gavin","tom","jack","mike","sam"]` | Who is on the team: names a bare join draws from, at most 20. |

The names live in `bytefly.json`'s `team` section, edited by `/bytefly settings`
([configuration](../configuration.md#team--the-projects-own-team)); the round's own switch is
`PI_DISABLED_EXTENSIONS=team`.

## Learn more

- [`board`](board.md) — the cards this round is drawn over, and the seat that signs them.
- [`session-bus`](session-bus.md) — the bus a join writes to, and the mail a row counts.
- [`card`](card.md) — the verbs a member's line names, and how a card is released.
- [Several sessions](../multi-session.md) — the round the cards, the bus, and the lead make together.
