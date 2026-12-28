---
name: delegate
description: "Delegate work to isolated subagents and background jobs: split independent tasks, write bounded briefs for explorer, planner, worker and reviewer, compose workflows with steps, and integrate only verified results. Use when a search spans several files, an implementation or review can run in its own context, or a long command should keep running while the session continues."
compatibility: "Pi >= 1.12.0; the `subagent` extension for subagents and the `job` extension for background commands, both shipped with this package; a child inherits the session's model and thinking level unless its agent sets one."
---

# Delegate, then verify

Goal: hand a bounded piece of work to an isolated process and get back evidence the main
session can use. A subagent has its own context window; a job has its own process.

This skill is method: `subagent` spawns specialist processes, `job` runs long shell commands.
`next` picks the work, `review` checks a change before landing, and `doctor` diagnoses a broken
session. The project's own instructions win where they disagree.

## 1. Decide whether to delegate

Delegate when the work would bloat this context or run independently:

- **Investigation** across several unknown files or a large area — `explorer`, read-only.
- **Planning** whose exploration should not enter this transcript — `planner`, read-only.
- **Implementation** that is self-contained and verifiable — `worker`.
- **Review** of a diff or plan by a second context — `reviewer`.
- **Long command** (build, test suite, watcher, dev server) — `job`.

Keep it local when a single grep or read answers it, when the user must answer mid-task, or
when the task needs interactive plan approval (`plan` mode is the gate). A worker cannot ask
the user questions; an undeclared assumption comes back as a result to check.

## 2. Write the brief

Every delegated task names:

- **Goal** — one outcome, in the project's own terms.
- **Scope** — paths, symbols, command, or question; where to stop.
- **Inputs** — files or reads it may rely on; do not make it rediscover what this session knows.
- **Constraints** — read-only or write allowed, no secrets, no network unless asked, project rules.
- **Output** — the exact shape wanted: pointers with `path:line`, JSON fields for `when` or
  `items`, or the files changed and how they were checked.

For `explorer`, ask for the ranges and findings — read what it named, never re-read what it
read. For `planner`, hand it the explorer's findings and the requirements. For `worker`, give
the agreed plan and the narrow verification command, and ask it to run that and report the
result. For `reviewer`, give the diff or plan and the project's rules, ask for evidence at
`path:line`, and say not to fix.

## 3. Shape the call

- **Single run**: `subagent({ agent, task })` when one child owns the task.
- **More than one run**: use `steps[]`, not repeated ad-hoc single calls when the runs depend
  on each other. `from` orders steps; independent roots are parallel (at most 4 in flight per
  call, 8 across the session); `when` guards on a parent's JSON field; `items` fans out over an
  array from a parent; `{previous}`, `{id.field}` and `{item}` wire the data.
- Ask a step whose reply feeds `when`, `items` or `{id.field}` for a bare JSON object, nothing
  else.
- Set `budget` (`runs`, `input`) on a workflow before a fan-out can outrun one turn. `runs`
  caps spawns before each one (extra fan-out items are noted, not started); `input` counts
  non-cached input tokens (`usage.input`) and is checked between waves, so a live wave finishes
  before later steps are skipped.
- Use `readOnly: true` for any child that only investigates. It has the workspace readers,
  `read_doc`, the read-only `code` tool and git's reading verbs, with no shell or network.
- `agentScope: "user"` is the default; use `"both"` or `"project"` only after reviewing a
  repository's `.pi/agents` — project agents are repository-controlled.
- **Jobs** are for shell commands, not agents: `job start` returns an id, then `status`,
  `logs`, `wait`, `send`, `kill`, `clear`. Use `wake: true` only when completion should start a
  turn; `detached` only when the work must outlive the session; `stdin: true` to drive an
  interactive program; `timeoutMs` to bound a start.

## 4. Verify the results

A child's reply is evidence, not truth. Before using it:

- Check the files and lines or command output it names; the main session owns the decision.
- Re-run a narrow command when the child changed code; do not accept "done" without its check.
- Treat a failed or partial run as a result to inspect (`status`, `logs`, error text), not as
  silence; a workflow result can contain partial rows.
- Integrate one result at a time; run the project's full gate at the end, not inside every child.

## 5. Report

- **Delegated** — what ran, with agent or step ids and jobs; what stayed local and why.
- **Result** — the verified outcome, with paths and the check that proves it; unresolved items
  and child assumptions named.
- **Next** — the action the user or main session owns; never present a plan or diff the main
  session has not read.

## Stop conditions

- The task is one read, or the answer only needs the current context: do not delegate.
- No `subagent` or `job` extension in the session: say which door is missing and do the work
  locally, or name the command.
- The child needs a decision only the user can make, or interactive plan approval: return the
  question here instead of spending a run.
- A workflow cycle, duplicate step id or over-cap fan-out: simplify the graph; never retry the
  same invalid graph.
- An untrusted project's `.pi/agents` asks to be loaded: confirm with the user before `agentScope`
  includes it.

## Quality gate

- Every delegated run has a goal, scope, constraints and an output contract.
- No task was delegated that a single local read could answer.
- Every child result used in the reply was verified against the tree or a command.
- JSON-only contracts were stated where `when`, `items` or `{id.field}` read them.
- No secret, credential or untrusted project agent was sent to a child.
- The reply names what ran, what it proved, and what the main session still owns.
