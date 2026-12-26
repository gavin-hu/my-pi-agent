---
name: refactor
description: "Audit a project or path for refactoring opportunities — duplication, size, coupling, drift, churn with weak tests — and return a ranked shortlist with path:line evidence, or carry one chosen candidate through a behaviour-preserving refactor. Use when asked what to refactor, where the code is tangled, for a refactor audit, or to execute a refactor already agreed; discovery is read-only."
compatibility: "Node 22.18+ or Bun for scripts/inventory.ts; git for the churn window and the surface read."
---

# Find refactoring opportunities

Goal: a ranked shortlist a reader can act on — evidence at `path:line`, a verification command
per candidate, and the reasoning a reviewer can argue with. A refactor changes structure without
changing behaviour. The project's own instructions and thresholds win over anything here.

`board-triage` (with the team pack) sequences the cards, `plan` approves it,
`next` picks the work. This is the one that moves structure while behaviour stands still.

## First: which of these is it?

- **An audit** — "what should I refactor", a path, a tangled area: the shortlist below.
- **One refactor already named** — skip to §6 and [`references/handoff.md`](./references/handoff.md).
- **A rewrite, or a change in what the code does**: not this — treat it as the design change it is.
- **A bug** — it belongs in the list as a bug, or nowhere; never inside a refactor.

## Start here

```bash
node <skill>/scripts/inventory.ts <path ...> [--churn-days N] [--limit N]
```

Node 22.18+ strips the TypeScript directly, and `bun` runs the same script. Resolved against
this skill's own directory. The script only uses `node:*` builtins. It prints the scope, the languages it measured, the
size distribution, fan-in, churn over a stated window, test proximity, and the files above the
90th percentile in any of them — the *look for* column only, never a verdict. When it reports
`no history`, an `unresolved` count, or a `skipped` language, repeat that rather than reading the
gap as zero ([`references/signals.md`](./references/signals.md)).

## 1. Resolve the scope

- Resolve each path from the working directory. A directory is the audit scope; a file is the
  initial target. Audit several paths separately and report them together.
- Past about 300 source files, or when the outlier list is most of the scope, do not scan
  everything: ask which directories to audit, offering two to four with their file counts.
- A path that does not exist is a question, not a guess. Ask for a real one, and do not leave the
  working directory unless the user named a path outside it.
- State the resolved scope and the number of files examined in the report.

## 2. Read the project's instruments before writing one

Read the instruction files, contributor guide, architecture notes, and CI configuration. Record
the languages, layout, test framework, the check command, the size or complexity thresholds, and
the ignore rules.

Then the instruments it already runs: a linter, a dead-code checker, a duplicate detector, a
complexity rule, a coverage report. If one measures a signal you were about to measure by hand,
**quote its command and its output** — it is better evidence than a regex, and it is the project's
own number. Never install a tool; never import an external style guide.

A threshold counts only when it is quoted with the file that states it. With no stated threshold,
compare against the rest of the scope — and say that the comparison is what the finding rests on.

## 3. Promote a signal — or drop it

The outlier list is the reading list and the budget; the report says what was left outside it.
Walk the signals in [`references/signals.md`](./references/signals.md), remembering the script
measures per file, so nesting, parameter counts, and function length come from reading.

A signal is promoted by a **different read from the one that raised it**, and the table's
`confirm by` column says which: duplication by the history of the copies, size by naming the
seams and the callers that would move, drift by grepping for callers. A file confirmed only by
being large is a file nobody confirmed — drop it, and say why in the ledger.

A bug is reported as a bug. A candidate with no test is marked `tests first`, and that is its
first step, not a note beside the estimate.

## 4. Rank

Three tiers, and no numeric score — the reasons have to be readable.

- **Do next**: contained blast radius, high leverage, small or medium effort, fast verification.
- **Worth planning**: high leverage with more risk or effort, a public surface, or missing tests.
- **Leave it**: low confidence, little leverage, or not worth the churn.

Within a tier, order by leverage, then safety, then cost. A candidate whose safety rests on tests
that do not exist is **Worth planning** however small it looks.

## 5. Report

- **Scope and method**: path, file count, what was measured, what was read, what was not examined.
- **Top three to five**: title, tier, effort (S/M/L), the `look for` measurement, the `confirm by`
  read and what it rejected, the structural change, benefit, risk and blast radius, and the narrow
  plus full verification command.
- **The ledger**: one line per file the script listed as an outlier, and nothing else — `promoted`,
  `rejected: <why>`, or `not read`. The `--limit` is a budget the report pays: a file read and
  found cohesive must be distinguishable from one never opened.
- **Next step**: ask which candidate to take, offering the shortlist by name.

## 6. From audit to execution

When the user picks one, read [`references/handoff.md`](./references/handoff.md) before the first
edit: a stated behaviour contract, a recorded baseline, the surface as it is today,
characterisation tests first when the behaviour is untested, one structural change per step, no
mixed cleanup, and a surface read at the end. Those are what keep the promise.

## Quality gate

- The scope, the file count, and what was not examined are stated.
- Every candidate has `path:line` evidence that was opened, a `confirm by` read that is not its own
  measurement, a verification command, a tier, and an effort; none carries a numeric score.
- The ledger disposes of every outlier the script printed, and no other file appears in it.
- No file was modified, and no bug or behaviour change is in the refactor list.
- The request was routed by the dispatch at the top, not by reading on and hoping.

## Stop conditions

- Nothing worth doing: say so with what was checked instead of inventing work.
- The scope cannot be read — secrets, generated or binary files, an inaccessible tree: report the
  limitation and stop.
- A fact nobody knows decides the ranking: the first step measures it, and the shortlist waits.
