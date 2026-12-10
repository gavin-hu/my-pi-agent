# AGENTS.md

`@gavin-hu/my-pi-agent` is one Pi package — extensions, skills, and themes — loaded from
the `pi` manifest in `package.json`, which the package publishes as source: no build step.

[`CONTRIBUTING.md`](./CONTRIBUTING.md) owns the workflow — branch flow, checks, commit
format, page templates, tool fields, one doc per audience, release — and
[`lib/README.md`](./lib/README.md), [`scripts/README.md`](./scripts/README.md) and
[`test/README.md`](./test/README.md) own their areas. This file states the rules an agent
breaks first; a rule naming a test is gated by it.

## Work

- One worktree per task, cut from `origin/main`; `main` is treated as protected. Enter the
  worktree before you plan — plan mode is read-only and will not create one
  ([`CONTRIBUTING.md#branch-flow`](./CONTRIBUTING.md#branch-flow)).
- Commit as each step finishes, on the branch, never on `main`.
- Never issue a file edit and the `git add` that stages it in one parallel block: the edit
  truncates first, so the commit records the file deleted
  ([`docs/troubleshooting.md`](./docs/troubleshooting.md)). Stage explicit paths, and never
  `git add -A`, `git reset --hard`, `git checkout .`, `git clean -fd`, `git stash`, or a
  force-push of `main` ([`CONTRIBUTING.md#branch-flow`](./CONTRIBUTING.md#branch-flow)).
- `type(scope): summary` — the scope names the surface a reader looks for: an extension
  name whenever one owns the change, even when its code sits in `lib/`. Imperative summary,
  a short why-body for a non-trivial change, no emojis
  ([`CONTRIBUTING.md#commit-format`](./CONTRIBUTING.md#commit-format)).

## Verify

- `bun install` once per worktree; Bun is the package manager (`bun.lock`, installed frozen
  in CI).
- `bun run check` is the landing gate: format, types, this branch's suites and the
  package-level `test/` sweeps. It widens to the full sweep by itself when the change
  touches the runner.
- `bun run check:all` is the full sweep, which CI and a release owe.
- A package-level gate is a law: one export in `test/gates/rules/<id>.ts`, listed in
  `test/gates/registry.ts`, and `test/gates/laws.test.ts` proves it answers nothing on the
  tree and something on its own broken fixture. A gate that needs the runtime, git, the
  TypeScript AST or a browser stays a root contract, named with its reason in
  `test/gates/migration.ts`; that list may only fall.
- `bun test <path>` is one suite, `bun test <dir>/` one area. A document or an asset reaches
  no suite, so add `bun test test/` to a docs or capture change. `PI_SLOW_TESTS=1` turns on
  the gated git suites.
- There is no linter: `test/gates/rules/conventions.ts` bans `any`, `TODO`, a suppression comment
  and commented-out code in source, and `mock.module`, a real timer and a wall-clock read in
  a test.

## Land

A landing is a merge, not a rebase and not a release.

- Merge `main` into the branch, resolve the divergence once, and run `bun run check` on
  that merge — a green branch alone is not a green landing.
- Merge on the `main` checkout with `git merge --no-ff <branch>`, push, and delete the
  branch ([`CONTRIBUTING.md#branch-flow`](./CONTRIBUTING.md#branch-flow)).

## Invariants

- An extension factory only registers. Long-lived work starts in `session_start`, and its
  `session_shutdown` handler returns without awaiting: a handler that returns a promise can
  wedge `/reload` and `/resume` (`test/extension-load.test.ts`, `test/lifecycle.test.ts`).
- An extension never imports another extension's modules, and `lib/` stays value-only —
  Pi loads each extension with its own module cache, so module-level state is one copy per
  entry (`test/boundaries.test.ts`).
- The `lib/` layers are its paths, low to high: `base`, `host`, then `record/`'s own rungs —
  `session`, `store`, `goal`/`todo`/`plans` at one height, `board`, `team`, `workflow` — then
  `surface`. An import reaches its own rank or any rank below, and the two upward reads are named
  in `test/layering.test.ts`; an extension reaches the domain only through `WORKFLOW_PUBLIC`.
  `base/` is the floor and is pure: no Pi and no I/O, so `files`, `timers` and `git` live in
  `host/` (the machine) — a floor that read a file could not be lifted out of this package.
- A `lib/` module's home is derived from who reaches it: two entries share it, one entry
  owes it to that entry, a script keeps it in `lib/`, and a module only a suite reaches
  belongs with that suite (`test/gates/rules/shared-home.ts`).
- A runtime dependency loads with `import()` inside the function that needs it, never at an
  extension's module scope; host packages (`@earendil-works/pi-*`, `typebox`) stay in
  `peerDependencies` with a `"*"` range (`test/dependencies.test.ts`).
- State that must survive `/resume` and `/tree` lives in tool-result `details` or a custom
  entry, rebuilt from the branch; a widget is derived, never authoritative
  ([`test/README.md`](./test/README.md), [`lib/surface/tui/README.md`](./lib/surface/tui/README.md)).
- Past 600 lines a module, past 400 a suite, or past 25 source modules a directory is named
  in the ratchet that owns it, at its exact height or count, which may only fall; a split
  deletes the row. The bar is a ceiling, not a shelf, and it is measured on the tip you
  present — check it again after merging `main` (`test/gates/rules/module-sizes.ts`,
  `test/gates/rules/suite-sizes.ts`).

## Docs

- One doc per audience, never a copy: `README.md`, mirrored row by row in `README.zh-CN.md`,
  and `docs/` speak to the pack's users; `CONTRIBUTING.md` and the per-area READMEs to its
  contributors ([`CONTRIBUTING.md#one-doc-per-audience`](./CONTRIBUTING.md#one-doc-per-audience)).
- A new extension or skill writes no Markdown beside its code: its page is
  `docs/extensions/<name>.md` or `docs/skills/<name>.md` on the template in
  `CONTRIBUTING.md`, with a row in `docs/_data/docs.json` and a catalog row in both entry
  READMEs ([`CONTRIBUTING.md#adding-an-extension`](./CONTRIBUTING.md#adding-an-extension)).
- A behaviour change updates its page. A branch never edits `[Unreleased]`; a release
  derives it with `bun run sync:changelog`.
- A test file is declared in `test/suite-manifest.ts`: beside the extension or `lib/`
  subsystem it covers, or a package-level contract under `test/`'s `ROOT_SUITES`
  (`test/gates/rules/layout.ts`).

## Release

[`CONTRIBUTING.md#release`](./CONTRIBUTING.md#release) is normative. Publish only through a
`publish.yml` dispatch, only after the user approves that run — an earlier approval does not
carry over — and never from a developer machine.

<!-- CODEGRAPH_START -->
## CodeGraph

In repositories indexed by CodeGraph (a `.codegraph/` directory exists at the repo root), reach for it BEFORE grep/find or reading files when you need to understand or locate code:

- **MCP tool** (when available): `codegraph_explore` answers most code questions in one call — the relevant symbols' verbatim source plus the call paths between them, including dynamic-dispatch hops grep can't follow. Name a file or symbol in the query to read its current line-numbered source. If it's listed but deferred, load it by name via tool search.
- **Shell** (always works): `codegraph explore "<symbol names or question>"` prints the same output.

If there is no `.codegraph/` directory, skip CodeGraph entirely — indexing is the user's decision.
<!-- CODEGRAPH_END -->
