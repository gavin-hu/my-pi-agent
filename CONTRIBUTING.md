# Contributing

`my-pi-agent` is a Pi package of extensions, themes, skills, and shared helpers. The user
documentation is in [`docs/`](./docs/), which GitHub Pages builds.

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
| `bun run check:types` | `tsc --noEmit` for the root and both e2e projects (the root is incremental into `.pi/cache/`) |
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

A file edit and its `git add` never share a parallel tool block —
[`docs/troubleshooting.md`](./docs/troubleshooting.md) names the symptom.

## Commit format

```
type(scope): summary
```

`scope` names the surface a reader looks for, not the module a change happens to live
in: an extension name whenever one extension owns the change, even if all its code sits
in `lib/` — a change to the review page reads `codebase`, never `view`. A shared area
only when no extension owns it: `lib` for kit plumbing several pages consume, `docs` for
prose no extension owns, `test` for suite scaffolding, `ci` for the workflows. The
changelog bullet takes the same scope, and a release derives it from that title. Keep the summary
imperative, add a short why-body for a non-trivial change, and use no emojis.

## Adding an extension

1. Add the entrypoint to the `pi` manifest of the pack that owns it, and to the root
   [`package.json`](./package.json) beside it.
2. Write capability suites beside the owning extension under `extensions/<name>/`.
3. Write `docs/extensions/<name>.md` on the page template below, add its row to
   `docs/_data/docs.json`, and list it in `docs/extensions/README.md`. Nothing is written
   beside the code.
4. Add the extension to the catalog in both entry READMEs — its row is the page's own
   `docs/_data/docs.json` summary, mirrored in `README.zh-CN.md` — and update
   [`pi-bytefly/lib/host/tool-names.ts`](./packages/pi-bytefly/lib/host/tool-names.ts) if it shares a tool name.

## Writing an extension page

Every extension has one page, `docs/extensions/<name>.md`, listed in
[`./docs/extensions/README.md`](./docs/extensions/README.md) and written for a reader who
uses the pack, not for someone changing it. The page keeps the shape below: no contributor
section, every section present, and no more than 160 lines.

1. `# <name> — <tagline>`, a sentence or three, and the hero image when it has one.
2. `## What you can do` — a table, `| What you want | What to do |`, one row per thing
   the reader wants, most-wanted first. Every tool and command the extension registers
   appears somewhere on the page.
3. `## Try it` — the shortest path to seeing it work: one or two commands, or a sentence
   to type, and a link to the tutorial.
4. `## Reference` — actions, keys, routes, where its state lives in the reader's spelling
   (`~/.pi/agent/…`), and what it refuses.
5. `## Limits` (optional) — what it will not do, and the two or three edges a reader hits.
6. `## Settings` (optional) — the keys they are most likely to change, a link to the
   configuration reference, and how to switch the extension off.
7. `## Learn more` — at least one relative link onward.

A flow that needs a walkthrough gets one page in `docs/tutorials/` and a link, rather
than growing the page into a manual.

## Adding a packaged skill

A skill is `skills/<name>/SKILL.md` whose frontmatter carries `name` and `description`,
plus its row in both entry READMEs' skill tables. It ships the reader's page too,
`docs/skills/<name>.md`, on the template above — a skill registers no tool, so its page
names `/skill:<name>` and how the skill starts instead of a tool table — listed in
[`docs/skills/README.md`](./docs/skills/README.md) and in `docs/_data/docs.json`.
Keep the page set, the template's order, and the 120-line cap.

## Conventions

A TUI surface is built from Pi's built-in design system and `lib/surface/tui/`, and neither
keeps its list here: [`pi-bytefly/lib/surface/tui/README.md`](./packages/pi-bytefly/lib/surface/tui/README.md) is what a screen
must do, and [`pi-bytefly/lib/README.md`](./packages/pi-bytefly/lib/README.md)'s `surface/tui/` row is every module in the kit.

## Tool and prompt surface

Everything an extension puts in front of the model — `description`, `promptSnippet`,
`promptGuidelines`, parameter docs, injected context — is always-on context. Give each
channel one job, and never put the same instruction in two of them.

- `description`: what the tool is and what it guarantees — contract, limits, side
  effects, prerequisites. Not "use it when…".
- `promptSnippet`, required on every registered tool: the one line in the system prompt's
  Available tools list.
- `promptGuidelines`: when, when not, and in what order; one idea per bullet, imperative.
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
  active on registration); `model-only`, `codemode`, and a tool activated later from
  `session_start` say so explicitly.
- `outputSchema`: declare it exactly when the result carries a `structuredContent` mirror;
  the two are one contract, on a rejected call as well as a successful one.
- `getArgumentCompletions`: implemented for every command that takes subcommands or flags.

## One doc per audience

Do not duplicate across these:

- `README.md` — the front door: what the package is, install, the grouped catalog,
  configuration, and links onward. `README.zh-CN.md` mirrors it section for section; deep
  docs stay English until a translation owner exists.
- `docs/` — the site GitHub Pages builds: one walkthrough per flow in `tutorials/`, the
  concepts no extension owns, and one page per extension and skill on the template above.
  Its navigation is `docs/_data/docs.json`, so a new page is a row there.
- `CONTRIBUTING.md` — this file: the contributor entry point and the release.
- [`packages/pi-bytefly/lib/README.md`](./packages/pi-bytefly/lib/README.md) and the per-area
  READMEs inside its layers (`base/markdown/`, `record/board/`, `record/team/`,
  `surface/page/`, `surface/stream/`, `surface/tui/`, `surface/web/`) — the deep area
  contracts, with no copy beside the code.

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
     entries in `bun.lock`; every name carries the same number. Move the derived `Unreleased`
     entries in [`CHANGELOG.md`](./CHANGELOG.md) under `## [X.Y.Z] - YYYY-MM-DD`, leave
     `[Unreleased]` in place and empty, and repoint the link refs at its foot.
   - Bump every `@vX.Y.Z` install pin in the same commit — both entry READMEs and
     [`docs/install.md`](./docs/install.md).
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
