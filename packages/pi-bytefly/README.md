# @gavin-hu/pi-bytefly

bytefly's base pack: the core loop — plan before you write, delegate to specialist processes,
keep the checkout safe in a worktree, remember across sessions, and reach the web and your
files — plus the shared library every facet builds on.

![A Pi terminal session wearing bytefly: the header mark, a new session, and the prompt and reply](../../site/assets/screens/bytefly-warm.png)

## Install

Requires a working [Pi](https://pi.dev). Install one name, not several — every facet pulls this
base in on its own:

```bash
pi install npm:@gavin-hu/pi-bytefly        # the base alone
pi install npm:@gavin-hu/my-pi-agent       # all four packs, one install
```

`@gavin-hu/pi-bytefly-code`, `@gavin-hu/pi-bytefly-team`, and `@gavin-hu/pi-bytefly-wechat`
depend on this pack, so installing any of them brings the shared library, `serve`, and these
extensions with it. Then, from inside Pi, `/bytefly` opens the control center.

## What it ships

The sixteen extensions:

- `serve` — the session's one loopback server, shared by every browser surface.
- `question` — a question with labelled options, answered before the turn continues.
- `todo` — the task list (`/todos`), one item in progress, in one line.
- `goal` — the session's objective (`/goal [<objective> | done | clear | help]`), kept in view
  and restated each turn.
- `plan` — read-only planning (`/plan [<task>]`, or `--plan` at launch) and a plan you approve
  before anything is written; `/plans` lists the stored ones, and a present serves the review
  page on the session's port.
- `subagent` — a task delegated to a specialist process, one run or a declared graph of steps.
- `job` — long commands in the background (`/jobs`), and watchers over what they print.
- `pending` — one notice for what the session owes the model, and how to expand it.
- `web-access` — web search, and a page fetched as readable text.
- `file-read` — text out of a PDF, DOCX, DOC, ODT, RTF, or XLSX.
- `git` — the repository as one surface: sixteen verbs, a worktree (`/worktree`), and the undo
  (`/rewind`).
- `file-open` — a file or directory opened in the OS application that owns it (`/open`).
- `memory` — durable notes for later sessions (`/memory`), as markdown you can edit.
- `context` — where the context window goes (`/context [compact [instructions]]`), and a
  compaction from the report.
- `capability` — the tools the session holds, and a question instead of a script
  (`/capability [on | off | snippets]`).
- `bytefly` — the header, the footer, the transcript blocks, notifications, and the control
  center (`/bytefly`, `/bytefly settings`).

![The plan review page: sections, proof counts and reviewer notes beside the plan](../../site/assets/screens/base-plan-warm.png)

Beside them six themes — the four seasons (`bytefly-spring`, `bytefly-summer`, `bytefly-autumn`,
`bytefly-winter`) and the pair `bytefly-cool` and `bytefly-warm` — and five skills that load on demand
(`/skill:<name>`):

- `init` — write or refresh a project's `AGENTS.md` from the repository plus a short interview,
  reviewed as a plan.
- `preview` — render the project's own components across a matrix of widths, states and themes,
  and return one pick.
- `refactor` — audit for refactoring opportunities, or carry a chosen refactor.
- `next` — what to do next, as a numbered list with path:line evidence and the command that
  starts each item.
- `doctor` — a read-only report on a live session and the installed packages.

The sixth, `board-triage`, ships with `@gavin-hu/pi-bytefly-team`, because it drives that pack's
verbs; the all-in-one carries all six.

## Configure

Settings live in Pi's `settings.json` and in `bytefly.json` under the agent directory or a
project's `.pi/` directory. `/bytefly settings` edits the curated rows — the startup screen and
theme, the price currency, notifications, job wake, rewind snapshots, and the team's WIP limits,
pen authority and names. Every other key is a `bytefly.json` section: `serve`, `chrome`, `price`,
`notify`, `plan`, `todo`, `subagent`, `job`, `file-read`, `memory`, `web-access`, `worktree` and
`rewind`. `/bytefly` lists the extensions and toggles one, and `PI_DISABLED_EXTENSIONS` names an
extension to skip for a run (`PI_DISABLED_EXTENSIONS=web-access`).

## What it needs

- **Pi, and nothing else** — the runtime dependencies (`unpdf`, `mammoth`, `tabularjs`,
  `qrcode`) come with the package.
- **`git` on `PATH`** for `worktree` and `rewind`, and a git checkout for the `git` tool.
- **macOS, Linux, or Windows**; CI runs the check suite on each. Every other part degrades or
  disables cleanly, and a surface with a missing dependency says which one it lost.

## Learn more

- [bytefly](https://github.com/gavin-hu/my-pi-agent#readme) — the four packs side by side.
- [CHANGELOG](https://github.com/gavin-hu/my-pi-agent/blob/main/CHANGELOG.md) — release history.
- [CONTRIBUTING](https://github.com/gavin-hu/my-pi-agent/blob/main/CONTRIBUTING.md) — build, test,
  and release.
