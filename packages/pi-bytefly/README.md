# @gavin-hu/pi-bytefly

The base of the bytefly packs: the shared library, the chrome, and the extensions every other pack
builds on.

## Install

```bash
pi install npm:@gavin-hu/pi-bytefly        # the base alone
pi install npm:@gavin-hu/my-pi-agent       # all four packs, one install
```

The base is what [`@gavin-hu/pi-bytefly-code`](../../docs/packages/pi-bytefly-code.md),
[`@gavin-hu/pi-bytefly-team`](../../docs/packages/pi-bytefly-team.md), and
[`@gavin-hu/pi-bytefly-wechat`](../../docs/packages/pi-bytefly-wechat.md) depend on, so installing
any of them brings the shared library, `serve`, and these extensions with it.

## What it ships

The sixteen extensions, in the order the catalog reads them:

- [`serve`](../../docs/extensions/serve.md) — the session's one loopback server, shared by every browser surface.
- [`question`](../../docs/extensions/question.md) — a question with labelled options, answered before the turn continues.
- [`todo`](../../docs/extensions/todo.md) — the task list, one item in progress, in one line.
- [`goal`](../../docs/extensions/goal.md) — the session's objective, kept in view and restated each turn.
- [`plan`](../../docs/extensions/plan.md) — read-only planning, and a plan you approve before anything is written.
- [`subagent`](../../docs/extensions/subagent.md) — a task delegated to a specialist process, one run or a declared graph of steps.
- [`job`](../../docs/extensions/job.md) — long commands in the background, and watchers over what they print.
- [`pending`](../../docs/extensions/pending.md) — one notice for what the session owes the model, and how to expand it.
- [`web-access`](../../docs/extensions/web-access.md) — web search, and a page fetched as readable text.
- [`file-read`](../../docs/extensions/file-read.md) — text out of a PDF, DOCX, DOC, ODT, RTF, or XLSX.
- [`git`](../../docs/extensions/git.md) — the repository as one surface: sixteen verbs, a worktree, and the undo.
- [`file-open`](../../docs/extensions/file-open.md) — a file or directory opened in the OS application that owns it.
- [`memory`](../../docs/extensions/memory.md) — durable notes for later sessions, as markdown you can edit.
- [`context`](../../docs/extensions/context.md) — where the context window goes, and a compaction from the report.
- [`capability`](../../docs/extensions/capability.md) — the tools the session holds, and a question instead of a script.
- [`bytefly`](../../docs/extensions/bytefly.md) — the header, the footer, the blocks, and the control center.

Beside them: the `bytefly-dark`, `bytefly-light`, `bytefly-warm` and `bytefly-cool` themes, and five skills — `init`, `preview`,
`refactor`, `next` and `doctor` — which load on demand. The sixth, `board-triage`, ships with
[`@gavin-hu/pi-bytefly-team`](../../docs/packages/pi-bytefly-team.md), because it drives that pack's
verbs; the all-in-one carries all six.

## What it needs

Pi, and nothing else. `git` on `PATH` is needed by `worktree` and `rewind`; every other part
degrades or disables cleanly, and a surface with a missing dependency says which one it lost.

## Learn more

- [Install](../../docs/install.md) — pin a release, upgrade, and switch a part off.
- [All extensions](../../docs/extensions/README.md) — every tool and command this package registers.
- [Configuration](../../docs/configuration.md) — where a setting lives, and every key.
