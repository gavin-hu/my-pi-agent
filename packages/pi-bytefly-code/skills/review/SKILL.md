---
name: review
description: "Review a branch, diff or working tree before it lands: read the change against the project's instructions, plan acceptance and tests, use the code Review page when a person's line comments help, and return ranked findings with path:line evidence; read-only, it never fixes or commits."
compatibility: "Pi >= 1.11.0; the `codebase` extension for the code Review page (`code_review`, `/review`), and a git checkout for the comparison; the `reviewer` subagent is optional when the `subagent` extension is loaded."
---

# Review the change before it lands

Goal: a short, evidence-backed review of a change that answers "what breaks or drifts if this
lands?" — findings at `path:line`, each with the condition that makes it a finding and the
narrowest way to prove it. It fixes nothing: the user or the next task owns the edit.

This is the code pack's method for the diff; `doctor` checks the live session and packages,
`next` picks the work, `plan` owns an unapproved design, and the project's own instructions and
landing gate win over anything here.

## 1. Fix the scope

- **A named comparison** — `branch`, `last`, `change`, `uncommitted`, `staged` or `worktree`:
  use that preset; otherwise `change`.
- **A path or symbol** — narrow the read to it, but name what outside it remains unexamined.
- **Nothing named** — the current branch against its base, as the project defines it; in a dirty
  tree say which side was read and whether the working tree is included.
- **No diff** — report that there is nothing to review and stop; never invent findings from
  unchanged code.
- Read `AGENTS.md`, `CONTRIBUTING.md` and the plan or card criteria the change claims to meet
  before reading the diff; a project rule outranks a preference.

## 2. Gather the change

- Use the `git` tool's `status`, `diff` (with `stat` for the file list), `show` and `log`; use
  the `codebase` extension's `code_review` action `open` when a person should review the same
  diff line by line, and `comments` when a notice says they sent notes. Do not use
  `code_review` to browse files — `read` them.
- Read the changed hunks and enough surrounding code to judge them; do not read the whole
  repository. Check callers, types, tests and docs the change touches.
- Read the project's stated check or gate and what the session last recorded. Do not run the
  full gate by default; a narrow command or test that proves a finding may be run when it is
  safe and read-only in intent, and its command and output are quoted. Otherwise mark the gap
  `?`.

## 3. Find what would hurt

Review in this order, and reject style nits the formatter or linter already owns:

- **Correctness** — a bug, regression, broken edge case, race, off-by-one, swallowed error or a
  contract the changed code no longer meets.
- **Safety and boundaries** — secrets, unsafe paths, unbounded input, an extension importing
  another extension's modules, state that cannot survive `/resume`, or a layer import that
  reaches above its rank.
- **Tests and proof** — changed behaviour with no test, a test that pins the wrong thing, a red
  gate, or a claimed check never run.
- **Documentation and promises** — a README, instruction file, changelog or plan claim the code
  no longer meets; a new skill or extension missing its catalog row.

For every candidate, find the exact `path:line` and say what happens if it lands. Drop
anything you cannot point at; do not pad with speculative preferences.

## 4. Rank and report

Use the marks a reader can act on: `✕` breaks a surface or gate now; `!` degrades it silently
or leaves a real gap; `?` is unread or unverified. Rank `✕` above `!` above `?`.

- **Scope and method** — comparison, commit(s), file count, what was read and what was not.
- **Findings** — one per line or short block: mark, `path:line`, the condition, the evidence
  (quote or command output), and the narrowest check that proves it. At most three actions; a
  fourth finding is stated without an action and says why.
- **Verdict** — ready to land, blocked by a named finding, or waiting on a person's decision;
  never "LGTM" without stating what was reviewed and what was not.
- **Next** — the fix, test or question the user owns; this skill does not fix, commit, sign or
  close a review page with drafts.

## 5. The human Review page

- When the user wants to comment themselves, open `code_review({ action: "open", scope })` and
  give them the URL; leave the page open while they read.
- A sent comment arrives as a notice; read it with `code_review({ action: "comments" })` before
  changing code for it, and treat it as a finding to weigh, not an automatic edit.
- Close the page only when the user says so or the review is done; a draft on the page blocks
  close and is the reviewer's to send.

## Stop conditions

- The change is a plan under review, not code: use plan mode's review rather than this skill.
- The directory is not a git repository, or the comparison is empty: say so and stop.
- The user wants a fix, an implementation or a merge: review and hand off; act only when the
  task changes from review to implementation.
- `codebase` is not loaded: do the review from the `git` and read tools, and name the missing
  Review page rather than pretending to open it.

## Quality gate

- Every finding has a `path:line` that was opened, a condition and evidence.
- No style-only finding that the formatter or linter owns is in the list.
- The report names the comparison, the commit(s), what was read and what was not.
- Nothing was edited, fixed, committed, signed or dropped; a Review page with drafts was not
  closed.
- The verdict and the next action are readable without re-reading the diff.
