# card — one card, by the id every verb names

A card is one feature on the board: its lane, its owner, what it waits on, the contract it promises,
and the notes that explain it. `board` is the list and never names a card; `card` is one card, and
every one of its fifteen verbs takes an `id` — `4` or `#4`. That is the one rule the two tools share,
so a call with an id is this page and a call without one is [`board`](board.md)'s.


- **One card, one file**, and one lane at a time — `backlog`, `plan`, `execute`, `blocked`, `done` — with one
  transition between any two that are adjacent.
- **Two signatures**, never a session's own: `present` asks for the one the lane owes, and a person types
  `/board sign <id>`. Nothing else in this tool signs.
- **`paths` are the write boundary** while the card is in `execute`, and the bus claims them for the session
  that holds it.
- **A refused call writes nothing** and returns the card as it was, with the next step named.

## What you can do

| What you want | What to do |
|---|---|
| See one card | `card show 4` — lane, owner, contract, notes, and whether its plan file is still there |
| Take a card | `card take 4` — into `plan`, owned by this session, if the lane has room |
| Give it back | `card release 4` — to `backlog`; `from <owner>` takes back a stopped owner's |
| Fix what it says | `card edit 4 title … paths … type … priority … dependsOn …`; `[]` clears a list |
| Move it on | `card move 4 lane: "execute"` — one step from where it is; `backlog` is `release`'s |
| Record what it promises | `card contract 4 path <plan file> goal … acceptance … scopeOut … verify …` |
| Ask for the contract's signature | `card present 4` — the approval gate, then a person types `/board sign 4` |
| Block a card | `card move 4 lane: "blocked" blocker "dependency" blockedBy "waiting on the API owner"` |
| Answer a decision | `card decide 4 lane: "plan" why "keep the old schema"` — the pen records the ruling, and it lands as a note |
| Explain something | `card note 4 "why the retry is capped at three"` |
| Offer it to a peer | `card hand 4 to kate` — one session hears first, or `*` for every live one; nobody owns it until one claims it |
| Set it aside | `card shelve 4 note "waiting on the API owner" until "30d"`; `card unshelve 4` puts it back |
| Sign off finished work | `card present 4` runs the contract's command, a person signs, then `card move 4 lane: "done"` |
| Put a finished card away | `card archive 4` — never one an open card still waits on; nothing un-archives |
| Delete one | `card drop 4` — a `backlog` or a `done` card, or one you hold |
| Land a reviewed card | `card land 4` — from the seat, on the trunk |

## Try it

```text
Put the billing webhook's order acceptance on the board, under src/billing.
```

The model calls `board({ action: "add", … })` — the list's verb, because there is no id yet — and the
result carries `#1`. Then:

```text
Claim card 1 and design it before writing anything.
```

It calls `card({ action: "take", id: "1" })`, which puts the card in `plan` and names the next step: record the plan
with `card`, save it, then the contract that points at it. The card is yours until you release it, and `/board sign 1`
refuses until a plan file in this repository's store is named. [Work a board](../tutorials/first-board.md) walks the
rest: contract, approval, execute, review, done.

## Reference

**Verbs.** Fifteen, eight of them state changes beyond a note: `show` (read), `edit`, `take`, `release`, `move`, `decide`, `note`, `contract`, `present`, `hand`, `shelve`, `unshelve`, `archive`, `drop`, `land`. Every one reads `id` and its own fields; a field another verb reads is refused rather than dropped, so a `note` sent with `lane` says which verb takes it.

**Lanes and moves.** `backlog` is the pool nobody holds, `plan` is where the contract is written and approved, `execute` is where the work happens, `blocked` waits on a person, and `done` is closed. A `move` makes one step from where the card is: `plan`→`execute` or `blocked`, `execute`→`plan`, `blocked`, or `done`, `blocked`→`plan` or `execute`. Nothing moves *into* `backlog` — that is `release`’s word — and nothing moves out of `done`. `execute`
needs the four contract lines, the plan file in the store, the approval, and no unfinished `dependsOn`; `done`
needs the spot-check, a landing, the same plan, and is refused while a dependency is open. `blocked` requires a
`blocker` — `contract`, `dependency`, or `decision` — and a `blockedBy` sentence; the way out follows what the card
already has, so a card blocked from `execute` resumes there and one blocked from `plan` has to be planned again.
`execute` and `done` re-read the plan where the write lands and refuse a card whose plan is gone. The seat parks a card
it does not hold with `blocker "decision"`, and lifts it with `decide`: the pen answers, and the ruling is the record. A
card parked by somebody other than its holder resumes only for that session or the person, and one a person held (`/board
hold 4` at a keyboard) resumes for a person alone — autonomy decides around a human decision, never through it.

**Take, release, hand.** `take` pulls a card into `plan` only while the lane has room (`board.wip.plan`, 3 by default), and only while the bus holds a live record of this session; a run with no bus loaded takes as it always has, and a card a session holds counts against `board.wip.perOwner` (1). On a team, what follows the card is admission, not the tool list (#1173): a session holding no card in `execute` is offered every tool and refused the work, in a sentence naming `take` and the move to `execute`; under an `execute` card the work runs, bounded by the paths it claimed. `release` gives it back to `backlog` and
frees only the holder's own claims — a card another session takes out of `execute` keeps the old holder's claims
until that session stops. `from <owner>` is the reclaim: the holder itself, the seat from anyone, and a peer only
from an owner whose record says quiet or gone, with the card's previous state described in the notice it sends.
`hand` records the offer first and sends the message second, so a send that fails leaves the card offered and
the message owed — running it again is the retry, and `offeredTo` names the peer it was addressed to. `hand` needs
a team, since the message goes to a session name a peer resolves, and refuses `to` yourself (`take` is that act).

**The two gates.** `present` is one verb over two gates because the lane already knows which is open: in `plan` it presents the contract and its plan proof, and past `execute` it presents the finished run. The approval gate is a person
at the keyboard typing `/board sign <id>`; the review gate runs the contract's `verify` command first, in the tree
`root` names, and refuses the ask when the module or suite size gates are red or the command fails. A `root` that
names no directory — a branch name where the worktree's own does — is refused before anything starts, naming the path. A session may
not sign a card it holds — it releases it first — and the seat is the pen only where `board.authority` says
`lead`. A sign that the card has outgrown is re-made by presenting again; a sign a
card no longer owes is refused rather than silently kept.

**The write boundary.** While this session holds a card in `execute`, the card's `paths` bound `write`, `edit`, and
the shell, which is judged by lane rather than by path. A card in `plan`, `blocked`, or the pool refuses those
writes, naming `card move <id> lane: "execute"`; a session holding no card writes as it always did. An `edit` that
changes the paths of a card in `execute` claims what it added and releases what it removed, claiming first so a
conflict releases nothing. Past twelve hints the refusal asks for the directory they share, one prefix where five
files would have been, because the paths are a boundary before they are a list.

**Shelving, archiving, dropping.** `shelve` keeps the card in the pool but takes it out of offers and the
unassigned count until `until` (`30d`, `12h`, `90m`) or an `unshelve`; a claim puts it back too. `archive` is one
finished card, refused while another open card still records it as a dependency. `drop` is the delete: a `backlog`
or a `done` card, or one this session holds, refused while another card waits on it — and it is also the only way
to remove an archived card, since nothing un-archives.

**Landing.** `card land` is the seat's verb and refuses any other caller: it fetches, merges the reviewed branch with `--no-ff`, pushes, and tells the holder it is theirs to close, naming the sha `done` resolves against. Before the merge it records the tree it was handed on the card — `landing`, the reviewed commit and the branch it was read on — so a landing whose process dies after the push still closes by the merge the chain declares, with no `override`. Its subject is derived, never supplied — the extension the paths name, else the title's `scope:` prefix, else the
first path's area, else `board` — and the changelog bullet is the landing's: the same scope and the card's title,
under the heading its `type` earns. A card the window already names gets no second line: the landing writes nothing
and says `already stated`. A branch that edits `CHANGELOG.md` is refused while the tree carries the verb on disk — bar
a version cut's foot references and a link a move forced, the old path gone and the new one there. A tree carrying a
different verb (merged from a `main` that moved `lib/workflow/land*.ts`) carries the line itself: commit it before you
present, and after the presentation the tip does not move.
**Where it lives.** `~/.pi/agent/repos/<repo-id>/board/cards/<id>.json`, with `archive/` beside it. A card records
its plan by the **name** it holds in this repository's plan store, not this host's path, so two machines sharing a
store resolve it on either; a card holding an older absolute path still executes. A shared store is compared on
every write, so it converges rather than serializing ([two machines, one store](../multi-session.md#two-machines-one-store)).

## Limits

- `done` is terminal: a card finished by mistake is dropped and re-added at a new number. Nothing prunes itself.
- Ownership is a session id, not a lock. A card whose owner's record reads `gone` is pooled by the next start's
  sweep, whatever the card calls that owner; no record is not a session that stopped, and that waits for a person.
- A note, and an edit naming only `title`, `paths`, `priority`, or `dependsOn`, leave a sign speaking; a write that
  could change what the spot-check covered — a lane, a contract, a sign, an owner — stops it.
- The seat is not the pen, and the pen is not the holder's: a session signs only a card it does not hold, and only
  after that card's session presented it.
- A contract is one card's: a plan file another card already records is refused, naming that card, because a
  re-plan elsewhere would rewrite what a sign covers.
- `card land` refuses a process older than the rule on disk and a tree whose spot-check predates the branch's
  current tip; a restart and a second presentation are the two repairs.

## Settings

`board.wip` — `plan` (3), `execute` (5), `perOwner` (1), each clamped 1–20 — live in `bytefly.json`
([configuration](../configuration-reference.md#board--the-shared-feature-board)).
Toggle `board` in `/bytefly` to switch the tool off; a session on no team is offered neither it nor `card`.

## Learn more

- [Work a board](../tutorials/first-board.md) — one card through both signatures.
- [`board`](board.md) — the collection, the round, and the page.
- [`board`](board.md) — the `/team` round that names a stopped owner's card.
- [`session-bus`](session-bus.md) — the bus the offers and claims travel on.
- [`plan`](plan.md) — the plan a contract points at.
- [Troubleshooting](../troubleshooting.md) — when a gate refuses the session that holds the card.
