# subagent — hand a task to another agent

`subagent` gives one task to a specialist agent running in its own Pi process.
The child gets a fresh context window, so a broad search or a second opinion does
not fill your conversation; only its final reply comes back.

<img src="../../assets/screens/hand-off.png" alt="A `subagent parallel · 2 tasks` block in a session: `1/2 tasks · 1 failed`, the explorer that found the retry logic in 8.0s, and the worker whose run ended `Error: check failed: unresolved import` — one block for two children, each on its own rail" width="1678" height="1599">


- **Isolated by design**: each agent has its own context and an explicit tool
  allowlist, so a `worker` cannot reach back into `subagent`.
- **Four built-ins**, no files needed: `explorer`, `planner`, `reviewer`,
  `worker`.
- **One, many, or in order**: a single agent, up to eight in parallel (four at a
  time), or a chain where `{previous}` carries the last step's output.

## What you can do

| What you want | What to do |
|---|---|
| Search a codebase without filling the context | ask for an `explorer` to find it |
| Get a review of a diff | ask for a `reviewer` |
| Run three investigations at once | ask for parallel tasks |
| Do steps in order | ask for a chain; each step gets the previous output |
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
`chain[]` for ordered steps. Plus optional `cwd`, `agentScope`
(`user`/`project`/`both`), and `readOnly`. An unknown agent name is refused with the
roster it resolved.

**Bounds.** Parallel: 8 tasks, 4 at once. Chain: 8 steps, stops at the first
failure. What a step hands the next through `{previous}`: 24 KiB. What one result
hands the model: 50 KiB; the tool details keep a bounded record, and the child's
whole stream is at the log path the record names. A session: 8 delegated children
in flight, counted across calls by what each call plans to start — a batch of 8
reserves all eight, so a second call waits rather than doubling the pool, and a
call that would exceed the eight is refused whole before any child starts.

**Workflows — the drawing only.** A result whose details carry a `steps` graph draws as a
workflow instead of a row per process: a rollup counted in **steps**, one row per
step, a fan-out as one row carrying its own run count, and a footer that counts every
process — so a six-step block can close on fourteen runs, and the two numbers never
share a fraction. A step no predicate let through draws `–` and the word that says why:
`skipped · clean=false` is a predicate saying no, `not reached · waits on fix-a` is an
upstream failure that ate it. `ctrl+o` opens the graph: the contract a step's output
parsed as, what it feeds, and a fan-out's runs dotted `4.1 … 4.11`, never flattened to
`1..11`. A declared budget is one faint fact on the last row.

Nothing dispatches a workflow yet — the orchestration that would build one is its own
card, and this page describes the block it will draw. Until then the call takes the
three shapes above, unchanged.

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
