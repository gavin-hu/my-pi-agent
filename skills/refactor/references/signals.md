# Signals, and how one becomes a finding

Each row is a reason to look. A row becomes a candidate only when its **confirm by** read comes
out the way the row says — and that read is a different act from the measurement that raised it.
A size outlier confirmed by its size is a circle: the only column that can reject a candidate is
the second one. If the read comes out the other way, drop it and say why in the ledger.

The **artifact** column is what the report quotes, and it must be a line you opened.

| Signal | Look for (the measurement) | Confirm by (the read that would be false) | Artifact |
|---|---|---|---|
| Duplication | The same body or a near-identical block in several places; copy-paste with small edits; a helper that already exists in a shared location | **Read the history**: do the copies move in the same commits? Copies that never moved together, with callers that differ, are two ideas that look alike — reject | Each copy's path and line range, and the shared location it should use |
| Size and responsibility | Past the project's stated limit, or a relative outlier; unrelated exports; deep nesting; long parameter lists | **Name the seams, then the callers**: group the exports, and for each group that wants to leave, name a caller that would move. Every caller touching every group is one responsibility — reject | The measured size, the groups, and the seams |
| Coupling | Circular or layer-crossing imports, high fan-in or fan-out, feature envy, repeated type switches | **Open both ends**: the caller that must know the internal type, and the test that already stubs it. No caller naming it is not coupled — reject | The import edge, both sides named |
| Cohesion and drift | A grab-bag utility module; a name that no longer matches the behaviour; dead exports; commented-out code; two implementations of one concept | **Grep the callers**: an export with no caller inside and no consumer outside is dead; one the page or an index names is public API — reject | The mismatch, with its callers |
| Change pressure | High recent churn combined with complexity or weak tests | **Read the commits**: one concept changing, or unrelated changes to a hub? Only the first is pressure, the second is a file that already works — reject | The churn count over the window, plus the gap |
| Shotgun surgery | One concept edited across files every time — a new field in five places, a new enum member in four | **Name the commits**: two or more, each touching the same set of files for one change. A set that differs per change is not surgery — reject | The commits, by hash |
| Test friction | Behaviour with no direct test; tests that mock the unit heavily or assert internals; duplicated setup that hides a missing seam | **Read the assertions**: a test that asserts internals confirms the missing seam; one that asserts the behaviour rejects the candidate | The test path, and the missing or brittle assertion |
| Boundary erosion | Leaking internal types, unchecked casts, mode-selecting boolean parameters, null-heavy returns | **Read the call site**: the caller that has to know the internals, and the test under it | The boundary, and that caller |
| Doc-versus-code drift | A README, guide, or instruction file that promises what the code no longer does | **Read both lines, then the caller**: the doc line, the code line, and a caller that still relies on it. If the doc is right and the code is wrong it is a bug — report it as one, never refactor around it | The doc line, the code line, and that caller |

## What the inventory script measures, and what it does not

`scripts/inventory.ts` prints, for the scope: file and code-line counts, the size distribution
and its p90, exports, fan-in from resolvable relative imports, churn over a stated window, test
proximity by convention, and the files above p90 in any of those columns. That is the cheap
half, and it is the *look for* column only.

It does **not** measure anything per symbol: nesting depth, parameter counts, function length,
or complexity are not in the report, and neither is any confirmation. Read the outlier files for
those, and say in the report which ones you read.

It reads imports and exports for TypeScript, JavaScript, Python, Go, and Rust. Any other language
is counted in the `skipped` column rather than guessed at — so in a Ruby, PHP, Java, Kotlin,
Swift, C, or C# tree, fan-in and export counts are not evidence and belong in "not examined"
unless you measured them by hand.

Three more honest limits, each worth repeating in the report when it applies:

- **A shallow clone has no churn history.** The script says `no history` rather than zero,
  because zero and unknown rank a file very differently.
- **An unresolved specifier is not a missing import.** It means the audit could not resolve it — a
  path alias, a generated module, a language the scanner does not read. Name the count, do not
  treat it as an orphan.
- **A small scope has no outliers.** With a dozen files, p90 is the second-largest, so the list
  is the scope. That is a full read: say so, and the ledger collapses to one line.

## Before keeping one

Keep a pure refactor separate from a behaviour change and from a bug. Report a bug as a bug.

Prefer a candidate whose test would catch a regression; when the behaviour is untested, mark the
candidate `tests first` and make characterisation the first step, not a note beside the estimate.
