# AGENTS.md

`@gavin-hu/my-pi-agent` is one Pi package — extensions, skills, and themes — the all-in-one
over four packs, and on npm the compatibility install for anyone already on it. The root
`package.json`'s `pi` manifest is the git-install surface and the tree's own definition; the
four packs under `packages/` each carry their own manifest and files.

[`CONTRIBUTING.md`](./CONTRIBUTING.md) owns the workflow — branch flow, checks, commit
format, page templates, tool fields, one doc per audience, release — and
[`pi-bytefly/lib/README.md`](./packages/pi-bytefly/lib/README.md) owns its area. This file
states the rules an agent breaks first.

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

Write the change whole, then verify it once: verification is a run at the end, not a loop
between edits.
[`CONTRIBUTING.md#checks`](./CONTRIBUTING.md#checks) holds the commands.

- `bun install` once per worktree; Bun is the package manager (`bun.lock`, installed frozen
  in CI).
- `bun run check` is the run: format, types and the test suite with its 60 s case budget. Run
  it once when the branch is coherent, and again only on the merge with `main`
  ([`#land`](#land)) — a document or an asset owes the same gate. The card's `verify` is the
  run a review and a land see, so it names `bun run check` and not a suite alone.
- A red names its step and its file, so localise it with `bun test --timeout=60000 <path>` —
  the same file at the same budget, seconds — or `bun test --timeout=60000 <dir>/` for its
  area. A first red in a fresh worktree can be the type check's cache, which is incremental
  into `.pi/cache/`. A red the named file passes alone is load, not code: rerun it by itself
  before believing it, and say so in the handover.
- There is no linter: keep `any`, `TODO`, a suppression comment and commented-out code out of
  source, and keep `mock.module`, a real timer and a wall-clock read out of tests.

## Land

A landing is a merge, not a rebase and not a release.

- Merge `main` into the branch, resolve the divergence once, and run `bun run check` on
  that merge — a green branch alone is not a green landing.
- Merge on the `main` checkout with `git merge --no-ff <branch>`, push, and delete the
  branch ([`CONTRIBUTING.md#branch-flow`](./CONTRIBUTING.md#branch-flow)).

## Invariants

- An extension factory only registers. Long-lived work starts in `session_start`, and its
  `session_shutdown` handler returns without awaiting: a handler that returns a promise can
  wedge `/reload` and `/resume`.
- An extension never imports another extension's modules, and `lib/` stays value-only —
  Pi loads each extension with its own module cache, so module-level state is one copy per
  entry.
- The `lib/` layers are its paths, low to high: `base`, `host`, then `record/`'s own rungs —
  `session`, `store`, `goal`/`todo`/`plans` at one height, `board`, `team`, `workflow` — then
  `surface`. An import reaches its own rank or any rank below; an extension reaches the domain
  only through `WORKFLOW_PUBLIC`.
  `base/` is the floor and is pure: no Pi and no I/O, so `files`, `timers` and `git` live in
  `host/` (the machine) — a floor that read a file could not be lifted out of this package.
- A `lib/` module's home is derived from who reaches it: two entries share it, one entry
  owes it to that entry, and a module only a suite reaches belongs with that suite.
- A runtime dependency loads with `import()` inside the function that needs it, never at an
  extension's module scope; host packages (`@earendil-works/pi-*`, `typebox`) stay in
  `peerDependencies` with a `"*"` range.
- State that must survive `/resume` and `/tree` lives in tool-result `details` or a custom
  entry, rebuilt from the branch; a widget is derived, never authoritative
  ([`pi-bytefly/lib/surface/tui/README.md`](./packages/pi-bytefly/lib/surface/tui/README.md)).

## Docs

- One doc per audience, never a copy: `README.md`, mirrored row by row in `README.zh-CN.md`,
  and `docs/` speak to the pack's users; `CONTRIBUTING.md` and the per-area READMEs to its
  contributors ([`CONTRIBUTING.md#one-doc-per-audience`](./CONTRIBUTING.md#one-doc-per-audience)).
- A new extension or skill writes no Markdown beside its code: its page is
  `docs/extensions/<name>.md` or `docs/skills/<name>.md` on the template in
  `CONTRIBUTING.md`, with a row in `docs/_data/docs.json` and a catalog row in both entry
  READMEs ([`CONTRIBUTING.md#adding-an-extension`](./CONTRIBUTING.md#adding-an-extension)).
- A behaviour change updates its page. A branch never edits `[Unreleased]`; a release
  derives it.
- A test file is declared by its path, beside the extension or `lib/` subsystem it covers.

## Release

[`CONTRIBUTING.md#release`](./CONTRIBUTING.md#release) is normative. A release bumps all five
manifests, the four workspace entries in `bun.lock` and the five install pins in the two entry
READMEs plus `docs/install.md`, lands the `chore(release): X.Y.Z` commit on `main`, tags
`vX.Y.Z` after the landing, writes the GitHub release from the changelog section, and publishes
the five names from that tag through `.github/workflows/publish.yml` with provenance. The
one-time trusted-publisher and `npm` environment setup is in that section; publishing is never
done from a developer machine.

<!-- CODEGRAPH_START -->
## CodeGraph

In repositories indexed by CodeGraph (a `.codegraph/` directory exists at the repo root), reach for it BEFORE grep/find or reading files when you need to understand or locate code:

- **MCP tool** (when available): `codegraph_explore` answers most code questions in one call — the relevant symbols' verbatim source plus the call paths between them, including dynamic-dispatch hops grep can't follow. Name a file or symbol in the query to read its current line-numbered source. If it's listed but deferred, load it by name via tool search.
- **Shell** (always works): `codegraph explore "<symbol names or question>"` prints the same output.

If there is no `.codegraph/` directory, skip CodeGraph entirely — indexing is the user's decision.
<!-- CODEGRAPH_END -->
