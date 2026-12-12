# subagent — hand a task to another agent

`subagent` gives one task to a specialist agent running in its own Pi process.
The child gets a fresh context window, so a broad search or a second opinion does
not fill your conversation; only its final reply comes back.

<img src="../../assets/screens/hand-off.png" alt="A `subagent parallel · 2 tasks` block in a session: `1/2 tasks · 1 failed`, the explorer that found the retry logic in 8.0s, and the worker whose run ended `Error: check failed: unresolved import` — one block for two children, each on its own rail" width="1678" height="1599">


- **Isolated by design**: each agent has its own context and an explicit tool
  allowlist, so a `worker` cannot reach back into `subagent`.
- **Four built-ins**, no files needed: `explorer`, `planner`, `reviewer`,
  `worker`.
- **One, many, in order, or a graph**: a single agent, up to eight in parallel (four at a
  time), a chain where `{previous}` carries the last step's output, or a declared
  workflow that guards a step and fans out over what an earlier one found.

## What you can do

| What you want | What to do |
|---|---|
| Search a codebase without filling the context | ask for an `explorer` to find it |
| Get a review of a diff | ask for a `reviewer` |
| Run three investigations at once | ask for parallel tasks |
| Do steps in order | ask for a chain; each step gets the previous output |
| Run a step only if an earlier one found something | ask for a `steps` workflow with a `when` guard |
| Do one thing per file an earlier step found | `items: { over: "scan.files" }` on that step |
| Use your own agent files | `agentScope` — user, project, or both |
| Force a delegation that cannot write or fetch | `readOnly: true` (plan mode does it for you) |
| Give a step its own directory | `cwd` per task or step |

## Try it

```text
Use the explorer agent to find where the HTTP client retries.
```

The model calls:

```text
subagent({ agent: "explorer", task: "Find where HTTP is retried" })
```

The child works in its own process; the reply is the summary, with its usage.
[Hand a task to another agent](../tutorials/first-delegate.md) walks one agent, a
parallel batch, and a chain.

## Reference

**Built-in agents.**

| Agent | Can use | For |
|---|---|---|
| `explorer` | read, grep, find, ls, read_doc | recon: files, line ranges, where to start |
| `planner` | the same readers | planning in an isolated context; never edits |
| `reviewer` | readers, plus `bash`, which its prompt keeps to inspection | bugs, security, maintainability |
| `worker` | read, write, edit, bash, grep, find, ls, read_doc | general execution; reports what changed |

**The call.** One mode per call: `agent` + `task`; `tasks[]` for a parallel batch;
`chain[]` for ordered steps; `steps[]` for a declared workflow. Plus optional `cwd`,
`agentScope` (`user`/`project`/`both`), `readOnly`, and `budget` for a workflow. An
unknown agent name is refused with the roster it resolved.

**Bounds.** Parallel: 8 tasks, 4 at once. Chain: 8 steps, stopping at the first
failure. What a step hands the next through `{previous}`: 24 KiB; what one result
hands the model: 50 KiB, with the bounded record and the child's log path on the
details. A session: 8 delegated children in flight, counted across calls by what
each call plans to start — a batch of 8 reserves all eight, so a second call waits
rather than doubling the pool, and a call over the eight is refused before any child
starts. A workflow holds 4, since it never runs more than 4 at once.

**Workflows.** `steps[]` declares a graph: `from` names the steps a step waits on,
`when` guards one, and `items` runs one agent per element of a parent's array — `{
id: "sweep", agent: "worker", from: ["scan"], items: { over: "scan.files", max:
8 } }` is one worker per file the scan found. A call runs it in waves, each step
starting when every parent has settled, under one pool of 4: the graph is fixed
once written, and only the *decisions* are late.

A step's last message is read as JSON, and that object is its **contract** — `field`
walks it (`scan.clean`, `scan.files.0`). Ask each step for one bare object and no
prose: a fenced or chatty reply is a contract nobody can read, so every guard and
fan-out below it has nothing to decide from. `when.op` is `eq` (the default), `ne`,
`exists`, `in`, `gt` or `lt`, and an absent field skips the step, because a guard
nobody can evaluate is never a yes. The operator stays out of the block: `skipped ·
clean=false` prints the fact that was read, not the rule that was asked.

A **failed step starves its descendants** (`not reached · waits on fix-a`), while a
**fan-out that loses a child does not**: its tally carries the misses (`9/11 · 2
failed`) and the step below still runs. `budget.runs` (24 undeclared, 48 at most) and
`budget.input` are spent before the run that would break them, and only a declared
cap draws the `budget:` row.

**The block.** A workflow draws as steps, not a row per process: a rollup counted in
**steps**, one row per step, a fan-out as one row carrying its own run count, and a
footer counting every process — so a six-step block can close on fourteen runs, and
the two numbers never share a fraction. `ctrl+o` opens the graph: the contract a
step's output parsed as, what it feeds, and a fan-out's runs dotted `4.1 … 4.11`.

**Plan mode.** The tool stays active but every call is forced read-only.

**Read-only.** The child gets the workspace readers and `read_doc` — never a writing
tool, a shell, or anything that reaches the network. Search and fetch are one
channel: a query string carries text out as surely as a request body, so a child
working from a page it was handed could otherwise post a document it read. Your
session searches and fetches, and hands the text over. That narrows what a child may
do rather than sandboxing it: `read_doc` still reads any document the process can.

**Project agents.** A `.pi/agents` directory loads only when the project is
trusted, so a repository cannot inject a prompt by adding a file.

## Limits

- A run holds the turn until it finishes; `job` owns work you want to keep
  running in the background.
- Children inherit your model and thinking level unless the agent overrides them.
- A subagent's tools are granted, not filtered: `reviewer` holds the same `bash` a
  `worker` does, and only its prompt keeps it to `git diff/log/show`. One name is the
  exception — `subagent` is dropped from a child's allowlist even when its file declares it.
- A child cannot delegate further. Every child's environment carries a marker, and a
  delegation started from inside one is refused with that sentence rather than spawning a
  grandchild. The refusal is the gate rather than the allowlist: an agent that declares no
  `tools` inherits your whole default set, which no list of ours can narrow.

## Settings

| Key | Default | What it does |
|---|---|---|
| `timeoutMs` | five minutes | Deadline per child run (`0` disables); on expiry the whole process group is killed. |

It lives in the `subagent` section of `bytefly.json`
([configuration](../configuration.md#subagent--delegated-runs)). To switch the
extension off, toggle `subagent` in `/bytefly`; the tool goes with it.

## Learn more

- [Hand a task to another agent](../tutorials/first-delegate.md) — the walkthrough.
- [`plan`](../extensions/plan.md) — read-only delegation while planning.
- [`board`](./team.md) — delegating between sessions, not agents.
- [`worktree`](../extensions/git.md) — where a worker's writes land.
