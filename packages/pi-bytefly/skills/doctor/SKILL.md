---
name: doctor
description: "Check a live Pi session and the installed packages for what is broken or degraded: probe the environment, project readiness (git, instructions, check command, team), roster, config, recall, board and worktrees, then the checkout's landing state, and return a read-only report — a mark per check, its finding condition, and up to three actions naming the fixing door. Use when a tool is missing or refusing, a card is stuck, or before a landing."
compatibility: "Pi >= 1.11.0; Git for the repo half; the shell and `pi` on PATH for the version probe, which a board round may close; rows owned by an extension that is not installed or switched off are skipped."
---

# Check the session, then the package

Goal: one read-only report that answers "is anything broken or degraded right now" — a mark per
check, the condition that made a check a finding, and the door that fixes each one. It fixes
nothing: the user decides, and the door is named rather than taken. Nothing is written, stored, or
recorded on the board — the report is the reply.

It writes nothing. That is the promise a reader has to be able to trust, so a repair is always an
action for the user, never a step this skill takes.

`next` picks the work, `board-triage` (from `@gavin-hu/pi-bytefly-team`) sequences the cards,
`review` (from `@gavin-hu/pi-bytefly-code`) checks a change before it lands, and `plan` approves a
change. This one answers the question none of them asks.

## 1. Take the request

- A symptom sentence ("the page says this session has no port"), a path, or `repo` is the scope.
- No request: run the session half; run the repo half only in this package's own checkout — root
  `package.json` names `@gavin-hu/my-pi-agent` or its `repository.url` matches this repository, and
  `CONTRIBUTING.md` is present — because its landing rules are its own.
- A sentence with a row in the project's troubleshooting page: name that row first, then run the
  check it points at. The row is the index, not the answer. A project with no such page gets the
  check the sentence names, or `none exists` rather than a borrowed row.
- One `question` call only when the scope decides which half runs; never an interview.

## 2. Probe, never guess

A check is a probe this session can already run: a tool call, a file read, or a fact it holds — its
own tool roster, the `[project readiness]` block, the `[MEMORY]` block's tail. Anything else is not
a check.

- A tool absent from your own roster is a fact, not a guess: that is how a missing extension shows.
- When the row's owning extension is absent from every loaded manifest, or switched off, skip the row
  and name it in the closing line — never `?` and never a finding. Skip only after the manifests were
  read; an unreadable manifest leaves its rows `?` with the reason.
- A probe that cannot run — the shell closed by a board round, a file or manifest unreadable — is
  `?` with the reason, never `✓`.
- Never run a mutating command, the project's gate, or its tests; never open another extension's
  health report. Those are actions, and only the user types them.
- [`references/checks.md`](./references/checks.md) is the table: one row per check, the probe it
  names, the condition that makes it a finding, and the one door that fixes it.
- Read only what a row needs: a probe is bounded to the file, the tool call, or the card it names.

## 3. Rank the findings

- `✕` breaks a surface now; `!` degrades one silently; `?` is unread. Rank every `✕` above every
  `!`, and inside each put what the user loses first ahead: a refused write, then a stale process,
  then a leftover.
- At most three actions in one run — one per finding, naming the door. A fourth finding is stated
  without an action, and the report says why.
- A finding whose fix needs a write is the user's action, never this skill's step.

## 4. Report

```text
doctor — session ✕ · repo ?        pi 1.11.0
──────────────────────────────────────────────────────────
✓ host        pi 1.11.0 meets the range package.json declares
✕ load        memory is absent and not in PI_DISABLED_EXTENSIONS
              → pi config → memory → enable, then restart Pi
! isolation   two clean worktrees older than the prune age
              → worktree prune
? branch      shell closed by the board round; git status not run
──────────────────────────────────────────────────────────
2 findings · 2 actions · 1 check unread
```

- **Header** names the scope, each half with the worst mark among its rows — `✕` over `!` over `?` over
  `✓`, and a half out of scope absent rather than `✓` — and the host version the checks read.
- **One row per check** in the table's order: the mark, then the check's name lowercased with spaces
  as `-`, then its word — `✓` clear, `✕` broken, `!` degraded, `?` unread. The row names its check,
  so the mark is never the only thing said.
- **The action** sits under the row it answers, indented, and starts with `→`.
- **The closing line** counts findings, actions and unread checks, and names every check skipped
  or not reached.
- **Skipped rows** are left out of the report — the half's worst mark is the worst among the rows it
  shows — and named in the closing line.
- **Narrow** — a reply over a bridge, 40 columns — drops the label column, puts the action on its
  own line, and keeps the mark first throughout.
- **Nothing on disk:** no file, no memory note, no card note.

## 5. Stop

- No findings: say so, name the checks that ran and the ones skipped, and stop. Never manufacture one.
- Every probe unavailable: report the doors it could not reach; a checkup that read nothing is not a
  clean bill.
- The symptom is a bug the tree reproduces: an issue carrying the sentence it printed.
- A finding needs a decision ("which extension", "land now or close"): one `question`, then stop;
  this skill does not choose.
- The gate or the formatter is the answer: name `bun run check` and let the user run it.

## Quality gate

- Every row in the reply is a row of the table, with its probe actually run — no inferred ✓.
- Every finding names the condition from its row, and every action names a real door.
- No `?` row is counted as clear, and every skipped or unreached check is named.
- A row is skipped only after every manifest was read: a missing extension is never a finding, and an
  unreadable manifest is never a skip.
- Nothing was written, fixed, restarted, pruned, released, or signed.
- The versions and paths the header states were read this run, not remembered.

## What this is not

- Not a fix: it never edits, prunes, releases, restarts, or signs.
- Not a second test runner: it reads a stated verdict and never runs the gate.
- Not another surface's health page: it hands the symptom over by name.
- Not a repo audit for arbitrary projects: `next` picks work, `review` checks a change, and the
  repo half exists only in this package's own checkout.
