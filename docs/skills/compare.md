# compare — lock the expected outcome, then prove the delta

`compare` shows what a change should produce before it is executed and proves what it did produce
after. Before execution it captures the current state beside two to four candidate shapes or the
plan's intended look, so you confirm the target and its criteria (`changes`: X→Y, `stands`: Z stays)
before any code is written. After execution it captures the base and head commits in one round, pairs
every cell `before | after`, and the agent reads both halves and judges each criterion — you are asked
only on a mismatch.

## What you can do

| What you want | What to do |
|---|---|
| Set the target for a UI plan before executing | `/skill:compare the settings panel change against origin/main` |
| Choose between two or three shapes | `/skill:compare 22rem or 28rem lane measure at the narrow floor` |
| Verify a UI plan after it executes | `/skill:compare delta the settings panel — labels wrap, footer stays` |
| Verify an API or CLI change after it executes | `/skill:compare the /items response before and after the pagination change` |
| Protect what must not move | name it as a criterion: "the empty state and footer must stay" |
| Know when compare does not apply | read Limits |

## Try it

```text
/skill:compare the settings panel change against origin/main
```

Before execution it shoots the current state beside the intended look; after execution it pairs the
base and head commits. The reply is at most twelve lines — the claim, the criteria table, any
unexpected or unanswered row, the sheets and the manifest:

```text
compare — delta · settings panel · base 3f2a1c0..head 9d41e77 · sheets: .preview/panel/before-after-390.png
criterion        class    expected           observed            verdict   capture
narrow floor     changes  labels wrap         labels wrap         matches   after-panel-390-typical
empty state      stands   unchanged          unchanged           matches   before-panel-390-empty
unexpected: card border weight changed at 390 — after-panel-390-long
```

A clean delta reports, records the verdict on the plan or commit and stops. A mismatch or an unexpected
change gets one question with concrete choices (accept / fix / re-scope); an open shape gets one
question with `A`, `B` or a markup like `opt-2-390-typical: padding 12`.

## Reference

**Three claims, two moments.** `choice` (before execution, a person picks) and `expect` (before
execution, the plan's intended look, `现状 | 预期`, labelled `EXPECTATION — harness, not shipped`, never
proof) set the target; `delta` (after execution, base commit vs head commit, the agent reads both
halves) is the only claim that closes a plan.

**Two media, one loop.** `screen` captures rendered UI through the project's own browser harness;
`text` captures an API response, CLI output or generated doc/file through the project's own fixture or
command. Both seed the same data/env on both sides, capture the whole artifact, and run one cell twice
before trusting the comparison.

**The baseline is the base commit.** A round shoots the base checkout and the head checkout with the
same harness, fixture, seed, viewport and theme, so the commit is the only variable. When the tree is
dirty or the data ephemeral, the baseline is captured before execution and its sha, fixture and ids
are recorded in the manifest — an old screenshot or a memory is never a baseline.

**The sheet and its ids.** `before-<cell>` beside `after-<cell>` with one caption, or one sheet per
option; at most four sheets. Ids are the address a verdict or markup uses, so a mismatch points at one
tile or line without a second screenshot.

**The capture contract.** [`capture.md`](../../packages/pi-bytefly/skills/compare/references/capture.md)
names the cell fields, the seven screen rules and the text rules, the manifest, the determinism check,
the caps (≤12 pairs or ≤4 options, ≤3 widths, ≤3 states) and the degrade ladder; `sheet.md` holds the
layouts and tables. A harness or fixture that retypes styles or responses is refused: fiction proves
nothing.

**Invocation.** The skill is model-invoked from its advertised description, so no one has to remember
it: `plan`'s guidance sends the model here before executing a UI plan and after executing it.
`/skill:compare` forces a round, and `/bytefly` switches the skill off.

**The neighbours.** `plan` sequences the change and holds the locked criteria; `refactor` moves
structure while behaviour stands still; `next` decides what is worth a round.

## Limits

- Only observable artifacts: screens, API responses, CLI output and generated text. A pure internal
  refactor, logic provable only by tests, or a performance, concurrency or security guarantee is **not
  applicable** — the plan's `verify` commands stay the proof.
- Not a regression baseline: the project's browser and test suites own "does this regress".
- A baseline that cannot be rebuilt or served, or state needing unseeded live data or auth, is named
  as missing and stops the round; a head-only capture is not a pair.
- It writes one disposable harness and its sheets; `git status` touching more is the defect. `expect`
  is never proof, a mock is never a capture, and one option is a demo, not a comparison.

## Learn more

- [plan](../extensions/plan.md) — the approval and criteria the locked target travels with.
- [next](./next.md) — what to do when no change or choice is on the table yet.
- [Skills](./README.md) — the packaged workflows and what each answers.
