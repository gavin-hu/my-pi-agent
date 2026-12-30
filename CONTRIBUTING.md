# Contributing

`my-pi-agent` is a Pi package of extensions, themes, skills, and shared helpers. A short
user-facing overview lives in [`README.md`](./README.md).

## Before you start

- Install [Bun](https://bun.sh) and put `git` on `PATH`.
- For a large change, open an issue so the approach is agreed.

## Checks

```bash
bun install                 # once per worktree
bun run check               # the run: format, types and the test suite
```

Write the change whole, then run `bun run check` once. A fresh worktree's first gate can be cold
because the type check's cache is incremental, so rerun it if the first run is red there. A red
names its step and file — `bun test --timeout=60000 <path>` confirms or clears it, and one that
passes alone was load.

| Command | What it does |
|---|---|
| `bun run format` | Rewrite formatting with Biome |
| `bun run check:format` | Check formatting with Biome |
| `bun run check:types` | `bun check --no-script -i` for the root and both e2e projects (Bun's type checker; caches under `.pi/cache/`) |
| `bun test --timeout=60000` | The tests alone, serially with the gate's case budget |
| `bun test --timeout=60000 <dir>` | One slice — `bun test --timeout=60000 packages/pi-bytefly/extensions/plan/` |
| `bun run --filter web-e2e install:browsers` | Install Playwright's pinned Chromium (`--with-deps` on Linux adds its system libraries) |
| `bun run e2e` | All three invocations — fast TUI, real-git TUI, and Playwright-driven web |
| `bun run e2e:tui` | The fast headless terminal suite in `tui-e2e/` (`tests/*/*.e2e.ts`; no git, no network, no model) |
| `bun run e2e:tui:real-git` | The serial real-git terminal integration in `tui-e2e/tests/real-git.e2e.ts` |
| `bun run e2e:web` | The whole browser suite in `web-e2e/` |
| `bun run e2e:web -- --shard=1/4` | One shard of the browser suite (CI runs shards 1–4) |
| `bun run e2e:web -- tests/journeys/plan-review/drafts.e2e.ts` | One browser spec by path |
| `bun run e2e:web -- --grep <pattern>` | Browser cases whose title matches a pattern |
| `bun run e2e:web -- --workers=2` | Pin the worker count (Playwright's default is half the CPUs) |
| `bun run e2e:web -- --ui` | Playwright UI mode; use `--debug` or `--headed` for one headed case |
| `bun run e2e:visual` | The visual matrix in the pinned Playwright container |
| `bun run e2e:visual:update` | Regenerate the visual baselines in the pinned Playwright container |

Cross-pack and packaging checks live at the repository root under `scripts/` — the release
table, the publish stager, the packaged skill surface, the page mount scan and extension
isolation — so `packages/pi-bytefly` ships and tests standalone; a suite that reads a sibling
pack or the root manifests belongs there rather than in a pack.

The landing gate is the direct chain `bun run check`: format, types and the whole test suite
serially, the same command CI runs. The e2e suites live in `tui-e2e/` and `web-e2e/` — `*.e2e.ts`
for the smoke and journey cases, plus `*.visual.ts` for the visual matrix — outside `bun run
check`'s discovery, and run as separate ubuntu CI jobs: `e2e tui` needs no browser, while `e2e
web` runs the smoke and journey projects as four `--shard=<n>/4` matrix jobs, each installing
Playwright's pinned Chromium with `bun run --filter web-e2e install:browsers --with-deps`; the
visual project runs in its own `e2e visual` job inside the pinned Playwright container. The web
suite fails loudly when Chromium is absent.

The visual baselines live in one platform-neutral set under
`web-e2e/tests/visual/__screenshots__/` and are a pixel-for-pixel comparison, so they are
generated and compared only in `mcr.microsoft.com/playwright:v1.66.0-noble` — the tag matching
`web-e2e`'s exact `@playwright/test` version. Run `bun run e2e:visual` to check them and
`bun run e2e:visual:update` to refresh them after an intentional visual change; both need Docker,
and neither touches the smoke/journey projects, which still run natively with
`bun run e2e:web`.

The terminal suite runs under Node's test runner against `@microsoft/tui-test`, which needs
Node 22.18+ (or 24) for native TypeScript stripping; CI pins Node 22.19.0. CI runs both
invocations — `bun run e2e:tui` for the fast cases and `bun run e2e:tui:real-git` for the
serial real-git integration, matching `tui-e2e`'s `test` and `test:real-git` scripts — and the
real-git step runs even when the fast suite fails so both report. A failing case keeps its
per-case directory under `tui-e2e/artifacts/<case>-<session>/` (a passing case removes it):
`failure.md` is the human failure summary, `failure.json` the structured failure details, and
`trace.md`, `trace.json` and `timeline.json` the session trace (open `trace.html` to view it).
The `e2e tui` CI job uploads `tui-e2e/artifacts/` on failure as the `tui-e2e-artifacts` artifact.

Playwright runs web cases fully parallel and retries a failed case once in CI (none locally),
recording a trace on the first retry and a screenshot on failure under `web-e2e/test-results/`.
Each failing `e2e web` shard uploads that directory as an artifact; locally, add
`--retries=1` to a failing spec to capture its trace.

## Branch flow

`main` is treated as protected. Do all work on a branch in its own worktree, and enter
it before you plan: plan mode is read-only.

```bash
# Under Pi with this package loaded, call the worktree tool's enter action:
#   action "enter", name "<name>"

# Otherwise:
git worktree add .pi/worktrees/<name> -b worktree-<name>
```

Cut the branch from `origin/main`; leave it there.

`main` moves while you work. Commit as each step finishes; when it is time to land, merge
`main` into the branch (or the branch on the `main` checkout), resolve the divergence
once, and run `bun run check` on that merge. Do not replay the branch with `git rebase`:
it pays a conflict per commit for a history the `--no-ff` merge gives up anyway.

With the work committed and the merge checked, reconcile before `worktree` exits:
`remove: true, keepBranch: true` drops the clean worktree, keeps the branch, and prints
the merge command. Merge on the main checkout with `git merge --no-ff <branch>`, push,
then delete the branch: `card land` does all three. Do not replay the branch with `git rebase`:
the `--no-ff` merge gives up that history anyway.

`card land` refuses a title that names no surface when an extension directory is in the paths,
and refuses any lib-only card outright ("scope would be `lib`"); land that one by hand as
above, and the holder runs `advance <id> landed: <sha>`.

Stage explicit paths; never `git add -A`,
`git add .`, `git reset --hard`, `git checkout .`, `git clean -fd`, `git stash`, or a
force-push of `main`.

A file edit and its `git add` never share a parallel tool block — the edit truncates first, so the
commit records the file as empty.

## Commit format

```
type(scope): summary
```

`scope` names the surface a reader looks for, not the module a change happens to live
in: an extension name whenever one extension owns the change, even if all its code sits
in `lib/` — a change to the review page reads `codebase`, never `view`. A shared area
only when no extension owns it: `lib` for kit plumbing several pages consume, `test` for
suite scaffolding, `ci` for the workflows. The
changelog bullet takes the same scope, and a release derives it from that title. Keep the summary
imperative, add a short why-body for a non-trivial change, and use no emojis.

## Adding an extension

1. Add the entrypoint to the `pi` manifest of the pack that owns it, and to the root
   [`package.json`](./package.json) beside it.
2. Write capability suites beside the owning extension under `extensions/<name>/` (a suite that
   reads sibling packs or the root release table goes in root `scripts/`).
3. Add the extension to the catalog in both entry READMEs and update
   [`pi-bytefly/lib/host/tool-names.ts`](./packages/pi-bytefly/lib/host/tool-names.ts) if it shares a tool name.

## Adding a packaged skill

A skill is `skills/<name>/SKILL.md` whose frontmatter carries `name` and `description`,
plus its row in both entry READMEs.

## Pack boundary and contributions

Base does not know its facets. `@gavin-hu/pi-bytefly` must not import a sibling pack or name a
facet's tools, config sections or records in shipped source, and its tests must not read a
sibling pack's directory:
[`packages/pi-bytefly/extensions/pack-boundary.test.ts`](./packages/pi-bytefly/extensions/pack-boundary.test.ts)
holds that as a hard law with an empty allowlist, so a reintroduced facet import or name reds the
suite. Cross-pack suites belong at the repository root under `scripts/`; base-only guarantees are
verified in a tree containing only the base pack.

Facets (`pi-bytefly-code`, `pi-bytefly-team`, `pi-bytefly-wechat`) depend on base and contribute
through base's contracts over `pi.events`, so each extension keeps its own module cache:

| Contract | Base module | What a facet adds |
|---|---|---|
| Policy | [`lib/host/policy/contribution.ts`](./packages/pi-bytefly/lib/host/policy/contribution.ts) | effect rows, verb tables, plan-mode rules, routing exemptions |
| Settings | [`lib/host/settings.ts`](./packages/pi-bytefly/lib/host/settings.ts) | declarative `/bytefly` rows |
| Readiness | [`lib/host/readiness.ts`](./packages/pi-bytefly/lib/host/readiness.ts) | a project-readiness row |
| Artifacts | [`lib/host/artifacts.ts`](./packages/pi-bytefly/lib/host/artifacts.ts) | held/landed answers for a base store, plus its [`artifact-marks.ts`](./packages/pi-bytefly/lib/host/artifact-marks.ts) dotfile so a stored held name survives a session with no provider loaded |
| Footer | [`lib/surface/tui/footer-slot.ts`](./packages/pi-bytefly/lib/surface/tui/footer-slot.ts) | footer cells and their refresh |

Base owns the neutral contracts, its own tools, settings and records; a facet owns its tools,
records, config sections, pages, and the contributions above. An effect class of `record` means a
write to shared records in the agent directory. With no facet loaded every collect answers empty
and the base loop runs solo; with facets loaded base never reads their directories or names them.

## Conventions

A TUI surface is built from Pi's built-in design system and `lib/surface/tui/`, and neither
keeps its list here: [`pi-bytefly/lib/surface/tui/README.md`](./packages/pi-bytefly/lib/surface/tui/README.md) is what a screen
must do, and [`pi-bytefly/lib/README.md`](./packages/pi-bytefly/lib/README.md)'s `surface/tui/` row is every module in the kit.

Extension event hooks need no catch-all wrapper for an unexpected throw: Pi's `ExtensionRunner`
catches a handler's error and reports it through its own error path, so one failing hook does not
take the turn or the other handlers down. A handler still contains failures of its own partial
state — a listener that must settle or restore what it started — and returns `undefined` to leave
the host's default behaviour in place.

## Tool and prompt surface

Everything an extension puts in front of the model — `description`, `promptSnippet`,
`promptGuidelines`, parameter docs, injected context — is always-on context. Give each
channel one job, and never put the same instruction in two of them.

- `description`: what the tool is and what it guarantees — contract, limits, side
  effects, prerequisites. Not "use it when…".
- `promptSnippet`, required on every registered tool: the one line in the system prompt's
  Available tools list.
- `promptGuidelines`: when, when not, and in what order; one idea per bullet, imperative.
- Routing: a tool that owns a job `bash` or a built-in can also do takes its rule from
  `lib/host/routing.ts`. The owning tool's `promptGuidelines` carries `routeRule(tool)` while the
  tool is active; a `deferred` or `codemode` tool's guideline cannot render before `tool_search`
  loads it, so the `tool-guide` extension injects the same sentence into
  `systemPromptOptions.promptGuidelines` while the tool is inactive, and every such tool is in
  `ROUTES` or in `ROUTE_EXEMPT` with the reason stated. A bash result whose command a route owns
  gets one advisory reminder per offered route tool per session — never a block — using the same
  offered/active/`tool_search` context as the rule. While `codemode` is active, the `tool-guide`
  extension also names it in the session's inline-code rule and reminds a bash result that ran an
  interpreter inline once per session; its pure policy and command walks live in `advisory.ts` and
  `command.ts`, with the entry only wiring hooks.
- Parameter descriptions: meaning, default, and bounds only.
- Injected context: the current facts and the single next action, short, and matched by
  `customType` rather than by marker text.
- Tool errors: name the problem and the corrective action; a rejected call returns the
  unchanged state marked `isError`, and — where the tool declares `outputSchema` — mirrors
  the same facts in `structuredContent` with an `error` string, not only in the model's text.

The remaining fields are a contract a permission extension and the plan-mode policy read,
so keep them uniform across extensions:

- `annotations`: declare `readOnlyHint` and `openWorldHint` on every tool. A mutating tool
  also declares `destructiveHint`, and `idempotentHint` is omitted on a read-only one,
  because it only describes repeating a mutation. Missing hints default to the restrictive
  MCP values, so leaving one out is never a shortcut.
- `executionMode`: `"sequential"` on a tool that mutates session, UI, or in-memory runtime
  state, or whose calls are order-dependent; omitted (the host default, parallel) when
  calls are independent — a read, a process each call spawns, an application each call
  launches.
- `exposure` / `defaultActive`: set only when they differ from the default (`direct`,
  active on registration); `model-only`, `codemode`, `deferred`, and a tool activated later from
  `session_start` say so explicitly. A `deferred` tool is loaded by `tool_search`, so the extension
  that registers one activates `tool_search` at `session_start` through `lib/host/tool-search.ts`
  (falling back to the deferred tools themselves when the host has no `tool_search`).
- `outputSchema`: declare it exactly when the result carries a `structuredContent` mirror;
  the two are one contract, on a rejected call as well as a successful one.
- `getArgumentCompletions`: implemented for every command that takes subcommands or flags.

## One doc per audience

Do not duplicate across these:

- `README.md` — the front door: what the package is, install, the grouped catalog, and
  configuration. `README.zh-CN.md` mirrors it section for section.
- Each pack's own `README.md` — a short overview of what that package ships and needs.
- `CONTRIBUTING.md` — this file: the contributor entry point and the release.
- [`packages/pi-bytefly/lib/README.md`](./packages/pi-bytefly/lib/README.md) and the per-area
  READMEs inside its layers (`base/markdown/`, `surface/page/`, `surface/stream/`, `surface/tui/`,
  `surface/web/`) plus the team pack's board area
  ([`packages/pi-bytefly-team/extensions/team/board/README.md`](./packages/pi-bytefly-team/extensions/team/board/README.md))
  and the code pack's codebase area
  ([`packages/pi-bytefly-code/extensions/codebase/README.md`](./packages/pi-bytefly-code/extensions/codebase/README.md))
  — the deep area contracts, with no copy beside the code.

## Compatibility and stability

The public contract is what a user can depend on:

- the extension entries in each pack's `pi` manifest and the tools they register — names,
  parameters, results, `structuredContent` mirrors, annotations and `executionMode`;
- the slash commands and verbs documented in the pack READMEs, and the packaged skill and
  theme names;
- the `settings.json` and `bytefly.json` keys the pack READMEs document;
- the on-disk records under Pi's agent directory — memory, plans and ledger, board cards,
  the team/session bus, jobs and WeChat state — including their schema versions and migration
  rules;
- the five published npm names and the lockstep version they share.

`@gavin-hu/pi-bytefly/lib/…` is the lockstep library the published packs import from each
other; it is not a user-facing API. Anything not named above is internal and may move without
a major release.

From `1.0.0`, the five names follow semantic versioning together:

- Patch releases fix behaviour without changing the public contract.
- Minor releases may add tools, commands, optional parameters, optional config keys and new
  record versions while old records stay readable.
- Removing or renaming a public surface, making an optional field required, or breaking a
  documented result or record format waits for the next major release.

A deprecated surface is announced under `Deprecated` in `CHANGELOG.md` and stays working for
at least one minor release before a major removes it; the removal names its replacement or
migration. Security fixes and an incompatible upstream Pi release may shorten that window, but
the change and its migration are still stated in the changelog. A record written by a newer
schema is refused rather than rewritten; an older one is read or migrated without loss.

The supported Pi host floor is `1.12.0`: the gate runs against the locked Pi peers, while the
weekly `compat` job runs the same gate against the newest published peers. Host packages stay
`"*"` in `peerDependencies` because Pi supplies them; raising the documented floor is a minor
change and is announced in the changelog and the base pack README.

## Release

`main` is installable as a git Pi package, and every release is published to npm. A
release is an annotated `vX.Y.Z` tag on `main` plus a matching GitHub release whose body
is the changelog section.

Publishing runs in
[`.github/workflows/publish.yml`](./.github/workflows/publish.yml): a dispatch of the
tag, an environment approval, the same `bun run check` gate CI runs, and `npm publish --provenance` for
each name `.github/stage-packages.ts` wrote first, since npm never packs above a package
root. The job authenticates over OIDC, so no publish token is stored. Read
[one-time setup](#one-time-publish-setup) first.

1. Work on a branch in a worktree (see [the branch flow](#branch-flow)).
2. Land the version:
   - Derive the `Unreleased` window since the last tag from the landed cards and commits;
     branches never edit `[Unreleased]`. Read the derived bullets and gaps: no bullet may
     describe a state reverted in the same window.
   - One subsection set in Keep a Changelog's order — `Added`, `Changed`, `Deprecated`,
     `Removed`, `Fixed`, `Security` — with nothing empty, no repeated or out-of-order or
     unknown subsection, and no second bullet opening on one scope with the same sentence as the
     first.
   - Bump `version` in all five manifests together —
     [`packages/pi-bytefly/package.json`](./packages/pi-bytefly/package.json) and its three
     facet packs plus [`package.json`](./package.json) — along with the four workspace
     entries in `bun.lock`; every name carries the same number, held by
     [`scripts/release.test.ts`](./scripts/release.test.ts). Move the derived `Unreleased`
     entries in [`CHANGELOG.md`](./CHANGELOG.md) under `## [X.Y.Z] - YYYY-MM-DD`, leave
     `[Unreleased]` in place and empty, and repoint the link refs at its foot.
   - Bump every `@vX.Y.Z` install pin in the same commit — both entry READMEs.
   - From `1.0.0`, check the change against [Compatibility and stability](#compatibility-and-stability):
     removing or breaking a public surface is a major release, not a minor or patch.
3. Run `bun run check` — commit as `chore(release): X.Y.Z`, and land the card/branch on
   `main` (merge, push, delete the branch, as in [the branch flow](#branch-flow)).
4. Tag `main`'s HEAD and push the tag with `main` — one push after the landing, never before it:

   ```bash
   git tag -a vX.Y.Z -m "vX.Y.Z"
   git push origin vX.Y.Z main
   ```

   A `main` that arrives without its tag is not a complete release; re-running the job after
   the tag is pushed clears that.

5. Create the GitHub release from that changelog section: extract the `## [X.Y.Z]` section
   from [`CHANGELOG.md`](./CHANGELOG.md) to a notes file, then

   ```bash
   gh release create vX.Y.Z --title X.Y.Z --notes-file <path-to-section>
   ```

6. Dispatch the publish, only after the user approves that run — a publish is irreversible
   and public, and approval earlier does not carry over. The run then waits for the `npm`
   environment review:

   ```bash
   gh workflow run publish.yml -f version=X.Y.Z -f confirm=X.Y.Z -f names=<npm-name>
   gh run watch "$(gh run list --workflow publish.yml --limit 1 --json databaseId --jq '.[0].databaseId')"
   ```

   Omit `names` to publish every staged name, or list a comma-separated subset. The run
   checks out `vX.Y.Z` and publishes with `--provenance`. There is no local publish path:
   `publishConfig.provenance` is `true` in every pack, so a developer-machine publish fails
   instead of shipping an unsigned tarball. `publishConfig.access` is `public`, and the
   workflow names the registry.

After releasing an older version, run `gh release edit vX.Y.Z --latest` on the newest tag,
which a draft does not change.

If the tagged tree is broken and nothing is published yet, move the tag onto the fix
(`git push --force-with-lease origin vX.Y.Z`, then recreate the notes) — the tag is the
artifact. After a dispatch the version is public, so the fix is the next version; read that
window first, because one with feature bullets is a mis-numbered minor.

### One-time publish setup

1. **npmjs.com** → each of the five packages → Settings → Trusted publishing → GitHub
   Actions: organization `gavin-hu`, repository `my-pi-agent`, workflow `publish.yml`,
   environment `npm`, and tick **Allow npm publish** — an entry created after 2026-09-03
   defaults to stage-publish only and would reject the workflow. The first publish must
   succeed within two days, or the entry expires and has to be recreated.
2. **GitHub** → Settings → Environments → create `npm` and add a required reviewer. That
   reviewer is the per-release approval, and the workflow names the version twice, so a
   dispatch copied from the previous release fails on the confirmation.
3. After the first successful run, set each package's access to **Require two-factor
   authentication and disallow tokens**: trusted publishing keeps working over OIDC, and a
   leaked token stops being a publish path. The setup needs npm CLI 11.5.1+ and Node 24
   (npm 11); the workflow pins Node 24.

### When a publish fails

npm checks no setup when saved: a wrong entry is a credential error, and an entry cannot be
edited — delete it and create it again, up to ten per package. Fix it and re-dispatch:
`names` selects packages; names already at that version skip.
