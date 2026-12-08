# board — one shared feature board per repository

The board is one list of features for a repository, worked by every session on it. This tool is the
**collection**: it reads the list, puts a card on it, moves the seat, and sweeps finished work away. One
card's own life — taking it, designing it, contracting it, signing it, closing it — is [`card`](card.md)'s.
`/team` is the round over the same list: who is here, what each holds, and what waits on a signature.
Two signatures are needed before a card ships, and the lane records which one is owed.

<img src="../../assets/screens/team.png" alt="The Team tab as three columns: AGENTS with the lead pinned first and one card per session carrying a monogram, its state and how long it has been so, its mail and its missions; NEEDS YOU as one list of the moves only the seat can finish, over The board label and the BLOCKED, EXECUTE, PLAN and BACKLOG swimlanes; ACTIVITY with the debts WAITING and a RECENT rail" width="1280" height="1114">

<img src="../../assets/screens/board.png" alt="The board page: a toolbar with the repository's name, the live state, theme and keyboard controls; Board and Team tabs, a ten-cell done gauge and a quick open; five lane columns with counts and fold controls; and note-shaped cards as tall as they draw, tinted by the lane they sit in and separated by space rather than rules, each carrying its number and kind, its title, its path hints, the state it owes somebody, and on its last line whose it is with its age and history" width="1280" height="799">

- **One board per repository**, one page: the first `/board open` serves it, every other session opens it.
- **The page is a view**: it follows the files, and nothing is claimed, moved, or signed from a browser.
- **The lane is the record**: told once which cards are its own and what each owes, and again after a
  `/tree` or a `/compact`. Steps stay out of it — they live in the owner's plan and `todo`.

## What you can do

| What you want | What to do |
|---|---|
| Read the board | `board read` — the open lanes, the card's owner, and what each card owes |
| Narrow the read | `board read lane: "plan"`, `mine: true`, or `query: "billing"`; `archived: true` opens the pile behind it |
| Jump to a card on the page | `/` or `Ctrl/Cmd+K` in the quick open — or the bar's line — then type, `↑`/`↓`, `Enter` |
| Read the lead's round | `board read round: true`, or `/team` |
| Read this session's seat | `board state` — the four lines of the lead's turn block unfitted: standing, owed, decide, more |
| Take or pass the seat | `/lead` reports it; `/lead take`, `/lead drop`, `/lead hand kate` move it, and only the person may displace a live holder (`/lead steal`); before `/team join`, every word but `drop` is refused |
| Join or leave the team | `/team join <label>`, `/team leave`; `/team kate` answers for one member |
| Put a feature on it | `board add title: "…" paths: ["src/billing"]` — a call, because `add` takes a title rather than a card id |
| Say what kind of work it is | `type` on `add` — `feature`, `bug`, `refactor`, `docs`, `test`, `chore`; `breaking: true` flags a user-facing change |
| Sweep finished work | `board archive` — every finished card nothing open waits on; `olderThan: "30d"` bounds it |
| Read the board, or open its page | `/board` prints the board as a screen — one heading per lane, one row per card; `/board open` serves the page |
| Sign a card | `/board sign 4` — the one signature the card's lane owes, typed at a keyboard |
| Hold a card | `/board hold 4 --why "waiting on legal"` — a person's brake: no session lifts it |
| Start the next session | `/board next`; `/board close` ends the page |

## Try it

```text
Put the billing webhook's order acceptance on the board, under src/billing.
```

The model calls `board({ action: "add", title: "…", paths: ["src/billing"] })` and the card comes back
as one line — `#1 backlog · Billing webhook accepts orders` — in `backlog`, the pool nobody holds, until
a session takes it.
[Work a board](../tutorials/first-board.md) takes card 1 from there: `card take 1`, then
a plan to contract it with.

## Reference

**The four verbs.** `read` (`lane`, `mine`, `query`, `round`, `archived`), `state` (nothing), `add`
(`title`, `paths`, `type`, `breaking`, `priority`, `note`), and `archive` (`olderThan`). A field a verb
does not read is refused rather than dropped, naming the verb that takes it; `add` is the only path onto
the board.

**The read.** A row per card with its id, kind, title, path hints, the state it owes somebody, and whose
it is with its age and history. A card's notes read as the Markdown they were typed as — paragraphs, and
a fence in one drawn as a fence — through the same walk the plan review draws its document with. A read that names no lane leaves `done` out and says how many it hid;
`round` answers the whole board after it as one line, and `archived` reads the pile the sweep made.

**The round.** `/team` prints who is here and what waits: one row per member with its name and holding
and the state on the row — `quiet 20m` after ten minutes and for how long, `gone 1h` once its process
stopped, `not listening` for a live peer whose mail waits, `not on the bus` for an owner no record
answers — then one blank row, then one line per queue, ids capped at eight with `+N more`, the history
as one count with one capped dropped-history line, and one line per owner whose record has stopped,
naming the cards and the verb that takes them back (`card release 1, 2 from kate`), folded at thirteen
with `… N lines more`. No headline — `/team <label>`
answers for one member, and the Team tab is that same round as a page: three columns that scroll as one.

**Joining and leaving.** `/team join <label>` names this session; a bare join draws the first free
`team.teammates` name, and `--take` replaces a live peer wearing one. One live record keeps a name — the
older start wins — so a session nobody named is drawn by the tail of its id and addresses nothing. A
join asks for `wake`, so a message, an ask or a sign starts an idle teammate's turn. `/team leave` drops
the record, its name and its claims, refusing while a card or the seat is yours and naming the door that
frees it (`card release 4`, `/lead drop`). A name an earlier release retired stays retired in
`<board>/team.json`.

**A debt that waits, and the mail nobody holds.** An ask nobody answers is a debt once an hour has passed (`ASK_BOUND_MS`), and the lead's line counts it — `1 overdue (2h)` — in place of the mail it arrived in; a `replyTo` naming its id or the key its asker minted settles it, and nothing is stored. ACTIVITY · WAITING draws only mail in an inbox a session record holds — a stopped session's row waits for the resume that can read it — and a copy whose record the bus pruned is one grey line under the queue naming `/sessions · Unheld`, where `x` ends it.

**Who gets the tools.** `board`, `card`, `git` and `session` go with the team: a session the bus holds a
record of is offered them the turn after a join lands, and loses them the turn after a leave. With no bus
loaded nothing is offered, and nothing else hides a tool: a card's lane is admission, not availability. A refusal names which way off the team — unjoined, ended, another pane's id, or no answer.

**The page.** A lane's width follows its work; five sit side by side and a lane of 24 folds, in the one
scroll box. `/`, `Ctrl/Cmd+K`, or the bar's own line opens a quick open over the cards — typing narrows the lanes and ranks the matches, `↑`/`↓` walk them, `Enter` opens the card with its lane and its fold opened first, and the query outlives the palette until `×` or a second `Esc` clears it. The Team tab raises what needs the seat — a contract nobody signed, a notice that never landed, a card whose owner is gone — each a two-line row saying its own reason, folded at five, and a row that owes a signature names the hand that answers it (`· a person` on a board whose pen is the keyboard, `· the seat` where the setting grants it); a session's card says how long — `quiet 9m`, `working 6m` — and how far behind: `2 overdue`, redrawn by the ticker. **The office is drawn even when it is empty**: with no lease the AGENTS column carries `no one holds the seat` and `unheld 12m` where the lead's card would be, because the queue beside it is that office's work; the row asks the lease's own term — the same rule the chip and `/lead` read — so a lapsed one is nobody's however recently it was held; a card ringed in the accent is a turn in progress — the mark a card a peer's write just moved wears, held for the whole turn rather than for the breath that one lasts — and the paper stays the card's presence, so a merely busy session never takes a tone. **A frame repaints what moved**: the card whose face changed is the only one redrawn, so a peer's write cannot take the selection, the hover or the keyboard a reader has on a neighbour, the lane rail is rebuilt only when its counts move, and the open card's record is filled only when that card's own facts did.

**The seat.** The lease lives in `<board>/seat.json` and lapses ten minutes after its holder stops
renewing. It carries no `steal` field — handing a model the word would hand it the pen. The seat and the
work are exclusive: it holds no card (a take is refused to a session holding one in `execute`, naming
it), because the session that approves a contract must not be the one that works it. The seat is a
licence and refuses nothing, so a lead runs the build it lands; `board.authority` decides whether that pen
is the lead's at all — on a `person` board only a keyboard spends it. The chip beside the mode draws the
record's own standing and asks it again every fifteen seconds, so a lapsed term reads `lead · lapsed 2m`
and not a bare `lead`; the tick draws, never renews. Each turn carries one `[LEAD MODE]` block of four
lines: the **standing**, **OWED** (what the seat alone can finish), **DECIDE** (each card parked on a
person), and **MORE**.

**The commands.** `/board` prints the board as a screen — a lane heading with its count, then a row per card: number, holder, owed, and a title clipped into what is left; a fold at twelve names `/board open` for the rest. `board read` is unchanged — the report a model reads — and `/board open` serves its page while `/board close` ends it; `/board sign <id>` writes the one signature the card owes — its contract in `plan`, its spot-check everywhere else; `hold <id> --why` parks a card no session may lift. A word refuses a flag it does not declare, and a word another door owns is answered with that door — `/board lead` with `/lead take`, `/board land` with `card land <id>`, `/board team` with `/team`; a retired flag is simply not there.

**Who signs.** A signature is the pen's judgement, and the pen has two hands: the keyboard, always, and —
where `board.authority` is `lead` — the seat (`/board sign <id>`, or `card sign <id>`). The `card` tool **presents**
the evidence (plan proof or run); a session cannot sign a card it holds, a card nobody presented is refused, and
the refusal names the missing hand. Where `board.waiver` is `lead` that pen also closes a card with no spot-check,
naming a reason the card keeps. A sign says who heard it: quiet, not listening, or not told. A contract re-recorded
under a sign keeps it as a record and stops it speaking — the digest decides — so the card reads
`approved: <name> · the wording changed` and counts as awaiting approval again, rather than printing a name the
gate would refuse.

**Where it lives.** `~/.pi/agent/repos/<repo-id>/board/` — a card per file under `cards/`, with
`archive/` and `ended/` beside it. A shared store is compared on every write, so it converges rather than
serializing — [two machines, one store](../multi-session.md#two-machines-one-store).

## Limits

- `done` is terminal and nothing prunes itself: `archive` takes a card nothing waits on, naming what it kept.
- `wip.plan` and `wip.execute` cap the two pulled lanes, and `wip.perOwner` caps what one session holds.
- The lead is the seat, not a name, and holds no card: outside the landing it publishes (which closes it), a
  lead owns three moves — park, resume one it parked, and close a signed card whose holder is gone.
- `/team leave` refuses while the seat is served, and a record that goes without a leave takes all four
  of `board`, `card`, `git` and `session` at the next turn — whose seat line carries the door with it.
- The round is a read: a peer's work moves through `card`'s verbs, the seat's through `card land`, and an
  offer is advice — a card offered to `*` stays offered indefinitely.
- Plan mode admits `board read`, `card show` and `state`; every write waits for the approval.

## Settings

| Key | Default | What it does |
|---|---|---|
| `wip.plan` | `3` | Cards a repository may hold in `plan` at once (1–20). |
| `wip.execute` | `5` | Cards a repository may hold in `execute` at once (1–20). |
| `team.teammates` | `["gavin","tom","jack","mike","sam"]` | Who is on the team: names a bare join draws from, at most 20. |

The limits live in `board` and the names in `team`, both edited by `/bytefly settings` ([configuration](../configuration.md#team--the-projects-own-team)); toggle either half off.

## Learn more

- [Your first board](../tutorials/first-board.md) — one feature through both gates.
- [`card`](card.md) — one card by id: its verbs, its lanes, and the two signatures.
- [Several sessions](../multi-session.md) — the round the cards, the bus, and the lead make together.
- [`session-bus`](session-bus.md) — the bus the signs travel on.
- [`plan`](plan.md) — the plan a contract points at.
