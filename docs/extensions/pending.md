# pending — one notice for what the session owes you

Four extensions report while you work without interrupting you: a background job
finishes, a watched line matches, mail arrives, a review page sends its notes back.
Each one used to add its own block to the conversation, so the turn after a `/team
join` could open on a mail burst stacked under twenty-four job rows. This extension
is the one that speaks for all of them: at the start of a turn it asks each what it
still owes and says so once — a count per source, and the command that expands it.

<img src="../../assets/screens/hand-off.png" alt="The one notice in a session, `pending · 3 things wait on you`, with a tick per source: `2 jobs finished · job`, `1 handoff · subagent`, `1 mail · session-bus` — three extensions speaking through one block instead of three blocks" width="1678" height="1264">


## What you can do

| What you want | What to do |
|---|---|
| See what finished without paging through rows | Nothing: the turn's first line counts it, e.g. `job: 24 background jobs finished` |
| Read the details of what was counted | Run the command named on the line — `` `job logs <id>` ``, `` `session read` ``, `` `watch matches <id>` ``, `code_review` with action `comments` |
| Be interrupted by one outcome and not the rest | Opt that outcome into waking you: `job --wake`, `watch --wake`, or a session-bus inbox in `wake` mode |
| Turn the reporting off | Switch the extension off — see [Settings](#settings) |

## Try it

Start a job that finishes a second later, then send any message:

```bash
job start --label try -- sleep 1
```

The next turn opens with `[PENDING]` and one line: `job: 1 background job finished —
`job logs <id>``. The rows of the same outcomes still sit in the transcript block
below it, so nothing is lost by the count.

## Reference

What reports through it, and what each line carries:

| Source | The line | The expansion |
|---|---|---|
| `job` | `N background jobs finished` | `` `job logs <id>` ``, or `job list` for the table |
| `watch` | `N watched lines matched` | `` `watch matches <id>` `` |
| `session-bus` | `1 handoff`, `N new messages` | `session read` |
| `code-review` | `N review comments sent` | `code_review` with action `comments` |

The notice is one custom message of type `my-pi-agent/notice`, so the transcript
draws it with every other notice and the model reads only its count half. One notice
lives in the conversation at a time: the next one replaces it, because a count is
cheap and the newest picture is the whole of what is owed.

What a notice holds: one line per source, up to six, then `… N more sources`; and at
most three bodies of 200 characters each, taken only from outcomes whose text changes
what you do next — a handoff, a job that asked to wake you. The slots are shared one
per source before any source takes a second, so three waking jobs cannot spend the
whole budget and leave a handoff unread; which of its own bodies a source offers first
is the source's choice. Everything else is one command away. The drawer keeps every
row and caps them at the height it has.

A source that cannot report says so itself: one line, `could not report what it owes`,
with its own command beside it and one `bad` row in the drawer, placed first so neither
cap can hide it. It is said once per outage, not once per turn — a line repeated every
turn is one you learn to skip — and nothing is marked reported, so the outcomes are
still owed when the source recovers.

It keeps no state of its own: what is pending lives with the extension that owes it,
which is why switching this off loses nothing. The one thing it holds is which sources
have already said an outage, and forgetting that on a `/resume` costs one extra line.

## Limits

- A source is only counted once per turn. Mail you have been told about but have not
  read is not repeated on the next turn; `session read` is how you check.
- An outcome that arrives mid-turn waits for the run to settle before it can wake you,
  and an interrupted run is not woken again for it.
- A source that cannot report is no reason to interrupt you: its line arrives at the
  next turn boundary and never raises one.
- With this extension off, nothing is reported: the job, watch, mail and review tools
  still answer, and their outcomes stay owed and unmentioned until it is switched back
  on.

## Settings

Nothing to configure. Switch it off with `PI_DISABLED_EXTENSIONS=pending`, in
`bytefly.json`'s per-extension switches, or from `/bytefly` — see
[the configuration reference](../configuration.md).

## Learn more

- [`job`](./job.md) — the two verbs that most often owe something, jobs and watchers.
- [`session-bus`](./team.md) — mail and handoffs between panes.
- [Context and prompt budget](./context.md) — why a count beats a burst.
