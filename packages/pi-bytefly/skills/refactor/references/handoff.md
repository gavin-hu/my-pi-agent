# After a candidate is chosen

The audit is over; this is execution, and its only promise is that behaviour did not change.
These are the rules that keep that promise — the rest is ordinary work.

## Before the first edit

- **State the behaviour contract.** One paragraph: what must stay true, which callers rely on it,
  and which parts are explicitly free to change. If it is ambiguous, ask now rather than
  discovering it in the diff. A contract that must outlive this reply goes in the project's plan
  file — a skill has no store, so nothing else survives the session.
- **Record a baseline.** Run the project's documented check and keep the result. A pre-existing
  failure is not this refactor's to fix, and a refactor that turns a test from red to green has
  changed something nobody asked about.
- **Record the surface**, if the language has one: the exported names and their declarations,
  as they are today.
- **Add characterisation tests first when the behaviour is untested.** They capture what the code
  does today — including the parts you consider wrong — because that is the only net under a
  structural change.

## While it moves

- **One structural change per step**, each with its own verification. A rename, an extraction, and
  a move are three steps, not one; a step that cannot be verified on its own is too large.
- **Never mix in** formatting, a bug fix, a dependency bump, or unrelated cleanup. If the new
  structure makes one of those obvious, finish, report it, and do it as its own change.
- **Ceremony by size**: plan mode and a worktree when the change spans files, touches a public
  surface, or has a step list you cannot write down up front; a todo list for the rest. Land
  through the project's own flow, never by hand on its protected branch.
- **Stop if it turns into a behaviour change.** Say so, and treat it as the design change it now
  is, rather than smuggling it through under the old name.

## Finishing

- Run the full check, not only the narrow command, and compare against the baseline.
- **Read the surface back.** `git diff -U0` in `bash` (the `git` tool has no context-width field) over the refactor, grepped for the declaration lines —
  `export`, `pub`, a Python `def` at module scope, a Go capitalised `func`. What it proves is
  narrow and worth saying exactly: **no exported declaration line changed** unless the contract
  freed it. A behaviour change behind an unchanged declaration is not caught here, and neither is
  a rename inside a body — those are the characterisation test's job, or nobody's.
- Report the diff's shape, what the check said, what the surface read showed, and what is still
  risky or unverified.
- Commit on the branch the work is on, and never on the protected one.
