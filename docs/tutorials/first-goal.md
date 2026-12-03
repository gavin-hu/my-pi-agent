# Give the session a goal

A goal is the session's one objective — the *what*, where `todo` keeps the *how*.
It sits above the editor and is restated to the model before every turn, so it
holds a long session together. This walkthrough sets one, reads the rail, changes
it, and finishes it against the task list.

You need Pi and this package installed — see [Install](../install.md).

## Set it in words

```text
/goal make the uploader retry-safe, with tests, before Friday
```

That is the whole command: the objective is recorded as typed, and sent as the
turn that starts the work, so you do not type it twice. Nothing asks a question
first. If the wording is wrong, the rail shows it and the next `/goal <words>`
replaces it.

## Read the rail

```text
Goal · active · make the uploader retry-safe, with tests, before Friday
```

That is the whole widget: the state, then the objective, clipped to whatever
width the editor has. The model gets the same words on a `[SESSION GOAL]` line
before each turn, which is why the goal does not need repeating in every prompt —
and why it stays out of the transcript.

Two states, and only two. `active` is being pursued; `done` is finished. A plan
approved with [`plan`](../extensions/plan.md) sets this objective from the plan's
own claim, and the plan keeps the steps and the verification.

## Change it

```text
/goal ship the retry path as its own module instead
```

The new objective replaces the old one whole — there is nothing to edit and no
confirmation to answer, because the previous wording is still in the transcript.
`/goal` on its own prints the current objective with its state.

## Finish it

```text
/goal done
```

```text
Goal done: make the uploader retry-safe, with tests, before Friday
3 todo items are still open; close or clear the list if that work is done.
```

That note is the point of the pairing: finishing the *what* reads the *how* off
the list rather than trusting the claim, and the same line comes back when the
model marks the goal done with its own tool. `/goal done` again says so instead
of writing anything, and a finished goal leaves the rail — the transcript holds
the result.

`/goal clear` erases it outright, which is what to use when the objective was
wrong rather than finished.

## What survives

Every write appends one `goal` entry to the branch, whether it came from the tool
or from `/goal`, so `/resume` and `/tree` restore the goal of the branch you land
on and an abandoned branch takes its goal with it. One goal at a time: a new
objective replaces the old whole, and there are no sub-goals — that is what the
task list is for.

An old session keeps its goal across this change: the build before it recorded a
draft phase and a finished goal under other names, and both read as `active` and
`done`.

## Where to go next

- [`goal`](../extensions/goal.md) — the verbs, the two states, and the rail.
- [`todo`](../extensions/todo.md) — the steps under the objective.
- [Track your first task](./first-task.md) — the list the goal's last line reads.
