# team — the round: who is here, what is on the board, what it says

> Ships in [`@gavin-hu/pi-bytefly-team`](../packages/pi-bytefly-team.md).

Every session on a repository works the same round, so the first question before a card is *who else is
holding one*, and the second is *what did somebody just say*. This extension is both: `/team` prints
who is here, `card` works the cards, `team` carries the mail, and `/lead` moves the seat that signs.
They were three extensions — `board`, `session-bus` and `team` — and are one, because a join is the precondition all three obey.

- **One round per repository**: membership, cards, mail, claims and the seat live in one directory, so
  the mail count, the ringed card and the footer chip cannot disagree.
- **A name is a record**: it lives on the session's own member file, so a `/resume` and a rename cannot
  make two answers to "what is this session called".
- **The round is a read**: a peer's work moves through `card`'s verbs, never through `/team`.

## What you can do

| What you want | What to do |
|---|---|
| Read the round | `/team` — one row per member with its name, what it holds, and the state on its row |
| Join the team | `/team join <label>`, or a bare `/team join` for the first free name in `team.names` |
| Replace a live peer's name | `/team join --take <label>`, which displaces the peer wearing it |
| Work a card | `card list` for the board, `card show <id>`, `card take <id>`, then the lane's verbs |
| Start a fresh session | `/next` — replaces the session once nothing of yours is open; a card in `plan` or `execute` refuses and names the release, a parked one does not, and `/new` starts a session without the check |
| Serve the round as a window | `/board open` serves one window at `/team`, on the session's own port; a second session attaches to the tab already open |
| Take or hand the seat | `/lead take`, `/lead drop`, `/lead hand <peer>` |
| See what needs the pen | `team state` — the seat's four sections, unfitted: what needs a decision, what is owed a sign or a landing, plus the interventions report (structural gates separately from agent escalations by reason and card) |
| Send a peer or role a message | `team send to <name> text …` — also `lead`, `reviewer` or `person` |
| Read your mail | `team read`, or `/mails` for the terminal board |
| Leave the team | `/team leave` — refused while a card or the seat is yours, naming the door that frees it |

## Try it

```text
Join the team as billing, then tell me who else is here.
```

The model asks the round for the name and answers with the join clause — `teammate · free: gavin, tom,
jack, mike, sam · 0 unread · /team leave to leave.` — and a second `/team` draws every member it can see.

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
that reached this session's inbox, the cards a pen owes, and the shared human queue; the seat reads
**NEEDS YOU**, every other **WAITING**, and any pane with `person` mail reads **NEEDS YOU** even when the
seat is vacant. A lane head counts its
cards and states what the lane owes — `· 2 to sign` for the pens, the pool's own split `· 2 ready ·
1 shelved`, `· 1 to sweep` on Done — and a lane holding claimed work ends with one line that judges it,
`stranded 2 · oldest 26h`, absent on a lane with nothing wrong. A card whose holder is inside a turn wears
a green ring before its name — the roster's live-dot green — and no idle, quiet or absent session, parked
or finished card, or card awaiting a signature draws one. Every head is drawn one way:
a rule under the word, its text on the lanes' own left edge. Who is here is the chrome's presence button — the count, with the names on its hover and in the sheet — and
it opens the **roster sheet**: the seat pinned first (drawn even when empty), a card ringed in the accent is
a turn in progress, what each session holds under its name, and the machines the bus has seen. **Mails** is
the bus's desk, in two columns: the **threads**, one row a card the mail is about, and the **thread** it
opened. The list is the index, drawn as the board draws that card — its number and kind, its title, what it
still owes, and its lane, holder, mail count and age — with the debts under `waiting on you` and the rest of
the bus under its own cap, both counting threads; the uncarded mail is a bucket of its own and says `no
record` when the card it names is gone. The page's one filter is what narrows it: `filter cards` in the bar
(or `/`, or Ctrl/Cmd+K, on either tab) narrows the threads by title, note, owner or `#id`, and a card the desk
holds no mail for is never a row. The pane reads the thread the list is on, and the list is never wider than
it: one card column, a second only past 1620, never a third. Every message is one row — its kind, both ends,
the debt alone, the text at the pane's own width, then, under the text, the files it named one path a line,
who else it reached and the command that answers it — and the doors a reader types close the thread (`team
read`, `card show`). No fact is said twice: the card is named once, and the recipient, the answered ask sit on the message's own row. The text takes the pane — no measure caps it, and the two
columns' widths are the desk's — and nothing of a message is printed beside the message it belongs to. A row says what the
message still owes — `owes an answer`, `owes a start`, `nobody to read` — and the list's foot names the mail
nobody holds and the door that ends it, `/mails · Unheld`. `j` and `k` walk the list, `h` and `l` move between
the columns, and the address is `?view=mails&card=<id>&id=<message>` (a `who` from before the session scope
retired is ignored, and the next selection deletes it); below three columns the cards are a strip over the
mails, at one column one pane at a time with `← mail` and `Esc` back to it, and the measure centred there
because a pane with the window to itself is a page rather than a column. The bar's meter is the round's record, so it is drawn on Works and not here. The tab lists and never writes: the
page answers `GET` and `HEAD`, and a post is refused before the token is read. The two tabs are two bodies in
one document, so a switch costs no request and moves nothing; the address names the tab, `/team?view=mails`,
and the older `?view=cards`/`?view=roster` still open their lanes and the sheet, so a link written last month
is not a 404. It is `/team` on the session's own port, a second session attaches to the tab already open, and
`/board` is not an address.

**The mail.** `team send` reaches one session by id or name, `*` for every live one, or a role word (`lead`, `reviewer`, `person`). Three role words resolve at send time: `lead` is the live seat holder, `reviewer` the eligible session other than the sender (idle first, oldest start, then id), and `person` the shared human queue; a label wearing a role word is reached by id, never by that label. A hit reports `lead → tom`; a vacant role parks in `role:<word>` (Unheld/Unaccounted) and reports `lead is vacant — parked in Unheld`; `person` writes the shared `human/` queue and reports `person → human queue (NEEDS YOU)`, shows under **NEEDS YOU** from any pane, and lists in `team status` (`Needs you (N)`, `Roles: lead → … · reviewer → … · person → human queue (NEEDS YOU)`). A send to `person` is an escalation and needs one of `authority`, `judgment`, `context` or `risk`; the reason and one line of why are recorded in the `escalations/` ledger under the message id, the reason shows on the NEEDS YOU row, and a send without a code writes no message. Any other address refuses `reason`. `team state` appends the interventions block: structural human gates as counts only (`structural gates: plan N · review N · land N`), then agent escalations grouped by reason with per-card counts.
`team read` prints `to lead → tom`, and `team discard <ids>` and the TTL sweep cover the queue. `read` pages the inbox and marks what it showed, `withdraw` takes back an ask nobody can answer, and `discard` ends a message the caller holds.
`team status` prints this session's standing — its name, its mail and its watch — and `join`, `leave`, `name`, `claim` and `unclaim` are the membership's verbs.
`join`, `name` and `leave` ask you to confirm, so a model cannot rename a session or take it off the round on its own word; `join` and `name` take a word `team.names` states; `/mails` is the terminal board over the same files: Mail, Here and Unheld, with `x`, `Enter` and `w` for the acts.
A message names the card it is about (`about #1607`) and the one it answers (`replyTo`), which is how a debt is settled without a store of its own.

**Debt dispatch.** Three debts find an idle session when they arise: an unowned **ready card** (in the pool, not parked, `dependsOn` satisfied), an **unanswered ask** (`ask` mail whose id or key no reply names), and an **owed review** (an execution with a live review request and no speaking spot-check). Dispatch is event-driven — after a successful card write, after a successful send, and on a session's own start or settle — with no daemon, spawned process or timer polling. Each new debt wakes ONE deterministically chosen eligible idle session: a live row with no `turnAt` and an armed `wake` watch, ordered by `startedAt ?? lastSeen` then id. A ready card never wakes the live seat holder or a session holding an open card; a review never wakes the card's holder; a direct ask records its live recipient's inbox path without a second notice; a parked `role:reviewer` ask is re-filed into the chosen reviewer's inbox under its original id/key/sender, and a parked `role:lead` ask goes to the live seat holder. One wake is recorded per debt lifetime in `<team>/dispatch.json`, so a busy session is not woken twice for the same debt and the pass is a no-op when no debt exists. When no eligible session exists, the debt goes explicitly to the person's **NEEDS YOU** human queue (kind `event`, escalation reason `context`) and that message is discarded when the debt resolves. If that discard fails or a pass crashes, the leftover `dispatch:` file is hidden from the band once its key or `humanId` leaves the ledger; manual person mail always shows, the file stays until the TTL sweep, and `team discard <ids>` ends it (the board page itself is read-only). `team state` prints a `DISPATCH:` section and the page snapshot carries the same active entries in `dispatch`, so state and the board view agree. The ledger is written under the board lock and the `[LEAD MODE]` prompt line is unchanged.

**The seat.** One session at a time holds the lease in `<board>/seat.json`; the seat holds no card in either direction — a session with any open card cannot `/lead take` (`card release <id>` frees it), and a seated session cannot claim or take a card (`/lead drop` gives the seat back). `/new` keeps the seat through the pane's stable row id, with no branch state.
`/lead take` takes or renews it, `drop` gives it back, `steal` displaces a live holder who is told, and `hand <peer>` passes it on.
Nothing seats a session automatically when the seat is vacant or lapsed: it moves only by hand — `/lead take`, `/lead hand <peer>`, or `/lead steal`. The turn line states the board's real pen authority instead: on a `person` board it names the pen as a person (`/board sign <id>`, `/board land <id>`) and `/lead take` holding the seat; on a `lead` board it names the pen as the seat's, vacant, so nothing can be signed, landed or stopped until `/lead take`.
On a `team.pen.authority: lead` board the seat also holds the pen for signs and decisions; a landing is the keyboard's too — `/board land <id>`. On a `team.pen.authority: person` board the person answers the pen at the keyboard with `/board sign <id>` and `/board land <id>` whether or not the seat is held. A person's brake on a card is `/board hold <id> --why <sentence>`, and only the person lifts it again with `/board lift <id> [--why <sentence>]` — a session's release or reclaim refuses the hold instead of clearing it, while an ordinary session park keeps its resume. A card's contract may tighten its own authority under the board's ceiling.
A plain review may also be answered by an independent live session other than the card's holder as `reviewer` (`card sign <id>`, recorded `authority: reviewer`), apart from the pen — `team.pen.authority` and contract `authority` govern the pen only, and approval and land stay the pen's.
A landing takes minutes, so both land doors — `/board land <id>` and `card land <id>` — state the phase they are in rather than steps they have not reached, on one chat status line updated in place: `board: landing #1768 — merge 9s`, then `done` or `stopped`. A refused card paints nothing — one line, and the why. A branch its worktree still holds is left alone with the repair named: `worktree enter <path>`, then `worktree exit remove: true`.

**Joining and leaving.** A join asks for `wake`, so a message, an ask or a sign starts an idle teammate's
turn, and opens `card`, `team` and `git` to this session. On a loaded bus `card` and `team` are hidden
from the model until the join lands — there is no `[BOARD]` line and no turn-start board side effect
before it; a stale call is still refused with the door — and a leave or lapse withdraws them at the
next run boundary. With no bus loaded the board is solo and keeps `card`; `team` never activates.
Membership doors (`/team join`, `/team leave`, and the `/team` question) work off-team; once the
tools are active, the tool's `join` draws from `team.names` and asks first: an unstated name is refused
with the list, nothing is written when you say no, and a turn with nobody to ask names `/team join`.
The `name` verb is that door's rename half, under the same two rules; a typed `/team join <label>` is
a person's own word, so it neither asks nor is held to the list. The tool's `leave` asks first too —
no UI names `/team leave` — and any leave drops the record, its name and its claims, refusing while a
card or the seat is yours.

**One store.** The round keeps `~/.pi/agent/repos/<repo-id>/team/` — `cards/` and its two piles, the id counter, `seat.json`, `members/`, `mail/`, `human/`, `escalations/`, `dispatch.json`, `claims/`, `hosts/` — with one write lock in
`~/.pi/agent/presence/<repo-id>/`. A store an older release filed at `board/`, `session-bus/` or the flat spelling is carried in on the first read, without a manual step.

## Limits

- **A git repository is the ground.** Outside one every door of the round — `/team`, `card`, `/board`, `/lead`, `/mails`, `/next` — refuses with one sentence naming `git init`, the `card` and `team` tools stay out of the model's list, and no store, page or mail starts. `plan`, `todo` and `goal` still work there; a solo board is still inside a git repository. Inside a repository with no commit yet, `card take` adds a tree line naming `git commit`; in the main checkout it names `worktree enter`, before review or landing has to refuse the tree. With `team.worktree.required` on, that line becomes a gate: `card take` and an owned card's `resume` refuse there, and the write gate refuses judged work while holding an `execute` card outside a linked worktree (reads, exempt tools and a read-only subagent still run). Joining the team — `/team join` or the `team` tool's `join` — in a repository with no commit yet or on a detached HEAD adds the same tree note (`git commit` first, or check out a branch).
- The round reads the cards and nothing more: `/team` cannot move one, take the seat, or land anything.
- A name belongs to a live record. Nothing renames a peer, and no session can take a name another live record holds without `--take`.
- `/team leave` refuses while a card in your hand is open or the seat is yours — a leave that stranded either would be two refusals away from a session nobody can reach.
- The switch is the whole round: `PI_DISABLED_EXTENSIONS=team` takes the cards and the mail with it. A build that names an older switch still closes the half it always closed.
- A pane older than a landing that moved a module it imports keeps answering. Every mail action prunes before it fetches, and a prune whose sweep module left the tree is skipped rather than made the door's failure; a read that really lost a module it needs says `/reload`, not the bare specifier (#1728).

## Settings

| Key | Default | What it does |
|---|---|---|
| `team.names` | `["gavin","tom","jack","mike","sam"]` | Who is on the team: the names a bare join draws from and the only ones the `team` tool's `join` may take, at most 20. |
| `team.wip`, `team.pen`, `team.contract`, `team.land`, `team.mail`, `team.worktree` | see [configuration](../configuration.md#team--the-rounds-settings) | Lane limits, who answers the pen, delegated check defaults, the repository gate, mail retention, and whether cards need a linked worktree. |

The round reads `bytefly.json`'s one `team` section, edited by `/bytefly settings` ([configuration](../configuration.md#team--the-rounds-settings)); the round's own switch is `PI_DISABLED_EXTENSIONS=team`.

## Learn more

- [`card`](card.md) and [Several sessions](../multi-session.md) — the verbs a card carries and the round they run on.
