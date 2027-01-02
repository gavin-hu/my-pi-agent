---
name: delegate
description: "Hand bounded work to isolated subagents and background jobs: decide what stays local, write a self-contained brief, pass findings along an agent chain, and verify results before integrating them. Use when work spans several delegations or a multi-run workflow, when composing explorer → planner → worker handoffs, or when a subagent's result must be checked and integrated; a single call follows the tool's own guideline."
compatibility: "Pi >= 1.12.0; the `subagent` extension for subagents and the `job` extension for background commands, both shipped with this package; a child inherits the session's model and thinking level unless its agent sets one, cannot ask the user and cannot delegate further."
---

# Delegate, then verify

Goal: hand a bounded piece of work to an isolated process and get back evidence the main session
can use. A subagent has its own context window; a job has its own process. The main session owns
the decision and the integration.

Protocol belongs to the tools: parameters, limits, flags and refusals live in `subagent` and `job`.
This skill owns the method — when to delegate, what the brief carries, how runs hand off, and how
results are verified and reported.

`next` picks the work, `review` checks a change before landing, `plan` owns interactive approval,
and `doctor` diagnoses a broken session. The project's own instructions win where they disagree.

## 1. Decide whether to delegate

Delegate when the work would bloat this context or can run independently:

- **Investigation** across several unknown files or a large area — `explorer`, read-only.
- **Planning** whose exploration should not enter this transcript — `planner`, read-only.
- **Implementation** that is self-contained and verifiable — `worker`.
- **Review** of a diff or plan by a second context — `reviewer`.
- **Long command** (build, test suite, watcher, dev server) — `job`.

Keep it local when a single grep or read answers it, when the user must answer mid-task, or when
the task needs interactive plan approval. Each child starts without this conversation: it costs
tokens and loses the shared context unless the brief carries what matters. Choose the fewest runs
that do the work. A child cannot ask the user and cannot delegate further; a decision only the user
can make stays here, and anything needing a child of its own is split here.

## 2. Write the brief

Every delegated task is self-contained and names:

- **Goal** — one outcome, in the project's own terms.
- **Scope** — paths, symbols, command, or question; where to stop.
- **Inputs** — files or facts it may rely on; do not make it rediscover what this session knows.
- **Constraints** — read-only or write allowed, no secrets or credentials, no network unless asked,
  the project's rules.
- **Output** — the exact shape wanted: pointers with `path:line`, JSON fields a workflow reads, or
  the files changed and how they were checked.

Use the tool's read-only option for any child that only investigates. Project-local agents are
repository-controlled: include them only after reviewing the repository's `.pi/agents`. The
parent-side handoff contract for each agent — what to give, expect back and verify — is in
[references/agents.md](./references/agents.md).

## 3. Compose the call

- One run for one owner; a declared workflow when more than one run depends on another.
- Independent roots may run in parallel; order dependent runs behind the step whose data they
  consume, and keep the graph acyclic with unique step ids within the tool's limits. A refused
  graph is simplified, never retried unchanged.
- Set the workflow's run and input caps before a fan-out can outrun one turn; a capped fan-out
  reports what was not started rather than silently dropping it.
- When a later step reads a parent's field, ask that parent for a bare JSON object and pass it by
  its step id.

## 4. Background jobs

A `job` is a shell command in its own process, not an agent:

- Start a command as a job when it would block the turn (build, test suite, watcher, dev server).
- Wait for its result when the next action needs it; otherwise inspect status and logs while other
  work continues.
- Treat a failure or an empty-looking result as something to inspect in its status, logs and error
  text, not as silence.
- Stop a run you no longer need and clear finished ones; report the job id and its final outcome.

## 5. Verify the results

A child's reply is evidence, not truth. Before using it:

- Check the files and lines or command output it names; the main session owns the decision.
- Re-run a narrow command when the child changed code; do not accept "done" without its check.
- Treat a failed or partial run as a result to inspect (status, logs, error text), not as silence;
  a workflow result can contain partial rows.
- Verify proportionally: spot-check the ranges and claims of a read-only explorer, re-run the check
  for a worker's change, and open the lines a reviewer cites.
- Integrate one result at a time; run the project's full gate at the end, not inside every child.

## 6. Report

The reply names three things:

```text
Delegated — what ran (agent or step ids, job ids); what stayed local and why
Result — the verified outcome; proof at path:line or command output; check: <narrow command> → <result>
Open — unresolved items, child assumptions to confirm, what the user or main session owns
```

- Never present a plan or diff the main session has not read.
- Name what was not read or skipped and why.

## 7. Stop conditions

- The task is one read, or the answer only needs the current context: do not delegate.
- No `subagent` or `job` extension in the session: say which door is missing and do the work
  locally, or name the command.
- The child needs a decision only the user can make, or interactive plan approval: return the
  question here instead of spending a run.
- A workflow cycle, duplicate step id or over-cap fan-out: simplify the graph; never retry the same
  invalid graph.
- An untrusted project's `.pi/agents` asks to be loaded: confirm with the user first.
- A child fails or returns partial work: inspect status, logs and error text before retrying or
  taking over.
- Anything that would need a child of its own: split it here; a child cannot delegate.

## 8. Quality gate

- Every delegated run has a goal, scope, inputs, constraints and output contract.
- No task was delegated that a single local read could answer.
- Every child result used in the reply was verified against the tree or a command, with the check
  quoted.
- JSON-only contracts were stated where a later step reads a reply's fields.
- No secret, credential or untrusted project agent was sent to a child.
- No child was asked to ask the user, delegate further, or run the full gate.
- The reply names what ran, what it proved, and what the main session still owns.
- No tool parameter, flag, action list or concurrency limit is restated in this skill; the tools
  own them.

## What this is not

- Not a tool reference: parameters, limits, flags and refusals belong to `subagent` and `job`.
- Not a plan gate: interactive approval belongs to plan mode.
- Not a work selector: `next`, `doctor`, `review` and `board-triage` own their questions.
- Not a worker: the main session integrates and verifies; children only return evidence.
