# @gavin-hu/pi-bytefly

bytefly's base pack: the core loop — plan before you write, delegate to specialist processes,
keep the checkout safe in a worktree, remember across sessions, and reach the web and your
files — plus the shared library every facet builds on.

![A Pi terminal session wearing bytefly: the header mark, a new session, and the prompt and reply](../../site/assets/screens/bytefly-warm.webp)

## Install

Requires a working [Pi](https://pi.dev). Install one name, not several — every facet pulls this
base in on its own:

```bash
pi install npm:@gavin-hu/pi-bytefly        # the base alone
pi install npm:@gavin-hu/my-pi-agent       # all four packs, one install
```

`@gavin-hu/pi-bytefly-code`, `@gavin-hu/pi-bytefly-team`, and `@gavin-hu/pi-bytefly-wechat`
depend on this pack, so installing any of them brings the shared library, `serve`, and these
extensions with it. Then, from inside Pi, `/bytefly` opens the settings center.

On a fresh install the screenshots' look is the package default: bytefly's `bytefly-warm` palette
and header apply without writing Pi's settings, and an explicit theme or `quietStartup` still
wins. Run `/bytefly` to change the look, the currency and the other preferences.

In a new project there is no setup command to type: the session starts with the derived project
readiness, a TUI notice names up to three blockers, and the agent sees the unmet rows in its
context. The first write in a plain directory asks to initialize git on `main` with a baseline
commit; if `git` is missing from `PATH`, readiness reports that blocker and asks for the install
instead of offering an initialization that cannot run. The `project` tool lets the agent confirm
the same git activation (or an unborn repository's baseline) and record the project check in
`project.check` after one confirmation.
The `init` skill can be invoked by the agent to draft `AGENTS.md` (or with `/skill:init`).
`/skill:doctor` prints the full read-only checklist, and a second session on the same repository
gets one offer to join the round.

## What it ships

The eighteen extensions:

- `serve` — the session's one loopback server, shared by every browser surface.
- `question` — a question with labelled options, answered before the turn continues.
- `todo` — the task list (`/todos`), one item in progress, in one line.
- `goal` — the session's objective (`/goal [<objective> | done | clear | help]`), kept in view
  and restated each turn.
- `plan` — read-only planning (`/plan [<task>]`, or `--plan` at launch) and a plan you approve
  before anything is written; `/plans` lists the stored ones (`S` sweeps stale plans and orphan
  repository stores), and a present serves the review page on the session's port.
- `subagent` — a task delegated to a specialist process, one run or a declared graph of steps.
- `job` — long commands in the background (`/jobs`), and watchers over what they print.
- `pending` — one notice for what the session owes the model, and how to expand it.
- `web-access` — web search, and a page fetched as readable text.
- `file-read` — text out of a PDF, DOCX, or XLSX.
- `code` — read-only CodeGraph queries (symbols, source, callers, impact, affected tests) over a
  checkout-local index, with internal consent-based init and dirty-aware sync.
- `git` — the repository as one surface: seventeen verbs, a worktree (`/worktree`), and the undo
  (`/rewind`).
- `file-open` — a file or directory opened in the OS application that owns it (`/open`).
- `memory` — durable notes for later sessions (`/memory`), as markdown you can edit.
- `context` — where the context window goes (`/context [compact [instructions]]`), and a
  compaction from the report.
- `capability` — the effect policy gate (workspace/off) and prompt contract
  (`/capability [profile | explain | grants | revoke | status | on | off | snippets]`).
- `tool-guide` — advisory tool guidance: deferred-tool routing rules, route nudges and missing-program
  repair, independent of the policy gate.
- `bytefly` — the header, the footer, the transcript blocks, notifications, the project
  readiness notice/context and activation tool, and the settings center (`/bytefly`).

![The plan review page: sections, proof counts and reviewer notes beside the plan](../../site/assets/screens/base-plan-warm.webp)

Beside them six themes — the four seasons (`bytefly-spring`, `bytefly-summer`, `bytefly-autumn`,
`bytefly-winter`) and the pair `bytefly-cool` and `bytefly-warm` — and five skills that load on demand
(`/skill:<name>`):

- `init` — write or refresh a project's `AGENTS.md` from the repository plus a short interview,
  reviewed as a plan; the agent can invoke it when a project has no instruction file, or run
  `/skill:init`.
- `preview` — render the project's own components across a matrix of widths, states and themes,
  and return one pick.
- `delegate` — hand a bounded task to subagents or background jobs, compose workflows, and
  integrate only verified results.
- `next` — what to do next, as a numbered list with path:line evidence and the command that
  starts each item.
- `doctor` — a read-only report on a live session and the installed packages.

The sixth and seventh, `review` and `board-triage`, ship with `@gavin-hu/pi-bytefly-code` and
`@gavin-hu/pi-bytefly-team`; the all-in-one carries all seven.

## Solo and with facets

This pack is complete alone: installed by itself it carries the core loop, its records, the shared
library and the chrome, and its suite runs in a tree holding only this pack. The facets
(`@gavin-hu/pi-bytefly-code`, `@gavin-hu/pi-bytefly-team`, `@gavin-hu/pi-bytefly-wechat`) build on
it through contracts in `lib/` over the extension event bus:

- policy contributions — a facet's tool effect rows, verb tables, plan-mode rules and routing
  exemptions ([`lib/host/policy/contribution.ts`](./lib/host/policy/contribution.ts));
- settings rows in `/bytefly` ([`lib/host/settings.ts`](./lib/host/settings.ts));
- project readiness rows ([`lib/host/readiness.ts`](./lib/host/readiness.ts));
- artifact providers for plan sweep and landing ([`lib/host/artifacts.ts`](./lib/host/artifacts.ts));
- footer cells ([`lib/surface/tui/footer-slot.ts`](./lib/surface/tui/footer-slot.ts)).

Base owns the neutral contracts, settings and records — including `project.check`, plans, goals,
todos and session identity — and a facet owns its tools, records, config sections, pages and the
contributions above. Base never imports or names a facet, and
`packages/pi-bytefly/extensions/pack-boundary.test.ts` holds that with an empty allowlist. With no
facet loaded every collect answers empty and the base loop runs solo; a loaded facet adds its rows,
cells and doors without base reading its directory.

## Configure

Settings live in Pi's `settings.json` and in `bytefly.json` under the agent directory or a
project's `.pi/` directory. `/bytefly` opens the settings center: the curated rows — the startup
screen and theme, the price currency, notifications, job wake, rewind snapshots, and the team's
WIP limits, pen authority and names — show their Global and Project cells side by side, with `s`
choosing the layer Space, typing and `u` write to and Enter showing each layer's origin and file.
A pack that ships settings contributes its own rows: the team pack adds the team's WIP limits,
pen authority and names when it is loaded. A changed theme or startup screen takes effect after
`/reload`.

The footer prices a session in USD from Pi's recorded cost by default, so every model Pi knows
is priced; switch **Currency** to CNY in `/bytefly` to use DeepSeek's published yuan rates and
add `price.rates` entries for another `provider/model` key.

The capability gate is on by default and is a policy over visible effects: an effect-based guardrail,
not a complete permission system and not a sandbox. Code that runs with its working directory in the
workspace — inline code, repository or external scripts, unpinned packages, fetched pipelines — runs
plainly; the walker does not judge code provenance. A shell command is read into the effects it can
see — paths read, written or deleted with their scope (`workspace`, `checkout` for the rest of the
repository outside this worktree, `temp`, `system`, `outside`, `secret`), network reads and writes
(egress on data-sending flags), remote pushes and destructive git verbs, elevated privilege through
`sudo`/`doas`, redirections, in-place edits and the command bodies `find -exec` runs — and derives
consequence facts (irreversible, egress, opaque, escalated) beside the scope. The `workspace` policy
runs ordinary work in the workspace and temp plainly (`sed -i`, workspace redirection,
`timeout`/`env` wrappers, programs, scripts, inline code) and asks for what it can see as risky: a
delete without git recoverability evidence, a write or delete outside the workspace and temp,
destructive git, a forced push, network egress, elevated privilege, a path on a protected surface
and a command it cannot classify (PowerShell/cmd, an unresolvable path or interpreter pipe, nested
depth). Secret paths and protected surfaces (agent configuration, shell startup files, project `.pi`
documents, git hooks and config) stay at ask even under an allow rule; other rules and repository
grants may loosen a fact and carry the selector's scope. Outside reads are allowed except secret
paths; `off` stops the gate. Project trust controls only whether `.pi/bytefly.json` loads, and the
project layer may only tighten the setting or add ask/deny rules: a trusted project does not disable
the gate, and no auto mode bypasses it. Write and edit calls are judged by their path's scope, MCP
tools by their own annotations and schema, and a child session inherits the active setting through
its environment (session answers stay with the parent). In the TUI an ask names the command or path
in its title and offers allow this turn (allow once for an unclassified call), allow for this
session, allow for this repository when a rule can name the target, deny for this session, deny for
this repository when a rule can name the target, or no; a session answer is keyed to the concrete
target, or to a command digest when the target is unknown, dynamic or hostless, so one answer does
not authorize or deny a whole class, and old coarse keys simply ask again. A session answer lives on
the branch, a repository allow or denial lives in the user document, and both are revocable.
Headless runs fail closed, name the rule to add, and record the ask under `/capability pending`,
where `/capability approve <id> [repo]` answers it with a session or repository grant. Pi's own
record files under the agent directory stay ordinary outside paths; only its credential stores
(`auth.json`, `mcp-auth.json` and WeChat credentials) are sensitive, and writes to agent
configuration are protected. `/capability` prints the setting and index,
`/capability profile workspace|off` changes the session, `/capability explain <command>` explains a
command without running it and names the deciding atom, session key and selector,
`/capability grants` lists repository grants and denials (with a short id, selector summary,
repository and creation time) plus active session allowances and denials, and
`/capability revoke <short-id>` removes any of them with short-id completion, `/capability pending`
lists headless asks and `/capability approve <id> [repo]` answers one; `on` and `off` remain
compatibility verbs, and `snippets` still answers with a legacy no-op warning although it is no
longer listed. Malformed rules, grants, denials, removed selectors or profile values are dropped and
reported by `/capability status` instead of disappearing silently. Each session's prompt carries the
capability
contract, env, active policy and sandbox status. The `tool-guide` extension is advisory and
independent of the gate: deferred-tool routing rules are injected while their host guideline cannot
render, a bash result whose command a tool owns gets one advisory reminder per route tool per session
— the other routing rows are prompt rules only — and a failed bash, PowerShell or job-log result
missing a program gets its install line appended. Its session brief carries the install register's
missing-program line whether capability is on, off or disabled. PowerShell commands are asked as
unknown rather than skipped. Pi has no built-in OS sandbox, so the env line reports `sandbox: none`
unless a provider extension answers the sandbox channel; run Pi in a container, VM or Gondolin when
isolation is needed.

The `capability` section of `bytefly.json` accepts `profile` (`workspace` or `off`), `rules`
(selectors with `effect`, optional
`scope`/`path`/`program`/`privileged`/`host`/`forced`/`verb`/`marker` and `tier`) and `grants` /
`denials` (written only to the user document, scoped to a repository, with `ruleId` and `createdAt`);
a key or effect the policy no longer reads is rejected and reported, and the project layer may only
tighten the setting or add ask/deny rules. Every other key is a `bytefly.json` section:
`project`, `serve`, `chrome`, `price`, `notify`, `plan`, `todo`, `subagent`, `job`, `file-read`, `code`,
`memory`, `web-access`, `worktree`, `rewind` and `capability`;
`/bytefly` opens the settings center, `pi config` lists extensions and skills and switches one,
and `PI_DISABLED_EXTENSIONS` names an extension to skip for a run
(`PI_DISABLED_EXTENSIONS=web-access`). The `code` section's `autoIndex` (`"ask"` by default, `"on"`,
`"off"`) and `autoSync` (default `true`) gate the `code` tool's internal CodeGraph index build and sync.

### Rewind

`/rewind` lists the branch's prompts, newest first. A `⬥` row carries a code snapshot; choosing
a point offers **Code and conversation**, **Conversation only**, or **Code only**. A code
restore previews the diff and, in the TUI, can be narrowed to selected paths. Every restore
first saves a `pre-restore` safety snapshot; `/rewind --undo` restores the newest one and
`/rewind <snapshot-id>` restores any stored snapshot code-only. Refuse or cancel before the
confirmation to leave both the working tree and the conversation untouched.

Snapshots are local git commits under `refs/pi/rewind/` and are not pushed. The `rewind` section
of `bytefly.json` accepts:

| key | default | meaning |
| --- | --- | --- |
| `autoSnapshots` | `true` | Take one snapshot per prompt before its first mutating tool call. |
| `max` | `20` | Snapshots kept per repository root (clamped to 1–1000); safety snapshots count. |
| `includeUntracked` | `true` | Include untracked, non-ignored files in a snapshot. |
| `safetySnapshot` | `true` | Save the current tree before every restore so a rewind is undoable. |
| `autoPrune` | `true` | Sweep stale rewind refs and prune beyond `max` after snapshots and restores. |
| `showStatus` | `true` | Show the `↺ N` prompt count in the status bar. |
| `watch` | `[]` | Extra tool names to treat as mutating for snapshots. |
| `ignore` | `[]` | Tool names never snapshotted; the interactive question prompt is always excluded. |
| `refNamespace` | `refs/pi/rewind` | Ref namespace for snapshots; any value outside `refs/pi/` falls back to the default. |

Untracked, non-ignored files included in a snapshot are written to the repository's object store;
set `includeUntracked: false` to leave them out. Snapshot metadata carries a schema version: on
the next automatic snapshot, older-schema and malformed marked refs are swept, while refs without
the rewind marker and refs from a newer rewind are kept.

## What it needs

- **Pi 1.12.0 or newer** — the runtime dependencies (`unpdf`, `mammoth`, `tabularjs`) come with
  the package.
- **`git` on `PATH`** for `worktree` and `rewind`, and a git checkout for the `git` tool.
- **`codegraph` on `PATH`** for the `code` tool's CodeGraph queries; without it the tool names the
  missing CLI, and with it the `code` section decides when a checkout-local `.codegraph/` index is built
  and refreshed.
- **A browser or renderer** for the `preview` skill's shots; without one it hands you one URL
  per option, or stops.
- **`pi` on `PATH`** for the `doctor` skill's version probe, and for `subagent` when the
  running entry script cannot be reused.
- **macOS, Linux, or Windows**; CI runs the check suite on each, including Windows-gated real
  process checks (spawn/kill, start token, named pipe). On Windows, owner-only file modes become
  the profile directory's inherited ACLs, and non-empty PowerShell/cmd commands are not classified
  by the capability gate yet (they ask first; `job` spawns them through `cmd.exe`). Every other
  part degrades or disables cleanly, and a surface with a missing dependency says which one it lost.

## Learn more

- [bytefly](https://github.com/gavin-hu/my-pi-agent#readme) — the four packs side by side.
- [CHANGELOG](https://github.com/gavin-hu/my-pi-agent/blob/main/CHANGELOG.md) — release history.
- [CONTRIBUTING](https://github.com/gavin-hu/my-pi-agent/blob/main/CONTRIBUTING.md) — build, test,
  and release.
