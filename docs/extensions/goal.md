# goal — one objective, kept in view

The session pursues one high-level objective, shown above the editor and restated
to the model before every turn. The goal is the *what*; the
[`todo`](../extensions/todo.md) list is the *how*, and
[`plan`](../extensions/plan.md) is the design.

<img src="../../assets/screens/chrome.png" alt="The goal rail under a completed turn: `Goal · active · Ship the bytefly chrome` on one line between the turn rule and the `Todos · 1/3 · Refreshing the screenshots` rail, at the window's own margin and above the composer" width="1740" height="931">


- **One objective at a time**, replaced whole rather than edited.
- **Two states**: `active` while it is pursued, `done` once it is finished.
- **It survives `/resume` and `/tree`**, because it belongs to the session branch.
- **`done` names the list**: `/goal done` names the todo items still open, so the
  list is in front of you at the moment the goal closes.

## What you can do

| What you want | What to do |
|---|---|
| Give the session an objective | `/goal ship the retry path this week` |
| See it | the `Goal · active · …` line above the editor |
| Finish it | `/goal done` — and read the open items it names |
| Change it | `/goal <the new objective>` |
| Erase it | `/goal clear` |
| Learn the verbs | `/goal help` |

## Try it

```text
/goal make the uploader retry-safe, with tests, before Friday
```

The goal is recorded and the run starts; the rail then stays above the editor
until it is finished. [`todo`](../extensions/todo.md) is where the steps go, and
a plan approved with [`plan`](../extensions/plan.md) sets the goal from its own
objective.

## Reference

**The tool.** `goal` records, updates, and finishes the objective. It is a whole
replacement: the model sends the complete objective, an empty one clears the goal,
and `status: "done"` marks it finished.

**States.** `active` is being pursued; `done` is finished, and a finished goal
leaves the rail — the transcript result is the record of it. A branch written by
an earlier build recorded a third state, `planning`, and called the finished one
`achieved`; both are read as the states above, so an old session keeps its goal.

**Restatement.** The objective is injected as a `[SESSION GOAL]` bullet before
each turn while the goal is active; it does not enter the transcript, and the
injection is pruned once the goal is done.

**State.** The goal lives in a session entry, so it follows `/resume` and `/tree`
and an abandoned branch never leaks in.

## Limits

- One goal: a new objective replaces the old one rather than adding to it.
- There are no sub-goals or priorities — that is what `todo` is for.
- `/goal done` is not a gate: it names the items still open and closes the goal
  anyway, and nothing re-checks when they later close.
- The rail shares the editor with the todo list and both step aside while a full
  screen is open.
- A `goal` section in `bytefly.json` is no longer read: the setting it held chose
  how a finished goal rendered, and a finished goal now leaves the rail. An
  existing `goal: { achieved: … }` is inert rather than refused.

## Learn more

- [Track your first task](../tutorials/first-task.md) — the task list under a goal, and what
  `/goal done` reads.
- [`todo`](../extensions/todo.md) — the steps under the objective.
- [`plan`](../extensions/plan.md) — where the design is written and approved.
