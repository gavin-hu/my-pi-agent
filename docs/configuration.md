# Configuration

Most extensions need no configuration. Everything that can be changed lives
under one top-level section of one document, `bytefly.json`, named for its
owner or the concept it holds — bytefly itself owns three (`price`, `notify`,
`chrome`).

This page is the how-to: where a setting lives and how to change it. Every key,
with its type, default, and bounds, is in
[the configuration reference](./configuration-reference.md).

## Contents

- [Where a setting lives](#where-a-setting-lives)
- [Change a setting](#change-a-setting)
- [What people usually change](#what-people-usually-change)
- [Migrating from older versions](#migrating-from-older-versions)
- [Environment variables](#environment-variables)
- [State](#state)
- [Related docs](#related-docs)

## Where a setting lives

A value resolves in three layers, each later one over the previous:

1. the loader's built-in default;
2. `<agent-dir>/bytefly.json` — the global document, in Pi's agent directory
   (`PI_CODING_AGENT_DIR`, usually `~/.pi/agent`);
3. `<cwd>/.pi/bytefly.json` — the project document.

A key set in the project file overrides the same key from the global file; a key
the project file leaves out keeps the global value. `worktree` is the exception:
it reads its project document from the repository root, not the effective working
directory, so the setting follows the checkout rather than a worktree inside it.

**The three layers, and the screen that writes into two of them.**

```mermaid
flowchart TD
  D["built-in defaults"] --> G["global file · agent dir"]
  G --> P["project file · .pi"]
  P --> E["effective value"]
  S["/bytefly settings"] -.-> G
  S -.-> P
```

Read it top to bottom: a value falls through the defaults and the two files, and
the last file that states it wins; the settings screen writes a single key into
whichever file the scope selector names.

| Scope | File | Applies to | Written by |
|---|---|---|---|
| Global | `<agent-dir>/bytefly.json` | every session on this machine | the settings screen's **Global** scope, or a hand edit |
| Project | `<cwd>/.pi/bytefly.json` | this project (for `worktree`, the repository root) | the settings screen's **Project** scope, or a hand edit |

Three exceptions are worth knowing:

- **Pi's own settings.** The **Startup screen** and **Theme** rows write Pi's
  `settings.json` rather than `bytefly.json`, and are Global only because Pi
  exposes no project scope for them. The screen keeps both rows listed in
  **Project** and draws them disabled, tagged `· Global`, so the catalogue reads
  the same in both scopes and `Space` says where the change belongs. The other Pi
  preferences the screen once carried — output padding and the hardware cursor —
  stay in Pi's own `/settings`.
- **One key at a time.** The screen writes only the key you changed, preserving
  every sibling, other section, and metadata key.
- **Metadata.** `$schema` and `version` are ignored by the loaders: `migrate:config`
  stamps `version` when it is missing, and nothing warns about it. See
  [Document metadata](./configuration-reference.md#document-metadata).

A missing or malformed document is ignored, so a broken file never blocks a
session; the settings screen shows the defaults instead.

## Change a setting

Two ways in, and the same two destinations.

**Which control, and which file.**

```mermaid
flowchart TD
  Q1{"Changed from a screen?"} -->|yes| R["/bytefly settings"]
  Q1 -->|no| F["the section table"]
  R --> Q2{"Which scope, or file?"}
  F --> Q2
  Q2 -->|this project| PP["project .pi/bytefly.json"]
  Q2 -->|all projects| GG["global agent dir/bytefly.json"]
```

If the row exists in `/bytefly settings`, change it there: the screen validates
the value and writes one key. If it does not, edit the section's table below in
the file for the scope you want, and the next session reads it.

**From the settings screen.**

1. Run `/bytefly settings` (`/bytefly`, then `→`, opens the same section).
2. The scope opens on **Project** in a trusted project, and on **Global** in one
   Pi does not trust — the only scope a project file can be written in. `s`
   switches between them, and the tab row's right edge says which one writes.
3. Move with `↑`/`↓`, then `Space` or `Enter` to change the value: a switch
   toggles, a choice cycles, and a text row opens an editor saved with `Enter`.
4. `u` removes the key so its default applies again; it refuses for **Startup
   screen** and **Theme**, which are Pi's own rows, and for a Project row that
   only inherits Global. `J` shows the stored section as JSON.
5. Close the screen and accept the reload it offers.

**By hand.**

1. Open `<agent-dir>/bytefly.json` for every project, or `<cwd>/.pi/bytefly.json`
   for one. Create the file if it does not exist.
2. Put the key under its section, as a dotted path flattened into nested objects:

   ```json
   {
     "version": 1,
     "chrome": { "rail": "│" },
     "job": { "wakeOnFinish": true }
   }
   ```

3. Save valid JSON; a malformed file is ignored.
   The next session picks the value up.

## What people usually change

| I want to… | Where |
|---|---|
| get a desktop alert when a turn, a job, or a question needs me | **Desktop notifications** in `/bytefly settings` |
| see costs in another currency | **Currency** in `/bytefly settings` |
| set the cost precision after choosing a currency | [`price.currency.decimals`](./configuration-reference.md#price--cost-calculation) |
| change the rail glyph beside tool results | [`chrome.rail`](./configuration-reference.md#chrome--transcript-chrome) |
| put a label on a hidden thinking run, or none at all | [`chrome.thinking`](./configuration-reference.md#chrome--transcript-chrome) |
| use the light palette, or follow the system's preference | **Theme** in `/bytefly settings`, or `theme` in Pi's own settings |
| keep more snapshots, or turn off the pre-restore one | [`rewind.max`](./configuration-reference.md#rewind--snapshots), [`rewind.safetySnapshot`](./configuration-reference.md#rewind--snapshots) |
| wake the agent when a job finishes, or keep jobs after exit | **Resume after a job**, [`job.detachedByDefault`](./configuration-reference.md#job--background-jobs) |
| wake the agent on a watcher match | [`watch.wakeOnMatch`](./configuration-reference.md#watch--file-and-command-watchers) |
| stop injecting memory notes | [`memory.inject`](./configuration-reference.md#memory--durable-notes) |
| choose the worktree base, branch prefix, fetch, or prune age | [`worktree`](./configuration-reference.md#worktree--isolated-worktrees) |
| pin the port every page of a session shares, so a bookmarked URL survives a restart | [`serve`](./configuration-reference.md#serve--the-sessions-page-server) |
| use a self-hosted search service or a Brave key | [`web-access`](./configuration-reference.md#web-access--search-and-fetch) |
| change document read limits | [`file-read`](./configuration-reference.md#file-read--document-and-spreadsheet-extraction) |
| raise the board's WIP limits, say who signs and whether a check may be waived, or say who is on the team | **Plan limit**, **Execute limit**, **Who signs**, **Spot-check waiver**, **Teammates** in `/bytefly settings`, or [`board`](./configuration-reference.md#board--the-shared-feature-board) and [`team`](./configuration-reference.md#team--the-projects-own-team) |

`/bytefly settings` is a shortlist of the preferences a session changes — sixteen
rows across five headings (Setup, Notifications, Session, Board, and Team), named in
bold above. Everything else — the tuning numbers, the
cosmetic labels, and the settings Pi's own `/settings` owns — is the file or Pi's
screen; the full list is on
[the configuration reference](./configuration-reference.md).

## Migrating from older versions

Before the shared document, each extension read its own `<name>.json`
(`document.json`, `jobs.json`, `web-access.json`, …). The migration ships with the
repository rather than with the published package — `scripts/` is not in the tarball
`pi install npm:` unpacks — so run it from a checkout, once per machine and per
repository:

```bash
git clone https://github.com/gavin-hu/my-pi-agent && cd my-pi-agent && bun install
bun run migrate:config --project <repo-root>   # --dry-run previews, --keep keeps the old files
```

It moves each legacy file into its section, renames an already-migrated
`document` section to `file-read`, moves bytefly's former top-level
`currency`/`rates`/`peak` under `price`, retires the `board.lead` and `team.lead` keys
no loader reads any more, stamps `version`, and deletes the legacy
files. It skips an existing section and refuses to touch a malformed document,
so it is safe to re-run. It reads the same agent directory an installed `pi`
writes, so the checkout migrates what the package left behind.

## Environment variables

Three variables change how the package runs; the `PI_WORKTREE_*` ones are set by
the extension and need no attention.

**You set these.**

| Variable | Meaning |
|---|---|
| `PI_DISABLED_EXTENSIONS` | Comma- or whitespace-separated extension names to load without; case-insensitive, unknown names ignored. |
| `PI_OFFLINE` | Turns off Pi's automatic network activity; `bytefly`'s update check reads it too, so an offline session makes no package-update or version request. |
| `PI_CODING_AGENT_DIR` | The agent directory the global document resolves against. |

**The package sets these.**

| Variable | Meaning |
|---|---|
| `PI_WORKTREE_ROOT` | The effective working directory while a worktree is active. |
| `PI_WORKTREE_BRANCH` | The worktree's branch name. |
| `PI_WORKTREE_MAIN` | The main checkout path, used by exit and prune. |

Do not set those by hand: they describe the session to its child processes.

## State

A per-repository store under the agent directory is filed by the repository's identity, which
two machines can compute alike from the remote URL or, failing that, the history's first commit; a
repository with neither is filed by its path, and that key means this machine only. Nothing reads
across the two yet: which stores are shared is a decision each one makes.

### The agent directory

`lib/storage.ts` reserves these names and `test/drift.test.ts` holds this table to it, in both
directions: a row here the code does not reserve fails, and so does a row whose `Written by` names an
extension the code does not. A store is state, so it is created `0700` with `0600` files; a directory
in this table with mode `—` is not this package's to narrow. There is no migration: an older `0755`
store narrows on its next write.

| Path | Holds | Written by | Mode |
|---|---|---|---|
| `bytefly.json` | the global document, one section per extension | `bytefly`'s settings screen | `—` |
| `memory.md` | global notes, injected into every run | [`memory`](./extensions/memory.md) | `0600` |
| `agents/` | agent definitions a subagent may run | you | `—` |
| `presence/` | this machine's own state, which a sync client must not replicate: one board's write lock per repository identity, and the host identity its bus records name | [`board`](./extensions/board.md), [`session-bus`](./extensions/session-bus.md) | `0700` |
| `repos/` | one directory per repository: its board, plans, session-bus, jobs, memory store and worktree registry | [`board`](./extensions/board.md), [`plan`](./extensions/plan.md), [`session-bus`](./extensions/session-bus.md), [`job`](./extensions/job.md), [`memory`](./extensions/memory.md), [`worktree`](./extensions/worktree.md) | `0700` |
| `wechat/` | the bridge's credentials, cursor and media | [`wechat`](./extensions/wechat.md) | `0700` |
| `bytefly/` | the update check's cached answer | [`bytefly`](./extensions/bytefly.md) | `—` |

The `wechat` extension keeps runtime state under `<agent-dir>/wechat/`:
`credentials.json` (mode `0600`, the one stored account this bridge runs),
`state.json` (the poll cursor, the one conversation's reply token and last
inbound time, and the recent message ids used to ignore a replay), `media/`
(downloaded inbound files, pruned once they pass `mediaRetentionDays`), and
`poller.lock` (one runtime owns the account at a time). This is login and runtime
state, not configuration; [each extension's page](./extensions/README.md) names
the files it writes.

### The project `.pi` directory

Pi reads a fixed set of names from a project's `.pi` — `settings.json`, `mcp.json`,
`SYSTEM.md`, `APPEND_SYSTEM.md`, `extensions/`, `skills/`, `prompts/`, `themes/` — and this
package adds one document and one directory per concept beside them. Every path either side
writes, and whether it can be deleted:

| Path | Holds | Written by | Safe to delete |
|---|---|---|---|
| `settings.json` | Pi's project settings, resource paths, and package declarations | `pi install --local`, or the settings screen's **Startup screen** and **Theme** rows | no — the project's packages go with it |
| `bytefly.json` | this project's overrides, one section per extension | `bytefly`'s settings screen (**Project** scope), or a hand edit | no |
| `worktrees/` | managed checkouts, each on its own branch | [`worktree`](./extensions/worktree.md) | not while one is live; it prunes its own |
| `agents/` | project agents, read-only | you | no |
| `cache/` | the typecheck's build info and the gate's lock | `bun run check` | yes — the next run rewrites it |
| `tmp/` | scratch a one-off probe or script writes | you | yes — it is scratch |

An extension that needs state adds a directory named for its concept and creates it on first
use, so a listing of `.pi` is a manifest of who wrote what; `bytefly.json` is the only root-level
file this package adds, and it does not grow. A project decides for itself which of these it
shares, in its own `.pi/.gitignore` — the documents above are the ones to keep out of a commit.
Nothing hand-authored belongs in it: a one-off probe script belongs in `tmp/`, which
`.pi/.gitignore` ignores; one that imports nothing from this checkout belongs in a system
temporary directory.

## Related docs

| Topic | Document |
|---|---|
| Changing settings on screen, for a user | [`bytefly`](./extensions/bytefly.md) |
| Trust boundaries around state and credentials | [Security](./security.md) |
| One extension's own configuration section | [each extension's page](./extensions/README.md) |
