---
name: compare
description: "Lock a change's expected outcome before execution and prove the delta after: pick 2–4 candidate shapes or render the plan's intended look beside the current state, confirm criteria (what should change, what must stay), then capture the base and head commits in one round and judge every pair — the agent reads both halves, self-checks every row, and asks the person only on a mismatch. Covers any reproducible surface: UI screens, API responses, CLI output, generated docs; writes one disposable harness and its sheets. Use before executing a UI or full-stack plan to set the target, after executing to verify the delta, or when a shape is still open."
---

# Set the target before the work, then prove the delta

Goal: one round of real captures answers a visual or observable claim. Before execution it locks what
the result should look like (or which of two to four shapes to build); after execution it pairs the base
commit with the head commit and the agent judges the delta against the locked criteria — asking the
person only on a mismatch. That catches a wrong or 现状-ignoring plan before any code, and catches a
result that drifted from its expectation before handover, cutting rework.

It writes, like the audits do not: one harness for the round and its sheets, both disposable. It writes
no product behaviour and records no decision — that goes to the plan, the card or the commit.

`plan` sequences the change this round frames or verifies, `refactor` moves structure while behaviour
stands still, and `next` or `board-triage` decide what is worth a round.

## 0. Name the claim, the moment and the surface

- **choice** (before execution, shape open): 2–4 candidate shapes rendered from the product's assets;
  the person picks `A`, `B` or a markup by capture id.
- **expect** (before execution, the plan's intended look): `现状 | 预期`; the person confirms the target
  and its criteria lock with the plan. Labelled `EXPECTATION — harness, not shipped`; never proof.
- **delta** (after execution): base commit vs head commit; the **agent** reads both halves and judges
  the locked criteria plus any `unexpected` change. Only this closes a plan.
- **Surface / medium**: `screen` (rendered UI) or `text` (API response, CLI output, generated
  doc/file/config). No observable artifact (pure internal refactor, logic provable only by tests,
  perf/concurrency/security): stop at **not applicable** and name the plan's `verify` commands.
- **Criteria**, in the person's or plan's words: `changes` (before lacks, after has) and `stands`
  (what must stay put — the 现状 check). None named: one `question` call offering two to four candidate
  criteria, never a verdict invented after the captures.
- **Baseline**: the commit the change started from (`origin/main`, the plan's base sha, or `<sha>^` if
  landed). A dirty tree or ephemeral data: capture the baseline **before** execution and record its
  sha, fixture and ids in the manifest. An old screenshot and a memory are never a baseline.

## 1. Capture both sides from the product's own assets

- One harness, script or fixture for the whole round; the two sides differ only in the named change.
  A retyped style, body or response is refused: it captures fiction.
- `screen`: the project's stylesheet, components and fixtures; harness in the project's ignored scratch
  directory, else `<root>/.preview/`; fixed clock, data and locale; one route, viewport, DPR and theme.
  A route, flag or gallery that already shows the surface is captured there.
- `text`: the project's own fixture call or command at both commits; same env and seed; stable ordering;
  only named volatile fields masked, and the mask is printed on the sheet.
- `delta`: run the same harness against the base checkout and the head checkout in one round; if the
  base cannot be built or served, stop. `expect`/`choice`: shoot the current state beside the intended
  harness or candidates.
- Reachable only behind a flag: the flag is named on the card and removed before the change lands.

## 2. Capture the cells

- Follow the contract in [`references/capture.md`](./references/capture.md): per-medium cell fields
  (`ready` expression, fonts, `resize` + two rAFs, one DPR, reduced motion, full page, fixed viewport /
  exact command, exit code, deterministic order). Capture one cell twice and diff it before trusting
  the matrix: a non-empty diff is the seed's fault, not the design's.
- Caps: at most 12 pairs or 4 options; at most 3 widths and 3 states; themes only where the palette is
  touched; at most four sheets. A cell that cannot differ is not captured; a cell with no caption is
  not a cell.
- One manifest line per capture: id, claim, medium, source, commit(s), fixture, cell fields, ready.

## 3. Sheet it, and read both halves before judging

- Layouts in [`references/sheet.md`](./references/sheet.md): `before-<cell>` | `after-<cell>` pairs for
  `delta`, option sheets for `choice`, labelled side-by-side/unified pairs for `text`. Ids are stable
  inside the round and are the address a markup or verdict uses.
- **delta**: the agent reads both halves itself first, then fills one row per locked criterion —
  expected / observed / `matches` or `differs` + capture id + one plain sentence — lists any
  `unexpected` change outside the rows, and names every row no capture answers. No before read = no
  verdict; a verdict written from the plan text, the after side alone or a test run is refused. A pixel
  or line diff only locates change; it never judges.
- **expect**: the sheet carries `EXPECTATION — harness, not shipped`; the person confirms the target and
  its capture ids, criteria and base sha/fixture lock into the plan for the delta round to check.

## 4. Answer once, and ask only when a person is needed

- Reply: at most twelve lines — the claim in one line, the table, any `unexpected` or unanswered row,
  the sheet paths, the manifest.
- One `question` call only on: a `choice` pick (`A`, `B` or a markup like `opt-2-390-typical: padding
  12`), an `expect` confirmation, or a `delta` `differs`/`unexpected` with concrete choices (accept /
  fix / re-scope). A clean delta reports, records and stops — no question.
- The locked target or verdict goes to the plan, the card, the commit or the project's own record —
  never into the directory the sheets were written to.

## 5. Prove on the surface that ships

- A `delta` closes only from the surface that ships at the commit that would land it: re-capture the
  `after` on the served route or real endpoint/command, at the narrow floor and the default width. A
  harness cannot prove what ships; if that surface cannot be reached, say so in one sentence.
- Where a shape must ship behind a flag to be reachable, name the flag on the card and remove it before
  the change lands.

## 6. Clean, and hand the decision on

- Remove the harness, and the sheets too unless the person asked to keep them. `git status` touching
  more than the harness is the defect.

## Quality gate

- At most four sheets; every label and caption matches a manifest row; every capture names source,
  commit(s), fixture and seed.
- Every criterion row cites a capture id and says `matches` / `differs` / unanswered; `unexpected`
  changes are listed; criteria are the person's or plan's, not invented.
- The medium contract was applied and one cell captured twice with an empty diff; an `expect` sheet
  says it is not proof; a landing capture exists or one sentence says why it cannot.
- Invocation stays model-driven (`compare` is in the roster; `/skill:compare` forces it).
- `git status` after the round touches the harness and nothing else.

## Stop conditions

- No observable artifact: **not applicable** — the plan's `verify` commands stay the proof.
- Baseline not reproducible (base commit unbuildable/unservable, data mutated, auth or live data that
  cannot be seeded): name what is missing and stop; a head-only capture is not a pair.
- No renderer or fixture at all: name what would have to exist and stop; a mock is never a capture.
- Shape not framed and no options named: one `question` call with two to four labelled options, never
  an interview. One option only: a demo, not a choice.
- "Does this regress": the project's browser or regression suite, not this skill.
- The person cannot receive images: hand the sheet paths and ids with the table; label their read as
  theirs, and the table still stands.

`references/capture.md` holds the cell fields, per-medium contract, manifest, determinism check, caps
and degrade ladder; `references/sheet.md` holds the pair and option layouts, tables and ids.
