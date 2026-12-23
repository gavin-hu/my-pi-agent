# What earns a line

The content rules for the file `init` writes, `D1`–`D21`. They are read before drafting and again before the plan is saved, and the plan cites the range it was re-read against. Each rule carries the failure it prevents, because a rule whose failure is invisible gets traded away on the first rewrite.

## The line

### D1
Every line prevents a mistake an agent would otherwise make.
- Bad: "Write clean, maintainable code."
- Good: "A card's `verify` is `bun run check`, never a suite alone."

### D2
One instruction, one job, one imperative line.
- Bad: "Tests, docs, changelog and formatting should all be considered before a reviewer looks."
- Good: "`bun run check` before you present." / "A behaviour change updates its `docs/` page."

### D3
A fact appears only with a source: a command, a path, a package.
- Bad: "Use the usual workspace tooling to add a package."
- Good: "`cargo test --workspace` (`Cargo.toml`); no global toolchain installs."

### D4
No invented command, and no language's usual tooling.
- Bad: "Run `pytest` for the Python parts."
- Good: "No test command exists yet; add one before trusting a change."

### D5
A command carries its directory and its narrow form.
- Bad: "`bun test`"
- Good: "`bun test --timeout=60000 packages/pi-bytefly/extensions/plan/` for one extension's suites."

## The rule

### D6
An invariant names the failure it prevents.
- Bad: "Keep `lib/` free of module-level state."
- Good: "A `lib/` module with module-level state leaks between isolated caches."

### D7
A rule with a gate says where the gate is.
- Bad: "Keep the instructions short."
- Good: "Formatting is Ruff's: `ruff format --check .` (`pyproject.toml`) fails on a file it would rewrite."

### D8
Off-limits paths are nouns, from evidence.
- Bad: "Don't touch generated files."
- Good: "Never hand-edit `CHANGELOG.md`'s `[Unreleased]`; a release derives it."

### D9
Deep material is linked, never copied.
- Bad: three paragraphs of release steps inside the file.
- Good: "Landing is not a release: `CONTRIBUTING.md#release`."

### D10
One instruction, one section: no rule twice, no copy of another instruction file.
- Bad: "`AGENTS.md` restating `CONTRIBUTING.md`'s branch flow."
- Good: "`AGENTS.md` points at the flow; the flow is written once."

### D11
No volatile facts: no line numbers, counts, or file inventories.
- Bad: "`round.ts` is 309 lines and `round-text.ts` is 524."
- Good: "Keep a module under the project's stated line limit; record the limit, not the current count."

### D12
Size is a budget: the smallest file that still prevents the mistakes.
- Bad: a 200-line file carrying onboarding prose.
- Good: the ten rules a new agent gets wrong here, and nothing else.

## The change

### D13
Correct instructions are preserved, and a change names what it removes.
- Bad: rewriting a file whose rules are still right.
- Good: "Keep `## Invariants` verbatim; replace only the stale test command."

### D14
An unknown is omitted or named unknown, never a placeholder.
- Bad: "`bun test` (assuming Bun)."
- Good: "No test command was found; record one before relying on a check."

### D15
Isolation and done are procedures, not values.
- Bad: "Prefer a clean, well-tested workflow."
- Good: "Worktree per task, then `bun run check`, then one `--no-ff` merge."

### D16
A new repository says so and scaffolds nothing it cannot source.
- Bad: "Standard Next.js layout."
- Good: "Newly initialized: no commands, layout or CI yet."

### D17
An answer that contradicts the code is intent: the conflict stays in the plan.
- Bad: writing the answer into the file as if the code agreed.
- Good: "The user chose `make check`; the tree defines `bun run check`; the draft uses the tree's and the plan records both."

### D18
Headings are the reader's index: at most seven, each earning its place.
- Bad: fourteen headings, two of them empty.
- Good: five headings, each with at least one instruction under it.

### D19
The file's own gates are respected; a rewrite that fails them is a defect.
- Bad: a tidy-up that breaks the file's word-count test.
- Good: run the test that reads the instruction file before reporting, and quote it.

### D20
The written file is re-read from disk and cited against `D1`–`D21`.
- Bad: reporting from the draft you meant to write.
- Good: read the file back, then name the rules it was checked against.

### D21
The file is written in the project's primary language — its README's or its existing
instruction file's — else the user's.
- Bad: an English `AGENTS.md` over a Japanese repository whose README and docs are Japanese.
- Good: "回答は日本語で；テストは `cargo test` を変更後に実行する" in that repository; commands stay verbatim.
