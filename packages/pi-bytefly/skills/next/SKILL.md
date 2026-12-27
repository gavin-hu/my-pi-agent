---
name: next
description: "Decide what to do next: a short numbered list of todos, each with path:line evidence, the command that starts it, and the ceremony it needs. Reads the conversation's own record when it has done work, and the project's state when it has not; read-only, it never edits, commits, or starts the work. Use when asked what to do next, where to pick up, what is left, or what to work on now."
compatibility: "Git for status, diff, log and the churn window; works read-only with no network."
---

# Suggest the next todos, by priority

The deliverable is a short numbered list of next todos in priority order, each with the
evidence for it. This is a triage: do not edit, commit, tag, or start the first item. Read the
project's own instructions first; where they disagree, the project wins.

Two neighbours own narrower questions: which of many open cards comes first is `board-triage`
(with the team pack), and whether a ready change should land is `review` (with the code pack).
When the request is scoped to one, name it and hand over instead of returning a generic list.

A next-steps block the host draws itself is not this skill's output: it is the reply's
suggested follow-up, while this skill inspects state and its list survives the conversation.

## 1. Read the request

The host appends the text after the command here as the request: `<prompt>` in
`/skill:next [what you want] [@path ...]`, before any reading, in up to two parts.

- **What you want** — a question, goal, or topic: it chooses the shortlist's subject, keeps only
  the sources that answer it, and says which it kept; a named release, file, or feature is the
  filter.
- **One or more paths** — `@src`, `src`, or `packages/api`, in the sentence or beside it.
  Resolve each from the working directory and take the evidence there: its diffs, plan steps,
  roadmap items, and changelog scope. A missing path is asked about, never guessed.
- **Both**, the usual case: `/skill:next plan file outline @extensions/plan/` is about that
  outline, so a roadmap item outside the path is not a candidate.
- **An imperative** — "fix the failing test" is one piece of work, not approval: answer with
  that item alone, evidence and starting command included, and ask before starting.
- **No prompt** — §2's source rule decides. **Unreadable** — triage anyway and say how you
  read it, so a misreading shows rather than silently narrowing the list.

## 2. Choose the source

The conversation picks the source, never the request:

- **This conversation** — the source once it has done work. Read its record: the todo list, the
  goal, the approved plan and its ticked steps, subagent and job results. Its loose ends are
  the candidates: uncommitted files or recorded paths, an unapproved plan, a check never run, a
  documented behavior changed without a doc or changelog edit.
- **The project's real state** — only when the conversation is empty: its loose work, broken
  promises, and unfinished ones.

Empty means the conversation has done no work yet, not that it has no messages: no todo list, no
goal, no approved plan or ticked step, no subagent or job result, no path recorded, no edit or
commit from this session — the request itself never counts.

## 3. Gather evidence

Follow the project's own tool discipline and say what you could not read;
[`references/evidence.md`](./references/evidence.md) holds the profile facts and the reads, with
what each proves. The tree is evidence in both sources: check every candidate against the code,
and never let a clean conversation fall back to the tree to fill its list.

When the request names structure — "where is this tangled", "what should I refactor" — use the
structural read in [`references/evidence.md`](./references/evidence.md): one candidate per signal,
with `path:line`, the confirmation read that is not the measurement, and the narrow verification
command. A structural candidate is one item among the list, not a separate audit, and it never
mixes a behaviour change into the same item.

## 4. Verify and filter

A candidate is not a suggestion until it has one concrete artifact: a path with line numbers,
a command's output, a diff hunk, or a failing test name. If you cannot point at it, drop it.

- Reject anything already done, documented as a non-goal, or blocked on a decision the user has
  not made — say which, and ask if it matters.
- Keep a bug separate from a preference, and a refactor separate from a fix.
- Never invent work to fill the list. An empty list is a valid answer.

## 5. Rank by priority

Priority is what it would cost to lose the work, cheapest loss first: the first item is the one
to start, and a later item is not its alternative.

- **Loose work** — a dirty tree, an unapproved plan, a check never run, an unmerged branch, a
  scratch tree left behind, a stopped job.
- **A broken promise** — a README, roadmap, or doc claim the code no longer meets; a released
  behavior with no test.
- **An unfinished promise** — a stated roadmap item, the steps an approved plan has left, a
  documented limitation with no item, an unreleased change with no changelog entry.
- **New reach** — a capability nobody asked for, and only when the three above are empty.

Label each item with the ceremony it needs, never with its order: **small fix** (cheap, safe,
unblocks the rest), **needs a plan** (spans files or a public surface), **later**.

Cap the list at three to five items and let a tier be empty: a roadmap restated as ten
suggestions is not a triage. Number the items, and invent no score beyond the number; where two
rank alike, prefer the fast check. The reason must be readable.

## 6. Report

- **State** — one paragraph: the source and why, the scope and how the prompt was read, the
  branch, what is dirty, what is unreleased, whether the check passes, and the profile facts the
  list rests on — VCS, check command, where work is tracked. Name what you could not read.
- **The list** — the numbered todos, in priority order: label, action, the evidence at
  `path:line` or the command output that proves it, the starting command, effort (S/M/L), and a
  link to the file.
- **Rejected or stale** — one line each, with the reason the roadmap, changelog, or plan entry
  no longer applies.
- **Next step** — ask which item to start, and end the reply on that question; §7 begins on the
  answer.

If the host expects a closing block, keep it to the top two or three choices as one line each;
the evidence stays above, never repeated there.

## 7. Handoff

When the user picks an item the audit is over: restate it as a task with its acceptance test,
then follow the project's own instructions for planning, isolation, and commits — use a plan
when one spans files or a public surface or has an unknown step list and the project has that
step (a small one is a todo list). Run the project's check first for a baseline, and finish
with the full check.

## 8. Stop conditions

- Nothing worth doing: say so, with what was checked, instead of inventing work.
- A rebase, merge, bisect, or conflict in the tree: reconciling it is the only next item.
- The project has no work tracking: say the list is derived from version control and the check
  only, and suggest recording the plan or roadmap the project is missing.
- A candidate needs a destructive command (a branch delete, a worktree prune, a history
  rewrite) to start: name it as a decision for the user, not as a step.
