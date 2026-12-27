# The six classes, and the evidence each needs

A class is a claim about a card. The evidence is what makes the claim one a reviewer can
argue with. Start from the card's own fields — `lane`, `owner`, `priority`, `type`,
`dependsOn`, `paths` — then its record and its notes; a title is not evidence, and a wave is
not a plan. Most classes are a tally the round already prints; the three it cannot —
duplicate, stale, decision — are the reads, and each owes the tree a bounded look.

## In flight

The card is somebody's, and the triage leaves it alone. Five of the round's tallies say so —
`unplanned`, `awaiting approval`, `awaiting review`, `untouched`, `untold` — and `requested`
names the ones a keyboard can sign now; an owner's card in `plan` or `execute` with nothing
outstanding is in flight all the same.

- **Evidence**: the owner on the row and the gate it waits on — the contract, the approval, or
  the spot-check.
- **Why it is a class**: it holds the slot the first wave fits behind, so a report that drops
  these rows proposes a wave the board refuses.
- **Write**: none, not even a note: on a card waiting for its signature, the note outgrows the
  sign it was waiting for.

## Duplicate

One root cause, not one file. Two bugs that touch the same module are not duplicates; two
that report the same error from the same function are.

- **Evidence**: the same reproduction, the same error string, or the same function cluster,
  named in the cards or found in the tree. A shared `paths` entry is a hint, not the proof.
  Confirming one is a tree read and a cheap one: the two cards, the function, error string or
  test they name, and nothing else.
- **Survivor**: the card with a complete contract, else the one with the clearest
  acceptance, else the lower id. The survivor takes the folded titles and any notes worth
  keeping before the others are dropped: a dropped card's notes do not come back.
- **Write**: `card note` the survivor with the folded ids, then `card drop` each other card. A drop is
  refused while another card waits on it, so clear that link first, or leave the card.
- Do not fold a card that is in `execute`, or one with an approval or a review: that is
  someone's work, not a duplicate.

## Stale

The card no longer describes the tree. The bug is fixed, the file is gone, the refactor
landed, or the feature the card names was removed.

- **Evidence**: the commit that did it (`git` tool `log` with `path`, or `git log -S` in `bash`
  when searching the change itself), the card's own last note, or a read of the code that
  shows the condition cannot happen. Name the commit or the file; "old" is not a reason.
- A bug that may no longer reproduce is **read first**, not stale: reproduction is the
  evidence, and the card may still be real.
- **Write**: `card note` the evidence on the card, then `card drop`. A stale card whose work another
  card waits on cannot be dropped; say so and leave it.

## Decision

A person has to choose: a product answer, a name, a scope, or whether the card is wanted.
The card cannot move until the answer exists.

- **Why it is not `blocked`**: the `blocked` lane needs an owner, and an unowned card cannot
  enter it. A triage must not take cards to make a queue look better.
- **Evidence**: the card's own note says what is unresolved, or the contract/acceptance
  cannot be written without an answer. Name the question, not the card's title.
- **Write**: none in triage. If the user wants it queued, the handoff is `card take` then
  `card park <id> why: "<the question>"`, which holds the card and spends the session's
  in-flight slot until `card resume` answers it; say that cost. A card already in `blocked` is
  this decision already queued: read its `why`, and `card resume <id> why: "<the ruling>"` is
  the write that clears it.

## Ready

The work can be planned and contracted without another decision.

- **Evidence**: a title that states the outcome, `paths` that name where it lives (or a
  reason they cannot), no unfinished `dependsOn`, and a narrow command the contract can name
  as `verify` — an existing test, or the one the change will add. Its `priority` decides where
  it sits in the wave, and `type: "refactor"` is what makes it one.
- If a contract is already recorded, say whether it is approved; an approved contract in
  the pool can be executed just-in-time (see below).
- **Write**: the wave proposes `card take`, `card contract`, `card present` (a person signs at the
  keyboard), then `card resume <id>`; the triage itself stops at the proposal.

## Later

Real work, ordered behind another wave.

- **Evidence**: the area it shares with an earlier card, or the `dependsOn` edge it waits on. Say
  which wave, and why it is earlier; a card with no reason to wait is `Ready`, not `Later`.

## Wave arithmetic

- Read the limits from `team.wip` in `bytefly.json` — `plan`, `execute`, `perOwner`, each
  clamped 1..20 — and quote the numbers the report used; the defaults plan 3, execute 5, one
  card per session are what a file that states none leaves.
- What the board enforces: the `plan` and `execute` caps refuse a claim or a move past them, and
  `perOwner` refuses a `take` past it — asked on `take` only, so a card that reached another way
  does not count against it.
- What nothing enforces: no slot is reserved for a card awaiting review. "Keep one execute slot
  free" is this skill's advice, and the report says it as advice.
- The first wave is at most the `plan` limit and the board at most the `execute` limit in flight.
- `dependsOn` is a card id, so it cannot express "waiting on a person".
- A refactor goes before the cards whose lines it moves; two cards that touch the same file are one
  wave, or serialized by `dependsOn`.

## Pre-approval, when the user wants it

`card release` returns a card to the pool with its contract **and** its approval, because the
plan did not change. A changed contract line drops the approval; a changed plan file does not.

- Keep the pre-approved queue to one wave: the default branch moves, and the triage cannot
  promise a plan stays current.

## What not to do

- Do not write a contract for many cards from one plan: the plan artifact proves a file
  exists, not that a card's section does.
- Do not merge or split cards: the board's identity and signatures are per card; fold a
  duplicate with a note and a drop instead.
- Do not raise the limits to fit the queue; name the setting and let the user decide.
- Do not drop a card another card waits on, sign a gate, resume a card into `execute`, or close
  one. Those are `card`'s verbs, and the triage stops before them.
- Do not run the project's full check in triage; name the narrow command the card will use.
