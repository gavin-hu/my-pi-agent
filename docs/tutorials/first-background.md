# Run long work in the background

Two extensions keep a long command from holding the turn: `job` runs it and keeps
its log, and `watch` reads a stream and tells you when a line matters. This
walkthrough starts a test suite, gets told how it ended, then leaves a watcher on
a server's output.

You need Pi and this package installed — see [Install](../install.md).

## Start the long command

Ask for it the way you would say it:

```text
Run the full test suite in the background and tell me when it fails.
```

The model starts it as a job. The command runs with stdout and stderr streamed to
a log that rotates instead of filling the disk, and the turn comes back
immediately — so you can read, edit, and ask questions while it runs.
## Look in on it

```text
/jobs
```

The row that needs you comes first — an outcome nobody was told, then a failure, then
what is running, then what finished — each carrying its id, a label for its command, and
either its clock or its outcome. The focused row adds the rest — directory, and last line:

| Key | What it does |
|---|---|
| `↑`/`↓` or `j`/`k` | select |
| `Enter` | open the log (`g`/`G` jump, `Esc` returns) |
| `x` | end the row, after a `y`/`N` prompt |
| `Esc` | close the list |

`x` is one key with three tenses: it stops a running job, drops a finished one, and on a
row nobody owns it takes the outcome over and then drops it — which is the one prompt that
says what is lost, because a result the model was never told about goes with it.
A job another session started is tagged `peer` and one whose session has ended is `held`;
one daemon owns the store, so the model can kill, clear or feed any job by id.

## Be told, instead of asking

A finish is reported to the session that started the job, at the start of its next
turn by default. Ask for a wake instead — `wake: true` on the start, or
`wakeOnFinish` for every job — and the finish raises a turn as soon as the agent is
idle:

```text
Run the build, and wake me the moment it exits non-zero.
```

You can also ask the model to wait, with a timeout, when the next step needs the
result before it can start. The job keeps running either way.

## Feed it a line

A job started with `stdin: true` can be driven later: `send` writes a line to it,
and `eof: true` closes its input. That is enough for a script that asks a
question or waits for `continue` — it is a pipe, not a terminal, so a full-screen
program will not work.

## Watch the line, not the job

A job tells you how something ended; a watcher tells you when something appeared.
Ask for one on a file or on a command's output:

```text
Watch the dev server's output for ERROR or Traceback.
```

A file watcher follows a log from its end, a command watcher streams the command's
merged output, and both take an exclude list and `caseSensitive: true` when the
pattern needs it. Then `/watchers` lists them, one row each with its match count:

```text
/watchers
```

`Enter` on a row opens its matches — the focused row is where the line count and
the pattern are — and `/watchers matches <id>` prints them, while `/watchers logs <id>`
shows the raw tail when a pattern matched nothing. A watcher added with a wake
raises one turn as soon as the agent is idle, carrying every match that landed;
with `notify` on, that turn also leaves a desktop notification.

## Leave it behind

A detached job keeps running when the session ends, on every platform. Jobs are
not held by the session that started them: one daemon per repository owns them
and holds their logs, under `~/.pi/agent/repos/<repo-id>/jobs/`, one directory per
job — which is why a job a new session finds still has its output and its real
exit code, the code the daemon reaped. A running job's log is trimmed at
`maxLogBytes`, detached or not.

## Where to go next

- [`job`](../extensions/job.md) — actions, the screen, exit codes, and every
  setting.
- [`watch`, in the `job` page](../extensions/job.md) — patterns, bounds, and how a match reaches
  you.
- [`subagent`](../extensions/subagent.md) — handing the work to another agent
  instead of another process.
