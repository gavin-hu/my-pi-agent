# Agent handoffs

The parent-side contract: what to give each built-in agent, what to expect back, and how the main
session verifies it. Each agent's own output format lives in its definition in the `subagent`
extension (`extensions/subagent/agents.ts`); tool parameters and background-job controls live in
the `subagent` and `job` tool definitions. Neither is copied here.

The brief's five elements (goal, scope, inputs, constraints, output) apply to every row. When a
later workflow step reads a reply's fields, ask for a bare JSON object and pass it by step id.

| Agent | Call it when | Give it | Expect back | Parent verifies |
|---|---|---|---|---|
| `explorer` | An investigation spans several unknown files or a large area, and the full read would bloat this context. | The question, paths or symbols to search, the stop boundary, and output as `path:line` ranges. | Files with exact line ranges, findings, cross-file connections, and where to start; or a one-line "not found". | Read the ranges it named first; do not re-read what it read. Spot-check key claims against the tree. Treat its pointers as evidence, not truth. |
| `planner` | A plan is wanted without adding exploration to this transcript, as a headless or chain step — not interactive approval, which belongs to plan mode. | Explorer findings or the session's context, the requirements, constraints, and the files in scope. | A goal, numbered plan steps, files to modify, new files, and risks; it edits nothing. | Check each step against the current code and requirements. Resolve missing decisions here; never execute the plan verbatim without reading it. |
| `worker` | A self-contained implementation can be done and verified in isolation. | The agreed plan or concrete change, the files in scope, constraints, and the narrow verification command to run. | What was done, the files changed, notes, and the narrow check's result. | Inspect the changed files, then re-run the narrow command yourself. Run the project's full gate once at the end. |
| `reviewer` | A diff or plan needs an independent read by another context. | The diff or commit range, the plan if reviewing one, the project's rules, and "report only — do not fix". | Findings with `path:line`, files reviewed, and a summary; it edits nothing. | Open each cited `path:line` and confirm the condition and evidence. Drop anything not reproducible; fix nothing during review. |
| `job` | A shell command would block the turn: build, test suite, watcher, dev server. | The command, working directory, a label, why it belongs in the background, and whether the next step needs its result. | A job id immediately, then status, logs and the final outcome when polled or awaited. | Read the final status, logs and error text before using its output. Stop abandoned runs, clear finished ones, and report the job id and result. |
