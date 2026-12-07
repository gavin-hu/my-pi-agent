# Track your first task

The task list working on a real job: what the model keeps, what you see, and how to change
the plan without touching it yourself — then the one-line goal above it, for a job that
outlives a turn. Pi and this pack installed ([Install](../install.md)) is all it takes.

## Give it something with steps

Ask for work that takes more than one move:

```text
Refactor the uploader to retry three times, and add tests.
```

As soon as the model starts, a one-line rail appears above your editor:

```text
Todos · 1/3 · Writing the retry tests
```

That is the whole status: how many items are done, and the one in progress. When the last
item is done the rail leaves your screen — `hideWhenComplete` is on by default — so a finished
job ends clean. Turn it off and the rail stays, reading `Todos · 3/3 completed`.

## Read the whole plan

```text
/todos
```

The list opens in the order the model wrote it, so it reads as the plan rather than as history.
`↑`/`↓` or `j`/`k` scroll one row, `PgUp`/`PgDn` page, `g`/`G` jump to the ends, and `Esc`
closes it. Left open, the screen follows the live list: an item the model completes while you
are reading is ticked in front of you.

## Change the plan in words

You never edit the list. Drop a step the way you would say it in a review:

```text
Drop the migration; keep the retry tests and the changelog entry.
```

The model rewrites the list in one call and the rail updates. Because the whole list is replaced
each time, there is no half-edited item and no id to quote.

## Give the session a goal

The list is the *how*; a goal is the session's one *what*, kept above it and restated to the
model before every turn:

```text
/goal make the uploader retry-safe, with tests, before Friday
```

The objective is recorded as typed and sent as the turn that starts the work, so you do not type
it twice. The rail reads `Goal · active · …` clipped to the editor's width, and the next
`/goal <words>` replaces it whole. Two states, and only two: `active`, and `done`.

```text
/goal done
```

Finishing the *what* reads the *how* off the list rather than trusting the claim, so it answers
`3 todo items are still open; close or clear the list if that work is done.` `/goal clear` erases
a goal that was wrong rather than finished.

## What survives a long job

- **A stale list gets one nudge.** When substantial work lands and the list has not moved, the
  model is asked to update it — once per turn. You can also say "update the todos".
- **Both rails belong to the session.** The list and the goal survive `/resume` and `/tree`, and
  each branch restores its own; a new session starts with neither.
- **One goal at a time.** A new objective replaces the old whole, and there are no sub-goals:
  that is what the task list is for. A plan approved with [`plan`](../extensions/plan.md) sets the
  goal from the plan's own objective.

## Where to go next

- [`todo`](../extensions/todo.md) — the command, the rules the model works under, and the one
  setting.
- [`goal`](../extensions/goal.md) — the verbs, the two states, and the rail.
- [Plan a change](./first-plan.md) — when the job deserves a plan you approve first.
- [Work a board](./first-board.md) — when the job is one card among several sessions' work.
