# pi-bytefly — the base

The base is what the other three packs are built on: the shared library, the four themes, the
five packaged skills, and the sixteen extensions that are not a repository page, a round, or a
bridge. `@gavin-hu/my-pi-agent` carries it beside the three packs, so the all-in-one installs
the nineteen extensions and all six skills.

## What it ships

The sixteen extensions, in the order the catalog reads them:

- [`serve`](../extensions/serve.md) — the session's one loopback server, shared by every browser surface.
- [`question`](../extensions/question.md) — a question with labelled options, answered before the turn continues.
- [`todo`](../extensions/todo.md) — the task list, one item in progress, in one line.
- [`goal`](../extensions/goal.md) — the session's objective, kept in view and restated each turn.
- [`plan`](../extensions/plan.md) — read-only planning, and a plan you approve before anything is written.
- [`subagent`](../extensions/subagent.md) — a task delegated to a specialist process, one run or a declared graph of steps.
- [`job`](../extensions/job.md) — long commands in the background, and watchers over what they print.
- [`pending`](../extensions/pending.md) — one notice for what the session owes the model, and how to expand it.
- [`web-access`](../extensions/web-access.md) — web search, and a page fetched as readable text.
- [`file-read`](../extensions/file-read.md) — text out of a PDF, DOCX, DOC, ODT, RTF, or XLSX.
- [`git`](../extensions/git.md) — the repository as one surface: sixteen verbs, a worktree, and the undo.
- [`file-open`](../extensions/file-open.md) — a file or directory opened in the OS application that owns it.
- [`memory`](../extensions/memory.md) — durable notes for later sessions, as markdown you can edit.
- [`context`](../extensions/context.md) — where the context window goes, and a compaction from the report.
- [`capability`](../extensions/capability.md) — the tools the session holds, and a question instead of a script.
- [`bytefly`](../extensions/bytefly.md) — the header, the footer, the blocks, and the control center.

Beside them: the `bytefly-dark`, `bytefly-light`, `bytefly-warm` and `bytefly-cool` themes, and five skills — `init`,
`preview`, `refactor`, `next` and `doctor` — which load on demand. The sixth, `board-triage`,
ships with [`pi-bytefly-team`](./pi-bytefly-team.md), because it drives that pack's verbs; the
all-in-one names both packs' `skills/` directories — the packs' own two in a checkout, one
merged `./skills` in its tarball — so an install of it holds all six.

## Install

```bash
pi install npm:@gavin-hu/pi-bytefly        # the base alone
pi install npm:@gavin-hu/my-pi-agent       # all four packs, one install
```

## What it needs

Pi, and nothing else. `git` on `PATH` is needed by `worktree` and `rewind`; every other part
degrades or disables cleanly, and a surface with a missing dependency says which one it lost.

## Learn more

- [Install](../install.md) — pin a release, upgrade, and switch a part off.
- [All extensions](../extensions/README.md) — every tool and command this package registers.
- [Configuration](../configuration.md) — where a setting lives, and every key.
