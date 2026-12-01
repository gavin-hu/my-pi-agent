# board — one shared feature board per repository

The board is one list of features for a repository, worked by every session on it. A card
carries what kind of work it is, its owner, its priority, what it waits on, the contract it
promises, and the notes that explain it — and two signatures are needed before it can ship.

<img src="../../assets/screens/board.png" alt="The board page: a toolbar with the repository's name, the live state, theme and keyboard controls; Board and Team tabs, a ten-cell done gauge and a filter; five lane columns with counts and fold controls; and note-shaped cards as tall as they draw, tinted by the lane they sit in and separated by space rather than rules, each carrying its number and kind, its title, its path hints, the state it owes somebody, and on its last line whose it is with its age and history" width="1280" height="480">

- **One board per repository**, one page: the first `/board` serves it, every other session opens it.
- **The page is a view**: it follows the files, and nothing is claimed, moved, or signed from a browser.
- **Two signatures**: a session presents a card with its evidence and a person signs at the keyboard — a contract before `execute`, the work before `done`.
- **The lane is the record**: told once which cards are its own and what each owes, and again after a `/tree` or a `/compact`.
- **Steps stay out of it** — they live in the owner's plan and `todo`.

## What you can do

| What you want | What to do |
|---|---|
| See the board | `/board` — Board and Team tabs, live; the line says which team this session is on, or names `/team join` when it is on none |
| Take the seat | `/lead` — takes the seat and joins the team, and a second call renews it; `/lead drop` gives it back and puts the roster back as the mode found it. It never displaces a live holder — `team seat take` with `steal`, or `hand`, moves the lease without the mode |
| Put a feature on it | `board({ action: "add", title, paths })` — a call, because `add` takes a title rather than a card id |
| Say what kind of work it is | `type` on `add` or `edit`: `feature`, `bug`, `refactor`, `docs`, `test`, or `chore` |
| Flag a breaking change | `breaking: true` on `add` or `edit`; `false` clears it |
| Take a card | `board claim 4` — into `plan`, owned by this session, and only while the bus holds a live record of it; `board reclaim 4` takes one back — the lead from anyone, a peer only once that owner's record says it stopped. The claims it took stay with the session that took them — the holder's own card leaving `execute`, an `edit` narrowing its `paths`, or the sweep ten minutes past its heartbeat frees them — and a release inside `execute` waits only for the next turn, so `paths: []` and the lane are the exits that last |
| Record what it promises | `board contract 4 path <plan file> goal … acceptance … scopeOut … verify …` — all four lines, and the `verify` command is required |
| Approve the contract | `board` action `approve` presents it with its plan proof, then a person types `/board sign 4` |
| Start the work | `board move 4 execute` |
| Block a card | `board move 4 blocked blocker decision blockedBy "waiting on the API owner"` |
| Set a card aside | `board shelve 4 note "waiting on the API owner" until 30d` — it stays in the pool, and `board unshelve 4`, or a claim, puts it back |
| Sign off finished work | `board` action `review` runs the contract's command and presents it, a person types `/board sign 4`, then `board move 4 done`; `/board next` starts the next session |
| Explain something | `board note 4 "why the retry is capped at three"` |
| Lend one session the pen | `/board lend 4 15m` — the session that presented signs `#4` once, until it lapses |
| Set finished work aside | the `board` action `archive`, from any session — never a card an open card still waits on |
| Read the round | `board list round: true`, or `/team` — owners, features, ready, unassigned, shelved, unplanned, awaiting approval, awaiting review, untold, blocked, unwritten, done, and `, N archivable` when a sweep has something to take |
| Read the seat's state whole | `board` action `state` — the four lines of the lead's turn block unfitted: the standing (holder, lease, grants), every id it owes, each parked card with its decision, and every peer with its mail |

## Try it

```text
Put the billing webhook's order acceptance on the board, under src/billing.
```

The model calls `board({ action: "add", … })` and then, when you say so, `board({ action: "claim", card: "1" })`.
Those are tool actions, not commands: `Reference` lists every `/board` word and who may run one. The claim names
the next step, and `/board sign 1` refuses until the contract names a plan file in this repository's store.

A card is as tall as it draws: the line above its last one says what decides what happens next — a dependency it waits on, one it has met, a gate it owes, or what a parked card waits on — and the row prints that gate in one word, `untold` for a sign nobody heard. A `round` read answers before the board: its collapsed line counts what
needs a signature, and the expanded block names those cards above the board, each section counted.

## Reference

**Lanes.** `backlog` is the pool nobody holds, `plan` is where the card is designed and its contract signed,
`execute` is where the work happens, `blocked` waits on a person, and `done` is closed. Each move follows the one
transition from where the card is; no lane is skipped.

**The page.** A lane's width follows its work; five sit side by side (below 1180px, via the picker) and a lane of 24 folds. The pane is the one scroll box: a lane is as tall as the board, its head riding its edge. The
Team tab raises what needs the seat: one list of the moves only it can finish — sign a contract nobody read, send a notice that never landed, free a card whose owner is gone, chase one nobody has written to — each a two-line row that says its own reason, folded at five. Under it, `The board · N open` counts the four lanes it draws: `blocked`, `execute`, `plan`, and `backlog`, whose cards appear while the pool is small and become one line and a door past twelve. The terminal's rollup keeps its own counts (`3 ready · 6 unassigned · 5 unplanned`), because it answers what the board holds rather than what the seat owes — and its block's line carries the counts a card waits on somebody for, in the words that line prints. `ready` is the pool card whose contract is signed and which nothing open waits on: nobody owes it a signature, so taking one is the whole handoff. An owner's line counts the cards it holds — `mike (0 cards, 55 done)` — and names that owner by the team's word, never the record's own label, so `/team`'s `N of M sessions live` stays the only line in the round that speaks about liveness. A session is named wherever the page prints one — a card's holder, its dialog's pill, a mail row's sender and recipient — by the name its own record carries, `kate`, or the tail of its id where nobody named it; that word is also what a peer sends to, so nothing hovers beside it.

**Actions.** One tool, shaped by action: `list`, `add`, `claim`, `release`, `reclaim`, `move`, `note`, `contract`, `approve`,
`review`, `edit`, `shelve`, `unshelve`, `archive`, `drop`, `land`. `claim` and `move` are refused while a lane is full; `claim` is refused while the bus
holds no live record of this session — the fact that decides whether the tool is offered at all — so it wrote nothing and names `/team join` or `/lead`, while a run with no bus claims it as it always has. `assign` is `team`'s verb under that rule, and one session holds one card in flight by default (`board.wip.perOwner`). `move` into `execute` or `done` re-reads the plan and refuses a
card whose plan is gone. An `execute` card claims the `paths` nobody else holds; `edit` claims added paths and releases removed
ones, claiming first so a conflict releases nothing. A contract names a `verify` command — the card's own suites, and then
the repository's gate, `bun run check`, [as the walkthrough writes one](../tutorials/first-board.md) — and `review` runs the module and suite size gates first, then the command, in the tree `root` names, refusing the sign when either gate is red; a tree that carries no commit past the base branch is refused before either gate starts, naming the tree and pointing at `root` for the card's worktree; a tree that keeps neither gate file skips them, and the sign records the skip so a reader can tell "they held" from "they were not there". The result then names the base branch when it has moved past that tree — `origin/main moved to 20fdf9c7: sync before the merge, or the sign names a tree the landing will not reproduce` — because the sign names a tree and the landing merges it into a base that may have moved since; it refuses nothing, since a lead may sign and land in one pass while the base is steady, which is the clean form.
`done` refuses a sign with no result or one older than the card's state, and resolves the landing: an older tree, a tip
declaring another card, or a squashed branch its subject names. A reviewed merge is its own landing
only while it is the tip; `done` records the merge, `landed: <sha>` names it, and `override` reads "by instruction".
A folded card names that merge in `landed`; the argument is checked at or below its spot-check, never above it. A close
with no landing resolved is refused as unchecked, while a spot-check that named no commit closes with nothing to prove. A card whose merge the chain declares but which records no spot-check is refused by name, and closes by `override` — including a merge committed before the card reached `execute`, the card a hand merge leaves behind.

**Commands.** `/board` serves or opens the page (`--team` opens it on the Team tab; `serve.autoOpen` off prints the URL) and says on the same line where this session stands with the team — `on the team as <name>, listening` once a join has landed, or `/team join` and `/lead` while it holds no record: opening a page joins nobody, so the line names the door instead of taking it, and a board with no session bus says nothing, being a work list before it is a team.
`/board sign <id>` writes the one signature the card owes — its contract in `plan`, its spot-check everywhere else, so the
card decides which gate — `lend <id> [15m]` lends that pen to the session that presented, `next` starts a new session at a boundary, and `stop` closes the page. The page is a view, so
nothing it opens or closes changes the seat — `/lead` is that door. A word refuses a flag it does not declare or a
word it does not take: `approve`, `review`, `delegate`, `status`, `archive` and `team` are the six it retired, and the sweep and the read are the `board` tool's.

**Who signs.** A signature is a person's judgement, so the doors are two hands: the `board` tool **presents** a card with
its evidence — the plan proof for an approval, the run for a spot-check — and `/board sign <id>`, typed at a keyboard,
writes the sign, and the lane decides which gate — a card back in `execute` after a re-execution is signed as *work*, and the line prints which, `#7 work signed by gavin`. A session's label is never a pen; `team.lead` (default `gavin`) is the name the record *keeps*, because it
is the one name a card file can give somebody with no session. A card nobody presented is refused, naming the call that
asks; a sign refuses one presented before the card moved. `/board lend <id> [15m]` lends the session that presented one
card's pen, once, until it lapses, and the sign it writes records `delegated`. The seat is unread here — `/lead` is the tool
list and the lease, not the pen — and the sign says who heard it: quiet, not listening, or not told, sent again if untold. The contract's own notice — the one saying a wording is ready to approve — is addressed to the lead's live record, else to the session holding the seat, whose holder is the id its lease records and the bus resolves; a `team.lead` that is a person's name and answers neither reaches nobody, which costs the one clause naming both and records no `told`.

**Lead mode.** `/lead` is the mode's one door, and it takes one verb: a bare word joins the team when the session has no record and takes the seat on the project's lead name, and a second call renews the lease rather than standing it down. `/lead drop` gives the seat back and puts the roster back as the mode found it — a session the mode recruited
leaves the team, and a teammate stays one, because the join the mode made is recorded on the branch. The mode never
takes the seat from a live holder; `team seat take` with `steal` is that door, and the holder is told. The membership is the bus's record and the seat is a lease in the board's store, `<board>/seat.json`, holding the holder's id and its times and no word at all — every line prints the name that id's record carries now, or the id's tail where no record answers, so a rename moves the word with no write, and a record with no id is debris whose only exit is `team seat take steal: true`; and
the bar draws `⚑ lead`. It lapses 30 minutes after its holder stops renewing — `steal: true` displaces a live
holder, who is told — and the page is a view, so opening, attaching or closing one changes no grant. The seat is re-applied at the session's start, so a `/reload`, a resume and a `/tree` hop all arrive with the branch's seat, its chip and its tool set, before the first turn. While it holds the seat it keeps a closed allow-list, decided by effect class (`lib/policy.ts`): the readers `read`, `grep`, `find`, `ls`, `read_doc`, `run_doctor`; the board's verbs (`board`, `team`, `session`, `plan`, `todo`, `goal`,
`question`, `subagent`); `web_search`, `web_fetch`, the `git` tool for read-only repository reads (`status`, `diff`, `log`, `show`, `blame`, `ls-tree`, `cat-file`, `rev-parse`, `merge-base`, `describe`) — anything outside that verb set is refused by its schema — and every other tool is refused by a sentence naming `/lead drop`. A tool's
own `readOnlyHint` does not admit it, so an MCP reader is refused while the seat is held. `subagent` stays read-only, `plan` keeps `write` and `steps`
while `enter` refuses, and each turn carries one `[LEAD MODE]` block of exactly four lines: the **standing** (`seat: gavin · 14m left · grants none, session, board`, and the charter — present, dispatch, ticket, and the code is a card's), **OWED** (only what the seat alone can finish, cheapest first — the unread count, `presented`, `approve`, `review`, `untold` — two ids a group and `+N` for the rest), **DECIDE** (each card parked on a person, with the decision it waits on, `+2 more` past two) and **MORE** (a count for every group the first three left out, the pool's count, and the two doors). Nothing on it is obtainable only from it: `board state` prints the same four sections unfitted — every id, every decision, every peer with its mail, the whole pool — so a clipped line costs a call rather than a fact. A read that raises refuses with the step it was in and the error it got — and one whose answer is a shape this build does not know refuses with a restart, because that is a session carrying half of one build and not a board with nothing on it — and points at `board list` for the cards: the store it names is one read, not a verdict on a board every other verb is reading. `board state` is a read, so plan mode admits it. A session holding the seat's lease lands a reviewed card with `board land` — the record `team seat take` writes, not the mode — and it refuses anyone else, so the seat stays on. Its subject is derived, never supplied: the one extension its paths name, unless the paths naming another extension or an area other than `lib` outnumber it (a tie stays with the extension); then the title's `scope:` prefix; then the area of the first path that names one — any top-level directory but `extensions`, or a root documentation file, while `extensions/…`, `package.json` and `CHANGELOG.md` name none; then `board`. `lib` is the one area that is not a surface — it is every shared helper's address, not something a reader opens — so a card the area rung would settle there names nothing at all and the landing refuses it, saying to retitle it `<surface>: …`; `docs` and `test` are surfaces and stand. So a card whose paths name two extensions and whose title carries no scope lands `merge(board)`; the surface belongs in the title (`session-bus: …`), which lands as that scope. The merge that follows tells the holder it is theirs to close, naming the sha `done` resolves against. The bullet is the landing's too: the same subject's scope and title and the card's id, filed under the heading its `type` earns, so a branch never edits `CHANGELOG.md` — one that does is refused before the merge, and the landed tree is the signed one plus that line, a version cut's foot references being the one edit a branch may make. Its proof refuses a merge whose changelog is anything else; in `test/suite-manifest.ts` it refuses a declaration unless the merge no longer carries the suite it named — a suite's removal deletes its declaration, while a declaration whose suite survives is a rewritten record.

**Where it lives.** `~/.pi/agent/repos/<repo-id>/board/` — a card per file under `cards/`, with `archive/` and `ended/` beside it. The archive holds more than one record shape: a file written before the lanes says `status` and no `lane`, and the reader maps that word (`todo` → `backlog`, `doing` → `execute`, `done` and `blocked` as themselves), so nothing is rewritten. A card records its plan by the **name** it holds in this repository's plan store, not this host's path, so two machines sharing a store resolve it on either — and a card holding an older absolute path still executes. A shared store is compared on every write, so it converges rather than serializing — [two machines, one store](../multi-session.md#two-machines-one-store). A plan file is one card's: a `contract` naming a name another card records is refused, naming that card, because the file is what a sign covers and a re-plan elsewhere would rewrite it.

## Limits

- `done` is terminal: a card finished by mistake is dropped and re-added at a new number. Nothing prunes itself: `archive` takes a card nothing waits on, and `--older-than 30d` bounds it, naming what it kept.
- The lead is a name, not an authority: any session can join it, and a lead holding a card can release it and claim it
  again. A lead holding no card may still move it `plan` → `execute`, or close a signed card whose holder the bus lost —
  a close, not a signature; every other verb is the holder's. A gate is a reading.
- Settle the contract and the tree before the sign: a write that could change what the spot-check covered — a lane, a contract, a sign, an owner — stops it speaking, while a note, and an edit naming only `title`, `paths`, `priority` or `dependsOn`, leave it speaking. A sign the card has outgrown is re-made by running the contract's command again — unless its work is already in the base, where no tree carries a commit past it: the refusal names that card's route too, `move <id> plan` then `move <id> execute`, which drops the sign and keeps the contract and its approval, and the close is an instruction with the reason. A branch is proved against `main` as cut, and the run records whether a base that moved merges into it clean: that answer is the reconciliation the landing's `--no-ff` merge would do anyway, so a clean one is signed and landed as it is — syncing after the sign is the one act that leaves no door — and only a conflicting one is synced first, before presenting again. `board land` keeps three copies of its own rule apart — the process's, the checkout's disk, and the tree the spot-check signed. It refuses a process older than the disk, naming `lib/workflow/land.ts` and the reader `lib/workflow/suite-declarations.ts`: `/new`, `/board next` and `/reload` all keep a `lib/` module another extension already loaded, so a restart is what fixes it. And it refuses a signed tree that carries a different verb, naming the exact changelog line to commit and the `###` section it belongs under — that commit is a new tip, so the same branch needs a second spot-check before it lands, and the restart is owed after rather than before.
- A contract's `verify` names the card's own suites, and then `bun run check` — the gate that proves the tree — because the spot-check
  runs the command and nothing else, so format, `tsc`, the size gates and the sweeps are otherwise a claim the holder ran by hand.
  A card that changes no code names `bun run check` alone, because it has no suite to lead with.
- The same failure appears when a card claims a sentence is tested: a green run that reddened nothing is not coverage, so the
  detail line's `waits on: #1` says nothing about the listing's `waits on #2, #3`, and a case that never failed is a rule nobody
  knows holds. Neither is a gate: a card lives outside this repository, so the sign is what reads them.
- Ownership is a session id, not a lock: a card in `execute` holds its `paths` as the bus's claims and as the tree's write boundary, and a lane change frees only the writer's. While the session's only card sits in `plan`, `blocked`, or the pool, `write`, `edit`, and every shell but a read-only git command are refused, naming `board move <id> execute` — or `board release <id>`, for work that is not the card's. The `paths` bound the two file tools, the shell is judged by lane and not by path, and a hint is a prefix for both readers: the gate refuses a write outside it, and the bus's claim covers what lies under it. So a card whose work grows widens them with `board edit <id> paths [...]` up to twelve, and past twelve names the directory its files share (`lib/workflow/`), one hint where five files would have been; the refusal names that door, which is how the file list keeps up with the work. A session holding no card writes as it always did, and a card a page moves mid-turn is read again by the next `board` call rather than by the write it interrupts. A card whose owner's record reads `gone` is pooled by the next start's sweep, whatever the card calls that owner: the sweep reads the id `holds` compares, never the name, so nothing on the board is re-owned by a name — a pruned record waits for a person, because no record is not a session that stopped. A sweep also keeps the spot-check it finds: holding the seat is not withdrawing a judgement, so only the signer's own reclaim takes a sign back.
- Plan mode is a card's own step, so the model's `plan` `enter` is refused while this session holds no
  card, naming `claim` (`board add` opens one) so the plan has a card to record it against; a session on
  a bus is offered `/team leave` beside it, and one the board's tool is withheld from is not gated at all.
  The person's `/plan` and Shift+Tab raise no tool call, so they stay their own doors.
- The two tools that run what they are told are judged by their action, the way the shell is judged by its grammar:
  `job start`/`send` and `watch add` need the card in `execute`; the listing and cleanup verbs are reads or writes the
  card does not own, so any lane takes them.
- The `board` tool goes with the team: `/team leave` refuses while the seat is served, and a record that goes without a leave takes the tool at the next turn — whose seat line carries the door with it, so losing the tool is a fact with a way back.
- The page asks the bus for a stamp every second — mail waiting, a peer's state, a turn starting — and sweeps every five for what no file announces; a page with no watch scans every second. The reader is the stream, not the tab: while one is open the tick reads, and with none it reads nothing at all — no stamp, no frame — and no timer waits for a closed tab to come back, so the session outlives its page.

## Settings

| Key | Default | What it does |
|---|---|---|
| `wip.plan` | `3` | Cards a repository may hold in `plan` at once (1–20). |
| `wip.execute` | `5` | Cards a repository may hold in `execute` at once (1–20). |
| `team.lead` | `"gavin"` | The team name whose signature the two gates take. A stated empty lead is no lead: only the person signs, and `/board` will not serve. |
| `team.teammates` | `["gavin","tom","jack","mike","sam"]` | Who is on the team: labels, at most 20 of them. A session the bus has not recorded takes the first free one as the name it writes, and one it gives nobody answers to its address instead; the footer draws a name only when it is one of these, so a stated empty list draws no chip. |

The limits live in `board` and the names in `team`, both edited by `/bytefly settings`
([configuration](../configuration-reference.md#team--the-projects-own-team)); toggle `board` to switch it off.

## Learn more

- [Your first board](../tutorials/first-board.md) — one feature through both gates.
- [Several sessions](../multi-session.md) — the round the cards, the bus, and the lead make together.
- [`team`](../extensions/team.md) — handing a card to a peer.
- [`session-bus`](../extensions/session-bus.md) — the bus the signs travel on.
- [`plan`](../extensions/plan.md) — the plan a contract points at.
- [Troubleshooting](../troubleshooting.md) — when a gate refuses the session that holds the card.
