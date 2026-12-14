# board-triage — turn a board into waves

`board-triage` reads a repository's board and returns a prioritized wave plan: duplicates
folded by root cause, cards grouped by the area they touch, a refactor placed before the
bugs it moves, the cards waiting on your decision named, and the first wave with its
evidence. Discovery is read-only; the writes it proposes are applied with `board` and `card` after you
pick.

## What you can do

| What you want | What to do |
|---|---|
| Triage the whole open board | `/skill:board-triage` |
| Triage one lane | `/skill:board-triage backlog` |
| Triage one area | `/skill:board-triage @extensions/board` |
| Ask about one card | `/skill:board-triage card 24` |
| Turn a large backlog into a first wave | `/skill:board-triage` |
| Apply a row's writes | name the row; the skill hands off to `card` |

## Try it

```text
/skill:board-triage
```

The reply opens with the board's size, lanes and limits, then the in-flight rows, each with the
gate it waits on and who owes it, then the folds and the first wave in order with its evidence
and the verify command each card will name; every other card is one line per tally with its
ids. Then the writes it would make. Nothing is written until you pick a row.

## Reference

**The census.** The round's tallies are the census, so a card's class is the one it is counted
in: `ready` is startable now with nobody's signature owed, `unassigned` is pool work nobody has
taken and that is not startable yet, and `unplanned`,
`awaiting approval`, `awaiting review`, `requested`, `untouched` and `untold` are in flight,
each naming the gate a person owes. `blocked` is a decision or a later, `shelved` is out, and
`done`/`archivable` are finished. Three things no tally holds take one bounded tree read: a
**duplicate** (one root cause, not one file — the survivor keeps the folded notes), a **stale**
card (the tree moved; a bug that may no longer reproduce is "read first"), and a **decision**
(an answer only a person can give, named rather than queued because an unowned card cannot
enter `blocked`).

**Waves.** Area groups a wave: cards sharing a directory, one design pass and one worktree.
Inside an area a refactor goes first when it moves a bug's lines — read from `type`, not the
title — and `priority` orders the rest, high first. A wave holds at most the project's `plan`
limit and the board at most its `execute` limit in flight, with one execute slot free as advice
rather than a rule; each session holds its `perOwner`, so a wave is a queue, and a card waiting
for a slot is never linked with `dependsOn`, which is between waves.

**The read.** `card list` with the round, `team state` for the seat's owed and decide lines,
then `card show` for the candidates that
need paths, notes or dependencies, and a tree read where a duplicate's root cause or a stale
card's fix has to be confirmed — bounded to the two cards and the one symbol, error string or
test they name. The limits come from `board.wip` in `bytefly.json` (`plan`, `execute`,
`perOwner`, clamped 1..20, the project's file under `.pi/` over the global one); the defaults
are plan 3, execute 5, one card per session. The triage never reads the card store directly
and never runs the project's full check.

**The handoff.** Nothing is taken, moved, parked, signed or dropped by the triage. When you
pick a row, the chosen `board` and `card` writes are applied one at a time, with the result of
each — `card take` into `plan`, `card resume` into `execute`, `card close` to `done`, `card park` out of the
lane with its `why`, `card resume` back in. Contract and approval remain the board's gates.

**Pre-approval.** `card release` keeps a contract and its approval, so a wave can be approved in
`plan`, released, and executed just-in-time. Keep that queue to one wave: the default branch
moves while it waits.

## Limits

- It is read-only: it reports and asks, and the writes are a separate step after you pick.
- It needs the `board` and `card` tools; without them there is no board to read.
- It does not decide a product question, and it does not sign, move or close a card. An
  approval is the lead's, on a card they do not hold, so the report names who owes a signature.
- An unowned card waiting on a decision has no board queue; the report names it instead.
- A pre-approved plan drifts from the default branch; the triage keeps the queue to one wave
  and does not promise the plan stays current.
- It names a narrow verify command; it does not run the project's full check.
- With every slot taken — `plan` at its limit and `execute` with no headroom — there is no wave
  to plan: it says which card clears one, and the next move is a review or a landing.

## Learn more

- [`next`](./next.md) — what to do next from the conversation, or from the tree.
- [`refactor`](./refactor.md) — the code-structure audit a triage can hand a card to.
- [`board`](../extensions/team.md) — the collection, the lanes, and the two gates.
- [`card`](../extensions/card.md) — one card's verbs, its contract, and its signatures.
- [`plan`](../extensions/plan.md) — the plan a contract names.
