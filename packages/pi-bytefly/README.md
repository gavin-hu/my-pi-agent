# @gavin-hu/pi-bytefly

bytefly's base pack: the core loop — plan before you write, delegate to specialist processes,
keep the checkout safe in a worktree, remember across sessions, and reach the web and your
files — plus the shared library every facet builds on.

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
- `todo` — the task list, one item in progress, in one line.
- `goal` — the session's objective, kept in view and restated each turn.
- `plan` — read-only planning, and a plan you approve before anything is written.
- `subagent` — a task delegated to a specialist process, one run or a declared graph of steps.
- `job` — long commands in the background, and watchers over what they print.
- `pending` — one notice for what the session owes the model, and how to expand it.
- `web-access` — web search, and a page fetched as readable text.
- `file-read` — text out of a PDF, DOCX, DOC, ODT, RTF, or XLSX.
- `git` — the repository as one surface: sixteen verbs, a worktree, and the undo.
- `file-open` — a file or directory opened in the OS application that owns it.
- `memory` — durable notes for later sessions, as markdown you can edit.
- `context` — where the context window goes, and a compaction from the report.
- `capability` — the tools the session holds, and a question instead of a script.
- `bytefly` — the header, the footer, the transcript blocks, and the control center.

Beside them: the `bytefly-cool` and `bytefly-warm` themes, and five skills — `init`, `preview`,
`refactor`, `next` and `doctor` — which load on demand. The sixth, `board-triage`, ships with
`@gavin-hu/pi-bytefly-team`, because it drives that pack's verbs; the all-in-one carries all six.

## Configure

Settings live in Pi's `settings.json` and in `bytefly.json` under the agent directory or a
project's `.pi/` directory. `/bytefly` opens the control center, where a part is turned off;
`/bytefly settings` edits the curated preferences.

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
