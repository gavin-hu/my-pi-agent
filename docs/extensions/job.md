# job — run long commands in the background

A build, a test suite, a dev server, a watcher: `job` starts it in the background
and keeps the turn free. The command keeps running across tool calls — poll it,
read its log, wait for it, or kill it.

<img src="../../assets/screens/job.png" alt="The /jobs screen: a title rule with four jobs and two running, one failed; rows carrying j2, j1, j3, and j4 with their commands and elapsed times; the focused job's command, working directory, pid, and last output line; and the close, select, logs, kill, and clear hints" width="1600" height="576">

- **Started immediately, in the background**, with stdout and stderr streamed to
  a log that rotates instead of filling the disk.
- **`/jobs` is the one screen**: running jobs first, then recent ones, each row
  showing its id, a command label, and how long it has run, with the focused row
  adding the directory, outcome, and last output line.
- **A finish can reach you**: the next turn opens with a count of what finished and
  `` `job logs <id>` ``, or — with `wake` — the finish raises a turn as soon as the
  agent is idle, carrying its last line.
- **`detached` keeps the job when the session ends** — the store's daemon holds it
  on every platform.

## What you can do

| What you want | What to do |
|---|---|
| Run something in the background | ask for it: "run the test suite in the background" |
| See what is running | `/jobs` |
| Read a job's output | `Enter` on the screen, or ask for the log tail |
| Wait for one to finish | ask it to wait, with a timeout if you care |
| Kill one | `d` on the screen (it asks), or ask for a kill |
| Feed a running program | a job started with stdin; `send` writes a line or a keystroke |
| Get told when it finishes | ask for a wake, or set `wakeOnFinish` |
| Clear finished jobs | `x` on the screen |
| Keep it after the session ends | start it detached |

## Try it

```text
Run the full test suite in the background and tell me when it fails.
```

Then:

```text
/jobs
```

`↑`/`↓` or `j`/`k` select, `g`/`G` jump to the ends, `Enter`/`l` opens the log
(`g`/`G` jump there too, `Esc` returns), `d` kills after a `y`/`N` prompt, `x`
clears finished jobs after one, and `Esc` closes the list.
[Run long work in the background](../tutorials/first-background.md) walks a job,
its screen, and the watcher that reads the same log.

## Reference

**Actions.** One tool, shaped by action: `start`, `list`, `status`, `logs`,
`wait`, `send`, `kill`, `clear`. `start` takes the command, a `timeoutMs` to cap
its wall clock, `stdin: true` to drive it later, `wake` to wake the agent when it
finishes, and `detached` to keep it past the session. `wait` blocks for its `timeoutMs`
(30 s when unnamed) and never past ten minutes: a longer request is capped rather
than refused, and a capped result names the block it asked for and the one it used.
`kill` sends `SIGTERM`, then `SIGKILL` after `killGraceMs`.

**The screen.** Running jobs first, then recent ones, with a summary line counting
running, failed, and peer jobs. One daemon owns the store and applies one policy:
any session may read, send to, kill or clear any job by id, though the screen tags
a row another session started `peer` and keeps `d` and `x` on your own rows.

**Exit codes.** The daemon holds each child, so its close event is the exit code.
A job whose daemon died before reaping it is settled from the code its shell
trapped beside it, and the daemon that takes the store over re-asks that pid every
second until it turns, so a crash under a live child leaves no row reading `running`.

**Where they live.** `~/.pi/agent/repos/<repo-id>/jobs/` — beside the board, so one
repository's state is one directory — holds the daemon's `jobd.sock` and `jobd.pid`
and one directory per job: `meta.json`, `exit`, and `log`/`log.1`. That is why a job
a new session finds still has its output and its real exit code. A store an older
build left at `~/.pi/agent/jobs/<project>/` is taken across once, and its
`registry-*.json` files become job directories, each file kept as `.imported`.

**Logs.** `maxLogLines` bounds what `logs` returns; `maxLogBytes` trims the live
segment to its last half and keeps that tail in `log.1`. The daemon holds the
descriptor, so a detached job's log is trimmed the same way.

## Limits

- stdin is a pipe, not a terminal: line-oriented programs work, full-screen ones
  do not; a job whose stdin has closed cannot be fed again.
- Output splits on newlines only, so a progress bar that rewrites one line stays
  one line.
- A finished job stays until a session clears it, or `maxJobs` drops the oldest.
- A job whose daemon died before it ended settles `unknown` where the shell
  could not record its code: a POSIX job usually kept one, a Windows one never does.
- A trimmed log loses the bytes written while the daemon copied the retained tail.

## Settings

| Key | Default | What it does |
|---|---|---|
| `showStatus` | `true` | Show the `▸ N` / `✗ N` footer chips. |
| `wakeOnFinish` | `false` | Wake the agent when any job finishes. |
| `maxJobs` | `20` | Finished jobs kept before the oldest go. |
| `maxLogBytes` | `8388608` | Bytes per log segment before the daemon trims it. |
| `killGraceMs` | `5000` | Grace before `SIGTERM` escalates to `SIGKILL`. |

The rest — `enabled`, `detachedByDefault`, `maxLogLines`, `maxRunning`,
`repaintMs`, `daemonIdleMs`, and `registryDir` — are in
[configuration](../configuration-reference.md#job--background-jobs). To switch the
extension off, toggle `job` in `/bytefly`.

## Learn more

- [Run long work in the background](../tutorials/first-background.md) — the
  walkthrough.
- [`watch`](../extensions/watch.md) — react to a line, not a whole job.
- [`subagent`](../extensions/subagent.md) — hand a long task to another agent.
