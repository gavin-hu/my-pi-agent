---
name: init
description: "Initialize or refresh a project's agent instructions (AGENTS.md, or AGENTS.override.md when it shadows one) from repository evidence plus one short interview, reviewed as a plan before a line is written. Run /skill:init to start it."
disable-model-invocation: true
---

# Initialize agent instructions

Goal: create or update the instruction file Pi reads at the project root, from the
repository's evidence plus the few facts only the user knows. Plan mode is the gate:
nothing is written before approval, and a declined plan mode ends the skill.

## 1. Target

A root `AGENTS.override.md` replaces `AGENTS.md` and `CLAUDE.md` in that directory, so
it is the target: a new `AGENTS.md` beside it would be dead text. Read the other
instruction files and note how they relate. Report an override above the project root
or in the agent directory; never edit outside the project.

## 2. The sheet

One table: `field | value | source path:line | resolved|unknown`, over `stack`,
`packageManager`, `install`, `build`, `test`, `lint`, `typecheck`, `check`,
`generated`, `vendored`, `boundaries`, `purpose`, `audience`, `traps`, `isolation`,
`done`, `deps`, `release`, `related`, and `gates` — every test that reads the
instruction file, since those are its acceptance tests. Sources: manifest and
lockfile, README and docs index, source layout, tests, CI, formatter config,
`.gitignore`, and the other instruction files.

- A large repository is handed this schema, not "go and look": delegate it to
  `explorer` and keep its empty fields empty.
- Never read `*.env`, `.env*`, `*.pem`, `*.key`, `id_*`, or a file whose name says
  credentials; read the `*.example` and the docs instead.
- A field with no `path:line` stays `unknown`: asked or omitted, never inferred.

## 3. Classify

`new`, `stale`, `accurate`, or `empty` (no code yet). **`accurate` reports and exits**:
name what was checked and why nothing is owed, write no plan, change no file.

## 4. The interview

`references/questions.md` holds the questions and the set each state asks: take the
first matching row, drop what the sheet resolved, and ask in the order written; an
empty set means no call. One `question` call, once, with every label from the sheet.
If the tool is unavailable or the user cancels, continue from the sheet and record
each gap as an assumption. An answer that contradicts the code is intent: keep both
in the plan rather than choosing quietly.

## 5. Draft, then a cold read

Draft for `new` or `empty`; exact hunks for `stale`, each justified by a sheet field
or an answer's header; nothing for `accurate`. Read `references/draft.md` before
drafting and again before saving the plan — its `D1`–`D20` are the file's content
rules, and the plan names that range as what the draft was re-read against.

An accurate-but-verbose file stays verbose: a line changes only when a field or an
answer says so, and if roughly a third of the file would change, offer `Rewrite` as
its own choice and name what would be removed.

Then hand `reviewer` the draft or diff and the sheet, nothing else, and keep a
finding you overrule as a `## Risks` line. Skip the cold read only for `empty`.

## 6. The plan

`## Goal` (the claim, then `— not-doing:` lines); `## Context` (the sheet, the set row it
derived, each answer's use, `— files:` the target, and the full draft or a fenced before/after
diff); `## Rules` (the invariants the file must keep, or `— none: why`); `## Contracts` (the
rules the file must obey, cited by `D` number); `## Risks` (`— guard:` each); `## Verification`
(a `— keeps:` line, then a `- [ ]` claim each: every command, path and package traced to
`path:line` — judged; the `gates` row's test — `run:` it; the read-back equals the draft —
judged); `## Steps` (three actions: write or edit the target, read it back, run its gate —
`— gate:` each). `## Files` is composed from the `— files:` marks. Save it, present it, and a
refinement rewrites the same file and presents again.

## 7. Apply and report

Edit the target only — `write` for a new file, one `edit` call for a `stale` one —
read it back from disk, re-run `D1`–`D20` against what is there, and run the gate. A
check that fails for something the instruction file cannot cause is unrelated, not
the draft's fault. Report the path, the class, whether the interview was answered or
fell back, the reviewer's open findings, and the gate's result; name a missing fact
rather than filling it.

Stop on a declined gateway, a secret-shaped file, or a fact with no `path:line`.
