---
name: board-triage
description: "Turn a board's open cards into a prioritized wave plan: fold duplicates by root cause, group cards by area, place a refactor before the bugs it moves, surface the cards waiting on your decision, and name the first wave with its evidence. Use when a backlog has many bugs or refactors and the next move is unclear, or when asked to triage the board, plan a wave, or say what to work on first; discovery is read-only and writes nothing."
---

# Triage the board into waves

Goal: a short, prioritized plan for a board with more open cards than one session should
start at once — duplicates folded, cards grouped by the area they touch, a refactor placed
before the bugs it moves, what is already in flight and which slot it holds, the cards that
need a person named, and the first wave with the evidence for each row. This is a triage:
nothing is claimed, moved, signed, or dropped until the user picks an action.

The project's own rules win over anything here. Read `AGENTS.md`, `CONTRIBUTING.md`, and the
board page before the first row: a project that states its own limits, gates, or commit
rules is not overridden by a default in this skill.

`next` answers what to do next from the conversation; `review` checks a change before it
lands. This skill is the board-wide sequencing between them: given many open cards, which
order, and what the first wave is.

## Start here

```text
card({ action: "list", round: true })    # the census: lanes, owners, the tallies, and the cards in each
team({ action: "state" })                # when joined: the seat's own lines: standing, owed, decide, more
```

The tallies are the census: a card's class comes from the one it is counted in, never from its
title, and [references/rules.md](./references/rules.md) says what each class costs to argue
with. In a joined session, `state` answers the other half — which card waits on a person, and who
owes it; a solo board has no seat and reads the census alone.

Neither answers the limits. Those are `team.wip` in `bytefly.json`: `plan`, `execute` and
`perOwner`, each clamped 1..20, the project's file under `.pi/` over the global one. Read them,
quote the numbers the report used, and fall back on **plan 3, execute 5, one card per session**
only where the file states none.

Two reads are out of bounds: never read the card store's own file, and never run the project's
full check. The tree is readable, and a row claiming a root cause or a fix owes it — bounded
per candidate to the two cards and the one symbol, error string, or test they name.

A request after `/skill:board-triage` is the scope: a lane (`backlog`), a path or area
(`@extensions/board`), a card id, or a question. With no request, triage the whole open
board. `card({ action: "show", id: "24" })` is the per-card read; use it for the
first-wave and duplicate candidates, not for every row.

Every call this skill names is one of the tools' own verbs — `card`: `list`, `add`, `sweep`, `show`,
`edit`, `take`, `release`, `resume`, `park`, `note`, `contract`, `present`, `sign`, `resign`, `close`,
`hand`, `drop`, `land`. A card changes lane only
through `card resume <id>` — off a park, off the shelf, or from `plan` to `execute` once its contract
is approved — or `card close <id>` to `done` once its work is spot-checked; `card park <id> why:
"<question>"` is answered by `card resume <id>`. A card's `lane` is something to read, never an argument: `lane`, `blocker` and
`blockedBy` are not fields any verb takes, and a refused call is the signal to read the tool's
description rather than invent one.

## 1. Classify

Fields first: `lane`, `owner`, `priority`, `type`, `dependsOn` and `paths` are the board's own
words, and `priority` is the order the board already draws the lane in. A title is not evidence.

Take the class from the tally the card is counted in. The words below are the ones the round
prints; the field name is in brackets where `card list`'s details carry it.

| tally | class | what it decides |
|---|---|---|
| `ready` | Ready | complete and approved contract, plan file, nothing open in `dependsOn`: startable now, with nobody's signature owed |
| `unassigned` | Ready, Decision or Later | pool work nobody has taken and that is not startable yet: Ready only if it can be contracted without an answer |
| `unplanned` | In flight | a `plan` card owing a contract line or its plan file: the contract is the gate |
| `awaiting approval` (`unapproved`) | In flight | complete, unapproved: the approval is the gate |
| `awaiting review` (`unreviewed`) | In flight | presented, not spot-checked: the review is the gate |
| `requested` | In flight | presented and signed by nobody yet — the signable-now set, overlapping the two above |
| `untouched` | In flight, possibly dead | `execute`, no write for half an hour: name it, never take it |
| `untold` | In flight | a signature recorded and never announced: the signer signs again |
| `blocked` | Decision or Later | the `why` says which; `card resume` clears it |
| `shelved` | out | a pool card set aside: not a wave member |
| `done`, `archivable` | out | finished; `card sweep` sets aside |
| no tally | In flight | an owner's card in `plan` or `execute` with nothing outstanding: it is held, and the report leaves it |
| `owners`, `features` | not classes | counts of people and of open cards |

What no tally can answer takes one bounded tree read — the two cards and the one symbol, error
string or test they name:

- **Duplicate** — one root cause, not one file: the same reproduction, error, or function cluster.
- **Stale** — a landed commit or a file that shows the card no longer describes the tree.
- **Decision** — an answer only a person can give; `team state`'s `decide` line usually carries it.
  An unowned card cannot enter `blocked`, so a decision is named rather than queued.

A class that neither a tally nor a read supports is "read first", not a guess.

## 2. Group into waves

- **Area groups the wave.** Cards whose `paths` share a directory are one wave: one design pass,
  one worktree, one verify command. Do not mix a refactor with the bugs in its files.
- **Inside an area a refactor goes first** when it moves the lines a bug fixes: the bug then runs
  against the new code, not the code the refactor rewrites. `type: "refactor"` is the fact, never
  the title, and a refactor is one card — never split it by file.
- **`priority` orders the rest**, high first, because that is how the board already draws the lane;
  a wave that reverses it owes the reader the reason.
- **A wave is a queue, not parallelism.** It holds at most the `plan` limit, and this session
  starts its rows one at a time (`perOwner`). The caps are refusals; the free execute slot is
  advice — [references/rules.md](./references/rules.md) says which is which.
- **A capacity wait is not a dependency.** `dependsOn` means "cannot start until finished", which
  is between waves; a row waiting for a slot is never linked, or the link outlives the wait and
  strands the card after the wave has run.
- **Pre-approval is an option, not a step.** `card release` keeps the contract and its approval, so
  a wave can be approved in `plan`, released, and executed just-in-time. One wave of queue, no
  more: the default branch moves while it waits.

## 3. Report

The reply is bounded by class, not by card: in-flight rows, the folds, the first wave, then one
line per tally with its ids. A wave, not a plan file:

| card | why | action | wave |
|---|---|---|---|
| #12 | `awaiting review`; holds one of five | leave it; the seat owes `card sign` | — |
| #24 | `ready`; claimable now | `card take`; a person signs it at `card present`, then `card resume` | W1 |
| #31 | the same root cause as #24, one file | `card note` #24, `card drop` #31 | now |
| #40 | `type: refactor` moves the lines #44 fixes | `card resume` first, then #44 | W0 |
| #52 | `blocked`; its `why` names a naming decision | leave it; `card resume` only if the user rules | — |

Then:

- the first wave, in order, with the evidence for each row and the `verify` command it will
  likely name — and the one row this session takes (`perOwner` is 1 by default); the rest wait for
  a slot, or for a teammate;
- every other card as one line per tally, with its ids — "`unplanned` 3: #51, #58, #61" — and no
  other row;
- the exact writes proposed — `card note`, `card drop`, `card edit` (with `dependsOn`), `card take`,
  `card park` (the question as `why`), `card resume`, `card sweep` — one line each;
- one sentence saying nothing has been written.

## 4. Hand off

The triage is read-only. When the user picks a row, stop applying this skill and use `team` and
`card` one call at a time, reporting each result; re-read a card before a write the report may
have made stale. `card take` puts it in `plan`, `card resume` opens the lane its facts allow —
off a park or the shelf, or `plan` to `execute` — `card close` ends it in `done`, `card park` out of
the lane with its `why`, and `card resume` brings it back. Contract and
approval stay the board's gates: this skill never signs, never moves a card, and never
closes one. The signature is a person's — `card present`, then `/board sign <id>` at a
keyboard — on a card the signer does not hold, so a row that needs one names who owes it
instead of folding it into this session's sequence.

## Quality gate

- Every row has a card id, a class, an action, and a wave or a "not now" reason.
- Every class came from a tally or from one named tree read; none is guessed from a title.
- Every in-flight row names its gate and who owes it, and none is proposed for a write.
- The table is bounded: wave, folds and in-flight are rows; every other card is one tally line
  with its ids.
- `priority` orders the rows inside a wave, and a refactor is one by `type`, never by its title.
- Every duplicate and stale row names its evidence; nothing is dropped on a title alone.
- The first wave is at most the `plan` limit; no wave exceeds `execute`; the headroom is
  stated.
- A refactor is one card and sits before the cards whose lines it moves.
- Decision cards are named, with the reason they cannot be `blocked` while unowned.
- Every `card` call proposed is a real verb, naming only the fields that verb reads.
- No card was written, taken, resumed, closed, or dropped by the skill.
- The report says which limits it read, `team.wip` by its numbers, and what it did not read.

## Stop conditions

- No board, or no open cards: say so and hand to `next`; there is no wave to plan.
- `team` or `card` is not loaded: say so; this skill reads `card list`, `team state` and `card show`.
- The request is one card: answer for that card and skip the wave plan.
- The request is code structure — where the code is tangled: hand to `next` for a structural audit.
- Every open card is either in flight or waiting on a person: say so, name the gate each holds
  and who owes it, and stop; the next move is a review, a landing, or a decision, not a wave.
- Every slot is taken — `plan` at its limit and `execute` with no headroom: say which card
  clears one, and do not plan a wave that cannot start.
- The evidence is missing: read the cards the report depends on, or name what is missing.
