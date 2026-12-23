# card — the board, and one card by the id most verbs name

> Ships in [`@gavin-hu/pi-bytefly-team`](../packages/pi-bytefly-team.md).

A card is one feature on the round: its lane, its owner, what it waits on, the contract it promises and the
notes that explain it. `card` is both tools the work needs since #1607: `list`, `add` and `sweep` name no
card, and the other fifteen take an `id` — a call with an id is a card's verb, one without is the collection's.

- **One card, one file**, and one lane at a time — `backlog`, `plan`, `execute`, `blocked`, `done` — with one
  transition between any two that are adjacent.
- **Two signatures**, never a session's own: `present` asks for the one the lane owes, and the pen —
  the person at the keyboard or the seat on a `lead` board — answers it; a plain review also admits an independent session as `reviewer`.
- **`paths` are the write boundary** in `execute`, and the bus claims them for the session holding it; a card
  naming none is refused every write — a sibling's boundary is no licence — until `card edit` names them.
- **A refused call writes nothing** and returns the card as it was, with the next step named.

## What you can do

| What you want | What to do |
|---|---|
| See one card | `card show 4` — lane, owner, contract, notes, and whether its plan file is still there |
| Take a card | `card take 4` — into the lane its facts derive (`plan`, or `execute` with a speaking approval), owned by this session, if the lane has room |
| Give it back | `card release 4` — to `backlog`; `from <owner>` takes back a stopped owner's |
| Fix what it says | `card edit 4 title … paths … type … priority … dependsOn …`; `[]` clears a list and `type ""` clears the kind |
| Move it on | `card resume 4` opens the lane its facts allow — off a park or the shelf; an approval derives `execute`, then `card present 4` asks the spot-check and only the seat lands it (`/board land 4` at a keyboard) |
| Record what it promises | `card contract 4 path <plan file> goal … acceptance … scopeOut … verify …` |
| Ask for the contract's signature | `card present 4` — the approval gate, then the pen signs (`/board sign 4`, or `card sign 4` on a `lead` board) |
| Park a card | `card park 4 why "waiting on the API owner" [reason judgment] [until "30d"]` — `why` is required, and `reason` is required when the park escalates to the person (`authority`, `judgment`, `context` or `risk`) |
| Answer a park | `card resume 4 why "keep the old schema"` — the ruling lands as a note |
| Explain something | `card note 4 "why the retry is capped at three"` |
| Offer it to a peer | `card hand 4 to kate` — one session hears first, or `*` for every live one; nobody owns it until one claims it |
| Re-sign after the trunk moved | `card resign 4` — drops only the spot-check, keeping the contract and its approval |
| Sign off finished work | `card present 4` runs the contract's command, the pen or an independent reviewer signs (`card sign 4`, recorded `authority: reviewer`), and only the seat lands it (`card land 4`, or `/board land 4` at a keyboard) |
| Put a finished card away | `card sweep 4` — one card, or every one `olderThan` clears; never one an open card still waits on, and nothing un-archives |
| Delete one | `card drop 4` — a `backlog` or a `done` card, or one you hold |
| Land a reviewed card | `/board land 4` at a keyboard, or `card land 4` from the seat |

## Try it

```text
Put the billing webhook's order acceptance on the board, under src/billing.
```

The model calls `card({ action: "add", … })` — the collection's verb, because there is no id yet — and the
result carries `#1`. Then:

```text
Claim card 1 and design it before writing anything.
```

It calls `card({ action: "take", id: "1" })`, which puts the card in `plan` and names the next step: write the plan
with `plan` action `write`, approve it with `plan` action `present` (the plan's review, not `card present`), then record the contract that points at the approved plan — while a card carrying a speaking approval enters `execute` and names `card present` for the spot-check instead. `contract` refuses a plan whose ledger is unsigned, closed or unreadable, and a card whose plan is already approved accepts it. The card is yours until you release it, and `/board sign 1`
refuses until a plan file in this repository's store is named. [Work a board](../tutorials/first-board.md) walks the
rest: contract, approval, execute, review, done.

## Reference

**Verbs.** Fifteen, and every one reads `id` and its own fields: `show` (read), `edit`, `take`, `release`, `resume`, `park`, `note`, `contract`, `present`, `sign`, `resign`, `close`, `hand`, `drop`, `land` — plus the collection's three, which name no card but `sweep`'s. A field another verb reads is refused rather than dropped, so a `note` sent with `why` says which verb takes it.

**Lanes and moves.** `backlog` is the pool nobody holds, `plan` is where the contract is written and approved, `execute` is where the work happens, `blocked` waits on a person or a decision, and `done` is closed. A lane is computed from the card's facts, never stored: a merge closes it, a park on an owned card blocks it, an approval that still covers the wording and the plan's text opens `execute`, an owned card is being planned, and nobody's card is in the pool. So `resume` opens the lane the facts allow — off a park or off the shelf — and an approval derives `execute`; `present` asks the spot-check, the pen signs, and only the seat lands it (`/board land` at a keyboard), which closes it. `close` ends a card in `execute`, recording the merge; re-planning an executing card is `contract`, which keeps the approval as a record and stops it speaking — the digest decides. `card close` ends a card; `/board close` at the keyboard closes the page, and `land` merges and closes in one act. `execute` needs the four contract lines, the plan file in the store, the approval, and no unfinished `dependsOn`; `done`
needs the spot-check, a landing and the same plan, and is refused while a dependency is open. `park` records one
`why` — there is no kind — and `resume` clears it: the lane the card returns to is the one its facts derive, so a
card parked out of `execute` returns there and one parked out of `plan` has to be planned again. `execute` and
`done` re-read the plan where the write lands and refuse a card whose plan is gone. A card parked by somebody other
than its holder is lifted only for that session or the person, and one a person held (`/board hold 4` at a keyboard)
is lifted for a person alone, through `/board lift 4 [--why "keep the old schema"]` — a session's `release` and `reclaim` refuse it rather than clearing the brake, because autonomy decides around a human decision, never through it.

**Take, release, hand.** `take` pulls a card into the lane its facts derive — `plan` normally, or `execute` when it still carries a speaking approval (a released or reclaimed card), with that lane's limit (`team.wip.plan`, 3 by default; `team.wip.execute`, 5) and the execute gates checked — and only while the bus holds a live record of this session; a run with no bus loaded takes as it always has, and a card a session holds counts against `team.wip.perOwner` (1). Membership decides whether `card` and `team` are in the model's list (#1869): on a loaded bus they stay hidden until `/team join <label>`, while a solo board with no bus loaded keeps `card`. Once a session is on the team, what follows the card is admission, not the tool list (#1173): a session holding no card in `execute` has the tools and is refused the work, in a sentence naming `take`, `contract` and `present`, whose approval opens `execute`; under an `execute` card the work runs, bounded by the paths it claimed. A call that still arrives while the tool is hidden — in flight across a leave — is refused in the join door's words. `release` gives it back to `backlog` and
frees only the holder's own claims. A claim dies with the card that earned it: at each turn start a session
releases every claim it holds that no card of its own still works in, so a card dropped, archived, handed,
reclaimed or landed by another pane frees its paths then — not when the session stops. `from <owner>` is the reclaim: the holder itself, the seat from anyone, and a peer only
from an owner whose record says quiet or gone, with the card's previous state described in the notice it sends.
`hand` records the offer first and sends the message second, so a send that fails leaves the card offered and
the message owed — running it again is the retry, and `offeredTo` names the peer it was addressed to. An offer checks the same gates a claim would, so it cannot advertise a card a claim would refuse. An offer is
answered and never withdrawn: no verb takes one back, so it stays on the card (`offered: <age>, and nobody took it`) until a claim takes the card or a park or drop ends it; repeating `hand` refreshes it or names another peer. `hand` needs a team, since the message goes to a session name a peer resolves, and refuses `to` yourself (`take` is that act).

**The two gates.** `present` is one verb over two gates because the lane already knows which is open: in `plan` it presents the contract and its plan proof, and past `execute` it presents the finished run. The approval gate is the pen's, and every gate names the hand that answers it by one rule (`penHand`): `a person` signs at the keyboard (`/board sign <id>`), `the seat` signs as `card sign <id>` when `team.pen.authority` is `lead` and this session holds the seat, and `no seat held` names `/lead take` at a keyboard or `/board sign <id>` — so a session-only repository stops in `plan` with the keyboard as the stated remedy rather than a dead end. One rule and its three hand words reach the refusal, the missing line, `present`'s next line, the sign notice and the page's rows (`HAND_WORDS`). A plain review is also open to an independent live session other than the holder, with an id: it signs `card sign <id>` and the record says `authority: reviewer`, apart from the pen — a board's `team.pen.authority` and a contract's `authority` govern the pen only. The review gate runs the contract's `verify` command first, in the tree
`root` names, and refuses the ask when the module or suite size gates are red, the command fails, or the tree holds
uncommitted work, which it names by path: the gate you sign must be the tree that lands (#1320). `verify` is the card's own check, so it names the suites that card touches: the repository's merge gate — `bun run check` in this pack — belongs to `land`, which runs it on the merged tree, so a contract that repeats it pays that sweep twice per card. A `root` that
names no directory — a branch name where the worktree's own does — is refused before anything starts, naming the path. A session may
not sign a card it holds — it releases it first. `sign` runs nothing: the run it signs is the
presentation's. A sign that the card has outgrown is re-made by presenting again; a sign a
card no longer owes is refused rather than silently kept. A spot-check is always required to close a card; no
setting, contract or flag waives it.

**The write boundary.** While this session holds a card in `execute`, the card's `paths` bound `write`, `edit`, and
the shell, which is judged by lane rather than by path. A card in `plan`, `blocked`, or the pool refuses those
writes, naming the route (`plan` action `write`, `plan` action `present`, `contract` and `card present`, whose approval opens `execute`) or `card resume <id>` to lift a park; a session holding no card writes as it always did. An `edit` that
changes the paths of a card in `execute` claims what it added and releases what it removed, claiming first so a
conflict releases nothing. Past twelve hints the refusal asks for the directory they share, one prefix where five
files would have been, because the paths are a boundary before they are a list.

**Parking, archiving, dropping.** `park` keeps a card in the pool but takes it out of offers and the unassigned count until `until` (`30d`, `12h`, `90m`) or a `resume`; a claim puts it back too, and a pool shelf takes no `reason`.
On an owned card it moves the card to `blocked`, leaving the spot-check alone (`resign` drops it). A session's park on a card whose effective pen authority is `person` (or the seat's on a `lead` card, its refusal to decide) is an escalation: it needs `authority`, `judgment`, `context` or `risk`, marks the park and writes one `escalations/` ledger entry, refused without a code.
A worker's park on a lead board waits for the lead and takes no code; a person's own park is the brake and refuses one.
`sweep` is one finished card (`id`) or every one a bound clears, each refused while another open card still records it as a
dependency. `drop` is the delete: a `backlog` or a `done` card, or one this session holds, refused while another
card waits on it — and it is also the only way to remove an archived card, since nothing un-archives.

**Landing.** A landing is the pen's, and it has two doors and no third: the keyboard's `/board land <id>`, which publishes a signature the person already made, and the seat's `card land <id>`. Neither is the card's own holder, and that refusal hands the holder to the seat by name — the signed card, the seat's word, both doors, and this session cannot land its own card — so the one route out of a dead end is stated where the worker stands; the card's row reads `spot-checked by <by> — ready to land` and the seat's `OWED:` line counts the debt, one predicate behind all three (#1749). Either way it merges the reviewed branch with `--no-ff` in an arena of its own, named by the attempt so two landings in one repository never delete each other's tree, refuses a branch that does not contain the trunk's tip, since the merge it would make joins two trees and only the branch's was read (#1658: the sentence names the merge to make, `bun run check` on it, and `card resign` with `card present` so the seat signs the merged tree), proves the merge carries the signed tree, publishes it, and only then closes the card. It has two trunk modes, chosen by `team.land.mode`: `auto` (the default) uses remote when an `origin` remote exists and local otherwise; `remote` fetches `origin`, cuts the arena from `origin/main` and refuses without an origin; `local` needs no remote, cuts the arena from local `main`, and advances it with a compare-and-swap `git update-ref refs/heads/main <merge> <base>` — or, when a worktree has `main` checked out, refuses a dirty or moved tree and otherwise `git merge --ff-only <merge>` there. In remote mode the publication keeps its lease (`git push --force-with-lease=main:<the fetched tip> origin HEAD:main`), so a remote that moved or rewound rejects the push and leaves the branch and the remote as they were; in local mode a trunk that moved rejects the swap and leaves the local branch as it was. The lease is kept by the door that spends it: a seat whose term lapsed while the review ran still names this holder, so the landing renews it before the merge rather than refusing the signature it was spent on — one write, best effort, and the push's fence is still the guard against a peer's take (#1750). It runs from any tree — a worktree or the checkout — because the merge never touches the session's checkout; a remote that moved or rewound rejects the push and leaves the branch and the remote as they were. The merge subject is part of the review: `present` prints it, the sign records it, and `land` refuses a subject the card has outgrown. So is the tree: the sign records the commit's tree as well as its sha, and `land` refuses a sign whose tree is not the tree of the commit it carries, naming both (#1320). Before the push it records the tree and the words it was handed on the card — `landing`, the reviewed commit, the branch it was read on, and the subject — so a refusal anywhere before that shared mutation writes nothing at all, and a crash after the push is closed by a retry that finds the merge the chain declares, with no arena, no second merge and no second push; a card that would merge nothing is refused rather than closed on the base. The answer is a record and not a toast: `/board land` prints the door's whole answer in the transcript as a `landed` message — merge, proof, any `/reload` clause, published ref, branch, close and the claims the close freed — where a repaint cannot replace it and `/resume` still reads it, and answers the terminal with the glance `board: #4 landed — merge <sha8>`; the line that says it began names only the steps the door runs, `arena, merge, proof, publish`, since the gate ran at `present`, on the tree the sign recorded. What the answer adds after the proof is what the merge took: a landing that deletes or moves a module leaves every pane older than it holding a specifier the tree no longer has, so it names those paths — up to five, then a count — and the one word that repairs each pane, `/reload` (#1728). Its subject is derived, never supplied — the extension the paths name (a hint that is that extension's own directory is the surface, not one vote among them), else the title's `scope:` prefix, else the first path's area, else `board`; a card whose paths name more than one extension and whose title names no `scope:` is refused, since its subject would be whichever path came first — and it writes no changelog: a release derives `[Unreleased]` from the cards the range landed, joining `landing`'s sha to the merge that carried it.
**Where it lives.** `~/.pi/agent/repos/<repo-id>/board/cards/<id>.json`, with `archive/` beside it. A card records
its plan by the **name** it holds in this repository's plan store, not this host's path, so two machines sharing a
store resolve it on either; a card holding an older absolute path still executes. A shared store is compared on
every write, so it converges rather than serializing ([two machines, one store](../multi-session.md#two-machines-one-store)).

## Limits

- **A git repository is the ground.** Outside one `card` is withdrawn, every card verb refuses with the round's sentence naming `git init`, and no store or page opens; `plan`, `todo` and `goal` still work there.
- **`team.worktree.required` gates the tree.** With it on, `take` and an owned card's `resume` refuse in the main checkout or an unborn repository, naming `worktree enter <name>` (or `git commit` first), and the write gate refuses judged work while a card is held in `execute` outside a linked worktree; reads, exempt tools and a read-only subagent still run. Off by default.
- `done` is terminal: a card finished by mistake is dropped and re-added at a new number. Nothing prunes itself.
- Ownership is a session id, not a lock. A card whose owner's record reads `gone` is pooled by the next start's
  sweep, whatever the card calls that owner; no record is not a session that stopped, and that waits for a person.
- A note, or an edit that leaves the merge subject alone, keeps a sign speaking; an edit that derives another subject
  drops the spot-check and any presented ask in the same write and says so — as a contract, a sign, a release or a `resign` does; a park does not.
- The seat is not the pen, and the pen is not the holder's: a session signs only a card it does not hold, and only
  after that card's session presented it.
- A contract is one card's: a plan file another card already records is refused, naming that card, because a
  re-plan elsewhere would rewrite what a sign covers.
- `card land` refuses a branch whose tip moved past the spot-check, a branch that does not contain the fetched trunk's tip,
  a merge subject the card has outgrown, a sign whose
  tree the commit does not carry, a seat that moved before the push, and a merge that carries nothing; a second
  presentation, a re-take of the seat, `/board land <id>` at the keyboard, a close, and a refusal for a signed card the caller holds — which names the seat that must land it instead (#1749) — are the repairs. The verb is read from disk per call, so a merged
  landing file needs no restart.

## Settings

`team.wip` — `plan` (3), `execute` (5), `perOwner` (1), each clamped 1–20 — lives under `team`, beside
`team.pen.authority`, `team.land.gate` and `team.land.mode` ([configuration](../configuration.md#team--the-rounds-settings)).
A contract may record four delegation fields — `authority`, `deps`, `tests` and `paths`: authority clamps under the board's ceiling, the three check rules are `open`, `lead` or `closed`, and all four show in `card show` and the card dialog.
Toggle `team` in `/bytefly` to close the round — the cards, the mail and the page are one entry since #1607, so `board` and `session-bus` are one-release aliases that still close the half each one owned. With no bus loaded the cards are the solo work list they have always been and `card` stays active inside a git repository; with the bus loaded and no team, `card` and `team` are inactive until `/team join <label>`, and no turn-start line or board side effect runs before the join (a stale call is refused with the join door). Outside a git repository both tools are withdrawn on either build.

## Learn more

- [Work a board](../tutorials/first-board.md) — one card through both signatures.
- [`team`](team.md) — the round, its window and its mail.
- [`plan`](plan.md) — the plan a contract points at.
- [Troubleshooting](../troubleshooting.md) — when a gate refuses the session that holds the card.
