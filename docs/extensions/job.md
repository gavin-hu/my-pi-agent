# job — long commands in the background, and the lines they write

A build, a test suite, a dev server: `job` starts it in the background and keeps the
turn free — poll it, read its log, wait for it, or kill it. `watch` is the extension's
second verb, for the same reason a job exists: it tails a file or a command's output,
matches every new line against a pattern, and keeps the matches. One entry, one report
to the next turn, one set of chips.

<img src="../../assets/screens/watch.png" alt="The /watchers screen: a Watchers title rule with a running and match summary, a selected file watcher and a finished command watcher, the focused watcher's path and pattern with its line and match counts, and the key hints" width="1680" height="436">

<img src="../../assets/screens/job.png" alt="The /jobs board: a title rule naming the Needs you lane above a strip counting Needs you two, Running two, Settled one and Others one; the held row j4 with exit 1 and held, then the failed row j6 with exit 2 and unreported; the focused job's command, working directory and last output line; and the close, select, drop, logs and Tab hints" width="1600" height="576">

- **Started immediately, in the background**, with stdout and stderr streamed to a
  log that rotates instead of filling the disk.
- **Two screens**: `/jobs` is a board of lanes — what needs you, running, settled, another
  session's — opening on the one that needs you; `/watchers` lists each watcher with its matches.
- **A finish or a match can reach you**: the next turn opens with a count and the
  command that expands it, or — with `wake` — it raises a turn as soon as the agent
  is idle.
- **`detached` keeps a job when the session ends**; watchers are session-only.
- **Everything is bounded**: log segments, matches per watcher, long lines, and how many run at once.

## What you can do

| What you want | What to do |
|---|---|
| Run something in the background | ask for it: "run the test suite in the background" |
| See what is running | `/jobs`, or `/watchers` for the watchers |
| Read a job's output | `Enter` on `/jobs`, or ask for the log tail |
| Watch a log for errors | ask: "watch server.log for ERROR and tell me" |
| Read what a watcher matched | `/watchers matches <id>`, or `Enter` on the screen |
| Be woken by a finish or a match | ask for a wake, or set `wakeOnFinish`/`wakeOnMatch` |
| End a job or a watcher | `x` on either screen — stop it while it runs, drop it once it stopped — or ask |
| Feed a running program | a job started with stdin |
| Keep a job past the session | start it detached |

## Try it

```text
Run the full test suite in the background, and watch its log for FAIL.
```

`/jobs` shows the run; `/watchers` shows the matches as they land, each with its line. On
either screen `↑`/`↓` or `j`/`k` select, `g`/`G` jump to the ends, `Enter` opens, and `x` ends
the row after a `y`/`N` prompt: stop it while it runs, drop it once it stopped, and on a held
row take its outcome over first. On `/jobs`, `Tab` rings its lanes.
A job you are told about when it ends is `job start` with `wake: true`; a watcher that wakes
the turn on a matched line is `watch.wakeOnMatch`.

## Reference

**Actions.** `job` is one tool shaped by action: `start`, `list`, `status`, `logs`,
`wait`, `send`, `kill`, `clear`. `start` takes the command, a `timeoutMs` to cap its
wall clock, `stdin: true` to drive it later, `wake` to wake the agent when it
finishes, and `detached` to keep it past the session. `wait` blocks for its
`timeoutMs` (30 s when unnamed) and never past ten minutes: a longer request is
capped rather than refused, and a capped result names both blocks. `kill` sends
`SIGTERM`, then `SIGKILL` after `killGraceMs`.

`watch add` takes the source (`path` or a command), an include pattern, optional
`exclude`, `caseSensitive`, `fromStart`, and `wake`; `list`, `status`, `matches`,
`logs`, `stop` and `clear` manage what exists. A pattern written the way the tool
prints it — `/ERROR/`, `/ERROR/i` — is read as that expression, delimiters included.
`/watchers` takes the same words as subcommands; a bare `clear` drops the stopped
watchers and names the ones still running with the `all:true` that stops them.

**Delivery.** An outcome is addressed to the session that started the job, and to no
other: the next turn opens with one line per source from [`pending`](./pending.md) —
`job: N background jobs finished` and `watch: N watched lines matched` — each naming
its own command, so a log line never spends the turn's context. A `wake` source raises
one triggered turn as soon as the agent is idle, including right after a running turn
settles; with `notify` on, a waking match also leaves the terminal. A job whose session
is gone is **held**: `/jobs` marks it, any session may read it, and nobody is told
until someone takes it with `x` there — which claims it first — or `/jobs claim <id>`. The daemon refuses while
the owner still holds a lease — that session will be told — and a resumed owner is not
an orphan, because it is the same address.

**Exit codes.** The daemon holds each child, so its close event is the exit code. A
job whose daemon died before reaping it is settled from the code its shell trapped
beside it, and the daemon that takes the store over re-asks that pid every second
until it turns, so a crash under a live child leaves no row reading `running`.

**Where they live.** `~/.pi/agent/repos/<repo-id>/jobs/` holds the daemon's `jobd.sock` and `jobd.pid`
and one directory per job: `meta.json`, `exit`, `log`/`log.1`. An older build's store at
`~/.pi/agent/jobs/<project>/` is taken across once; watchers are memory, so a resumed session starts
with none. A job's directory leaves whole when `x` drops it or `job.maxJobs` takes the oldest; to
empty the store, stop the daemon and delete that directory — the one door that can take a live pid.

**When it does not answer.** A connect, a subscribe and a reply each carry a bound, so a
daemon that is there and silent becomes a line in the result — `the job daemon did not
answer a \`start\` within 15000 ms` — rather than a call that never returns. That socket
is given up and the next call dials again, so a daemon that came up late is reached and
one that is gone is replaced.

## Limits

- stdin is a pipe, not a terminal: line-oriented programs work, full-screen ones do
  not; a job whose stdin has closed cannot be fed again.
- Output splits on newlines only, so a progress bar that rewrites one line stays one.
- A finished job stays until a session clears it, or `maxJobs` drops the oldest. A job
  whose daemon died before it ended settles `unknown` where the shell kept no code.
- A held job is kept until its session resumes or someone claims it; `list`, `status`
  and `logs` still answer for it, so nothing is lost by leaving it.
- A file watcher polls every `pollMs` — it is not an inotify watcher — so a line can
  take that long to surface.
- Matching is per line: a pattern cannot span a newline, and a line longer than
  `matchChars` is matched on its first `matchChars` characters.
- A pattern's safety check is a shape check, not a proof. It refuses a group whose own
  tail repeats without a bound (`(a+)+`), one whose iteration can end in two places
  (`(\w+\s?)+`), and branches that match one text two ways (`(a|aa)+`); it keeps
  `(\w+\s)+` and `(a|ab)+`. No setting turns it off, so the rewrite the sentence names
  is the way through.
- Only a **wake** match notifies the desktop, and only when `notify` is on.

## Settings

| Key | Default | What it does |
|---|---|---|
| `job.showStatus` | `true` | Show the `▸ N` / `✗ N` footer chips. |
| `job.wakeOnFinish` | `false` | Wake the agent when any job finishes. |
| `job.maxJobs` | `20` | Finished jobs kept before the oldest go. |
| `job.maxLogBytes` | `8388608` | Bytes per log segment before the daemon trims it. |
| `job.killGraceMs` | `5000` | Grace before `SIGTERM` escalates to `SIGKILL`. |
| `watch.wakeOnMatch` | `false` | Default wake for a new watcher; its own `wake` overrides it. |
| `watch.maxMatches` | `200` | Matches kept per watcher before the oldest are dropped. |
| `watch.pollMs` | `500` | How often a file watcher checks. |
| `watch.showStatus` | `true` | Show the `⊚ N` and `! N` chips. |

The rest — `job`'s `enabled`, `detachedByDefault`, `maxLogLines`, `maxRunning`,
`repaintMs`, `daemonIdleMs` and `registryDir`, and `watch`'s `enabled`, `maxRecords`,
`maxLogLines`, `maxLogBytes`, `matchLines` and `matchChars` — are in
[configuration](../configuration.md). The two halves keep their own switch:
toggle `job` or `watch` in `/bytefly`, and `PI_DISABLED_EXTENSIONS` names either.

## Learn more

- [Several sessions](../multi-session.md) — the mail and claims a background job wakes into.
- [`pending`](./pending.md) — the one line a turn opens with.
- [`subagent`](./subagent.md) — hand a long task to another agent.
