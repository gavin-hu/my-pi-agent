# board — one shared feature board per repository

The board is one list of features for a repository, worked by every session on it. This tool is the
**collection**: it reads the list, puts a card on it, moves the seat, and sweeps finished work away.
One card's own life — taking it, designing it, contracting it, signing it, moving it, closing it — is
[`card`](card.md)'s, and a call with an id is on that page. Two signatures are needed before a card
ships, and the lane is the record of which one is owed.

<img src="../../assets/screens/board.png" alt="The board page: a toolbar with the repository's name, the live state, theme and keyboard controls; Board and Team tabs, a ten-cell done gauge and a filter; five lane columns with counts and fold controls; and note-shaped cards as tall as they draw, tinted by the lane they sit in and separated by space rather than rules, each carrying its number and kind, its title, its path hints, the state it owes somebody, and on its last line whose it is with its age and history" width="1280" height="480">

- **One board per repository**, one page: the first `/board` serves it, every other session opens it.
- **The page is a view**: it follows the files, and nothing is claimed, moved, or signed from a browser.
- **The lane is the record**: told once which cards are its own and what each owes, and again after a `/tree` or a `/compact`.
- **Steps stay out of it** — they live in the owner's plan and `todo`.

## What you can do

| What you want | What to do |
|---|---|
| Read the board | `board read` — the open lanes, the card's owner, and what each card owes |
| Narrow the read | `board read lane: "plan"`, `mine: true`, or `query: "billing"`; `archived: true` opens the pile behind it |
| Read the lead's round | `board read round: true`, or `/team` — owners, features, ready, unassigned, shelved, unplanned, awaiting approval, awaiting review, untold, requested, blocked, untouched, done, and `, N archivable` |
| Put a feature on it | `board add title: "…" paths: ["src/billing"]` — a call, because `add` takes a title rather than a card id |
| Say what kind of work it is | `type` on `add`: `feature`, `bug`, `refactor`, `docs`, `test`, or `chore`; `breaking: true` flags a change a user must act on |
| Read the seat's state whole | `board state` — the four lines of the lead's turn block unfitted: standing, owed, decide, and more |
| Take the seat | `board seat take`, `board seat hand to kate`, `board seat drop`; a live holder needs `steal: true` |
| Let the seat work | `board seat work` holds one card gated as a peer, and takes a free seat to do it; `unwork` parks that card and narrows the tools again; `steal: true` displaces a live holder |
| Sweep finished work | `board archive` — every finished card nothing open waits on; `olderThan: "30d"` bounds it |
| Open the page | `/board` — Board and Team tabs, live; `--team` opens it on the Team tab |
| Sign a card | `/board sign 4` — the one signature the card's lane owes, typed at a keyboard |
| Lend the pen | `/board lend 4 15m` — the session that presented signs `#4` once, until it lapses |
| Start the next session | `/board next`; `/board stop` closes the page |
| Take the seat and the mode | `/lead` — takes the seat and joins the team, and a second call renews it; `/lead drop` gives it back |
| See the round as a page | the Team tab, or `/team` in the terminal |

## Try it

```text
Put the billing webhook's order acceptance on the board, under src/billing.
```

The model calls `board({ action: "add", title: "…", paths: ["src/billing"] })` and the card comes back
as one line:

```text
#1 backlog · Billing webhook accepts orders
```

A new card lands in `backlog` — the pool nobody holds — and stays there until a session takes it.
Then `board({ action: "read" })` shows the lanes, and `board({ action: "read", round: true })` adds
the lead's rollup under it. [Work a board](../tutorials/first-board.md) takes card 1 from here.

## Reference

**The five verbs.** `read` (`lane`, `mine`, `query`, `round`, `archived`), `state` (nothing), `add` (`title`, `paths`, `type`, `breaking`, `priority`, `note`), `seat` (`verb`, `to`, `steal`), and `archive` (`olderThan`). A field a verb does not read is refused rather than dropped, naming the verb that takes it — `add` takes no `id`, and every card verb is [`card`](card.md)'s. `add` is the only one that creates a card, and it is the only path onto the board: a card is born in `backlog`, with `priority` `high`, `normal` (the default), or `low`.

**The read.** The listing prints a row per card with its id, kind, title, path hints, the state it owes somebody, and whose it is with its age and history. A read that names no lane leaves `done` out and says how many it hid; a named lane draws that lane. `query` matches the live name, so a card whose owner renamed no longer answers to the old one. `round` answers the whole board after the listing, in the words the table above lists, folded as one line; `archived` reads the pile the sweep made and refuses `lane` and `round`, which are questions about the board.

**The page.** A lane's width follows its work; five sit side by side (below 1180px, via the picker) and a lane of 24 folds. The pane is the one scroll box: a lane is as tall as the board, its head riding its edge. The Team tab raises what needs the seat: one list of the moves only it can finish — a contract nobody signed, send a notice that never landed, free a card whose owner is gone, chase one nobody has written to — each a two-line row that says its own reason, folded at five. Under it, `The board · N open` counts the four lanes it draws: `blocked`, `execute`, `plan`, and `backlog`, whose cards appear while the pool is small and become one line and a door past twelve. The terminal's rollup keeps its own counts (`3 ready · 6 unassigned · 5 unplanned`), because it answers what the board holds rather than what the seat owes. An owner's line counts the cards it holds — `mike (0 cards, 55 done)` — and names that owner by the team's word, never the record's own label, so `/team`'s `N of M sessions live` stays the only line in the round that speaks about liveness.

**The seat.** `board seat take` holds the board's role, `hand to <peer>` gives it to a live record in one write and stands this session down, and `drop` leaves it; `steal: true` displaces a live holder, who is told, as is a peer a seat is handed to. The lease is in the board's store, `<board>/seat.json`, holding the holder's id and its times and no word at all — every line prints the name that id's record carries now, or the id's tail where no record answers, so a rename moves the word with no write. It lapses ten minutes after its holder stops renewing, and the bar draws `⚑ lead`. `work` is the seat's one permission: `board seat work` takes the seat if it is free and writes the grant in the same write, `board seat unwork` takes it back, and a withdrawal **parks** the card the seat holds in `plan` or `execute` on the decision — a seat that may not write cannot finish it, and the note names the verb that would. A grant survives a renewal and not a `hand`: a handed seat starts coordination-only. `/lead` is the mode's one door and takes the seat; a second call renews the lease rather than standing it down, and `/lead drop` gives the seat back and puts the roster back as the mode found it. The tool set is the envelope every team member has (#1133), decided by effect class (`lib/host/policy.ts`) and by the cards held: a member holding no card in `execute` keeps the readers the readers `read`, `grep`, `find`, `ls`, `read_doc`, `run_doctor`; the board's verbs (`board`, `card`, `session`, `plan`, `todo`, `goal`, `question`, `subagent`); `web_search`, `web_fetch`, and the `git` tool for read-only repository reads — anything outside that verb set is refused by its schema — and **every other tool is refused** by a sentence naming `/lead drop`. A tool's own `readOnlyHint` does not admit it, so an MCP reader is refused while the seat is held. A member whose card is in `execute` is not narrowed at all: it keeps the tool set a peer has, and the card's own gates — the paths it claimed, the signature somebody else types — are what bound it. Those tools come back off when the card leaves `execute`. `/lead` takes no flags, so a session already working a card in `execute` takes the seat with `board seat work`, and a plain take is refused naming it. The seat is re-applied at the session's start, so a `/reload`, a resume and a `/tree` hop all arrive with the branch's seat, its chip and its tool set, before the first turn. Each turn carries one `[LEAD MODE]` block of exactly four lines: the **standing** (`seat: gavin · 14m left · grants none, session, board`, and the charter), **OWED** (only what the seat alone can finish, cheapest first — the unread count, `presented`, `approve`, `review`, `untold` — two ids a group and `+N` for the rest), **DECIDE** (each card parked on a person, with the decision it waits on, `+2 more` past two) and **MORE** (a count for every group the first three left out, the pool's count, and the two doors). `board state` prints the same four sections unfitted — every id, every decision, every peer with its mail, the whole pool — so a clipped line costs a call rather than a fact.

**The commands.** `/board` serves or opens the page (`--team` opens it on the Team tab; `serve.autoOpen` off prints the URL) and says on the same line where this session stands with the team — `on the team as <name>, listening` once a join has landed, or `/team join` and `/lead` while it holds no record: opening a page joins nobody, so the line names the door instead of taking it, and a board with no session bus says nothing, being a work list before it is a team. `/board sign <id>` writes the one signature the card owes — its contract in `plan`, its spot-check everywhere else, so the card decides which gate — `lend <id> [15m]` lends that pen to the session that presented, `next` starts a new session at a boundary, and `stop` closes the page. The page is a view, so nothing it opens or closes changes the seat — `/lead` is that door. A word refuses a flag it does not declare or a word it does not take: `approve`, `review`, `delegate`, `status`, `archive` and `team` are the six it retired.

**Who signs.** A signature is a person's judgement, so the doors are two hands: the `card` tool **presents** a card with its evidence — the plan proof for an approval, the run for a spot-check — and `/board sign <id>`, typed at a keyboard, writes the sign. A session's label is never a pen; the record names the person as `the person`, because that is the one author a card file can give somebody with no session. A card nobody presented is refused, naming the call that asks; a sign refuses one presented before the card moved, and a session cannot sign a card it holds. `/board lend <id> [15m]` lends the session that presented one card's pen, once, until it lapses, and the sign it writes records `delegated`. The sign says who heard it: quiet, not listening, or not told, sent again if untold. The contract's own notice — the one saying a wording is ready to approve — is addressed to the session holding the seat.

**Where it lives.** `~/.pi/agent/repos/<repo-id>/board/` — a card per file under `cards/`, with `archive/` and `ended/` beside it. The archive holds more than one record shape: a file written before the lanes says `status` and no `lane`, and the reader maps that word (`todo` → `backlog`, `doing` → `execute`, `done` and `blocked` as themselves), so nothing is rewritten. A shared store is compared on every write, so it converges rather than serializing — [two machines, one store](../multi-session.md#two-machines-one-store).

## Limits

- `done` is terminal and nothing prunes itself: `archive` takes a card nothing waits on, and `olderThan` bounds it, naming what it kept. A card finished by mistake is [dropped and re-added](card.md#limits) at a new number.
- `wip.plan` and `wip.execute` cap the two pulled lanes, and `wip.perOwner` caps what one session holds; a call that would exceed one is refused, naming the limit rather than the card.
- The lead is the seat, not a name: any session can take it, and work is asked for explicitly, because the seat without it holds no card. A seat without the grant may still move a card it does not hold `plan` → `execute`, or close a signed card whose holder the bus lost — a close, not a signature; every other verb is the holder's. A working seat's card counts against `wip.perOwner` like a peer's, and the pen is still somebody else's: a grant widens what the seat may do, never what it may sign. A gate is a reading.
- The `board` and `card` tools go with the team: `/team leave` refuses while the seat is served, and a record that goes without a leave takes both at the next turn — whose seat line carries the door with it, so losing the tools is a fact with a way back. With no bus loaded, both are offered and no team is required.
- The page asks the bus for a stamp every second — mail waiting, a peer's state, a turn starting — and sweeps every five for what no file announces; a page with no watch scans every second. The reader is the stream, not the tab: while one is open the tick reads, and with none it reads nothing at all, so the session outlives its page.
- Plan mode admits `board read` and `card show`; every write waits for the approval, and the refusal names the reads. `state` is a read, so plan mode admits it too.

## Settings

| Key | Default | What it does |
|---|---|---|
| `wip.plan` | `3` | Cards a repository may hold in `plan` at once (1–20). |
| `wip.execute` | `5` | Cards a repository may hold in `execute` at once (1–20). |
| `team.teammates` | `["gavin","tom","jack","mike","sam"]` | Who is on the team: names a bare join draws from, at most 20. A stated empty list draws no chip. |

The limits live in `board` and the names in `team`, both edited by `/bytefly settings`
([configuration](../configuration-reference.md#team--the-projects-own-team)); toggle `board` to switch it off.

## Learn more

- [Your first board](../tutorials/first-board.md) — one feature through both gates.
- [`card`](card.md) — one card by id: its verbs, its lanes, and the two signatures.
- [Several sessions](../multi-session.md) — the round the cards, the bus, and the lead make together.
- [`team`](team.md) — the `/team` round that offers a card to a peer.
- [`session-bus`](session-bus.md) — the bus the signs travel on.
- [`plan`](plan.md) — the plan a contract points at.
