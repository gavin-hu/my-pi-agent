# Hand a task to another agent

`subagent` gives one task to a specialist agent running in its own Pi process.
The child reads files and runs commands in a context of its own, so a broad search
does not fill your conversation — only its final reply comes back. This
walkthrough takes one agent, then a batch of steps, then a step that waits on another.

You need Pi and this package installed — see [Install](../install.md).

## Ask for one

Say what you want found, not which tool to use:

```text
Find where the HTTP client retries, and show me the lines.
```

The model calls an `explorer`, which has the readers and nothing else:

```text
subagent({ agent: "explorer", task: "Find where HTTP is retried" })
```

What comes back is the summary and the call's usage, folded in the transcript.
What you should see is the answer — file and line, or the reason it is not there —
not a second copy of the search.

## Ask for three at once

A question with independent halves is one call:

```text
In parallel: have one agent trace where sessions are persisted, one check which
settings are read at startup, and one review the retry diff.
```

Each task is its own child with its own allowlist, so one cannot reach back into
`subagent`. What the model writes is one `steps` list, one step per investigation and nothing
between them; a call runs four at once and takes up to twelve. A step that fails is reported as
that step, and the others still finish.

## Do steps in order

When the second move needs the first one's answer, ask for them in order:

```text
Chain it: first find the config loader, then have the next agent list every key
it accepts.
```

That is the second step naming the first — `from: ["loader"]` — and writing `{previous}` where
it wants the answer, which is the first step's reply, up to 24 KiB of it. A step that fails
starves the steps below it rather than running them on an answer that never arrived, and the
block says which step was never reached and what it waited on.

## Ask for a narrower child

When the answer is all you want, say so in the sentence — the parameters are
called by name when you do:

```text
Have a read-only agent check whether any caller of the retry helper passes a
negative count, and do not let it write anything.
```

That is `readOnly: true`: the reader toolset, whatever the agent file says. Plan
mode turns it on for you. `agentScope` is the other one you may want: `user` for
your own agent files, `project` for the repository's `.pi/agents`, or both — and an
untrusted project's agents are offered, not assumed, so the dialog names them
before any runs. `cwd` roots a run or a step elsewhere: the worktree a `worker`
should write in.

An agent name that resolves to nothing is refused with the roster it did find.

## Where to go next

- [`subagent`](../extensions/subagent.md) — the four built-ins, every parameter,
  the caps, and its setting.
- [`plan`](../extensions/plan.md) — read-only delegation while you plan.
- [`worktree`](../extensions/git.md) — the checkout a worker's writes land
  in.
