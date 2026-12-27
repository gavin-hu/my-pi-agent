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

On a fresh install the screenshots' look is one step away: run `/bytefly`, turn on
**Startup screen**, pick one of the bytefly **Themes**, then `/reload`. Both stay off by
default because they change Pi's own header and theme settings.

## What it ships

The sixteen extensions:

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
- `git` — the repository as one surface: sixteen verbs, a worktree (`/worktree`), and the undo
  (`/rewind`).
- `file-open` — a file or directory opened in the OS application that owns it (`/open`).
- `memory` — durable notes for later sessions (`/memory`), as markdown you can edit.
- `context` — where the context window goes (`/context [compact [instructions]]`), and a
  compaction from the report.
- `capability` — the tools the session holds, and a question instead of a script
  (`/capability [on | off | snippets]`).
- `bytefly` — the header, the footer, the transcript blocks, notifications, and the settings
  center (`/bytefly`).

![The plan review page: sections, proof counts and reviewer notes beside the plan](../../site/assets/screens/base-plan-warm.webp)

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
project's `.pi/` directory. `/bytefly` opens the settings center: the curated rows — the startup
screen and theme, the price currency, notifications, job wake, rewind snapshots, and the team's
WIP limits, pen authority and names — show their Global and Project cells side by side, with `s`
choosing the layer Space, typing and `u` write to and Enter showing each layer's origin and file.
The team rows are the team pack's; they stay listed and editable whether or not
`@gavin-hu/pi-bytefly-team` is installed. A changed theme or startup screen takes effect after
`/reload`.

The footer prices a session in CNY at DeepSeek's published rates by default, so another model
reads `unpriced` until you switch **Currency** to USD (Pi's own recorded cost) or add
`price.rates` entries for its `provider/model` keys.

The capability gate is on by default: a shell call that spells a program as an argument or
writes in place is refused with the tool to use instead. `/capability snippets` allows those
forms for the session and `/capability off` stops the gate.

Every other key is a `bytefly.json` section: `serve`, `chrome`, `price`, `notify`, `plan`,
`todo`, `subagent`, `job`, `file-read`, `memory`, `web-access`, `worktree` and `rewind`;
`/bytefly` opens the settings center, `pi config` lists extensions and skills and switches one,
and `PI_DISABLED_EXTENSIONS` names an extension to skip for a run
(`PI_DISABLED_EXTENSIONS=web-access`).

## What it needs

- **Pi 1.11.0 or newer** — the runtime dependencies (`unpdf`, `mammoth`, `tabularjs`) come with
  the package.
- **`git` on `PATH`** for `worktree` and `rewind`, and a git checkout for the `git` tool.
- **`node` 22.18+ or `bun`** for the `refactor` skill's inventory script; Pi itself runs on
  Node 22.19+.
- **A browser or renderer** for the `preview` skill's shots; without one it hands you one URL
  per option, or stops.
- **`pi` on `PATH`** for the `doctor` skill's version probe, and for `subagent` when the
  running entry script cannot be reused.
- **macOS, Linux, or Windows**; CI runs the check suite on each. Every other part degrades or
  disables cleanly, and a surface with a missing dependency says which one it lost.

## Learn more

- [bytefly](https://github.com/gavin-hu/my-pi-agent#readme) — the four packs side by side.
- [CHANGELOG](https://github.com/gavin-hu/my-pi-agent/blob/main/CHANGELOG.md) — release history.
- [CONTRIBUTING](https://github.com/gavin-hu/my-pi-agent/blob/main/CONTRIBUTING.md) — build, test,
  and release.
