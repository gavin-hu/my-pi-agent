---
name: init
description: "Initialize or refresh a project's agent instructions (AGENTS.md, or AGENTS.override.md when it shadows one) from repository evidence plus one short interview, reviewed as a plan before a line is written. Run /skill:init to start it."
disable-model-invocation: true
---

# Initialize agent instructions

Goal: create or update the instruction file Pi reads at the project root, from the
repository's evidence plus the few facts only the user knows. Plan mode is the gate:
enter it with `plan` action `enter` if it is not active; a decline or refusal stops the
skill, and nothing is written before approval.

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

`references/questions.md` holds the questions, default sets and label rules: take the
first matching row, drop what the sheet resolved, apply the modifiers, and ask in the
order written. One `question` call at most, with the row's headers and the sheet's
labels. When the call is not made (nothing unknown, unavailable, or cancelled), continue
from the sheet and record each gap as an assumption. An answer that contradicts the
code is intent: keep both in the plan rather than choosing quietly.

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

`## Goal` (what lands, then `— not-doing:` lines); `## Context` (the sheet, the set row it
derived, each answer's use, `— files: ~ \`<path>\`` — `+` new, `−` removed — and the draft or
a fenced before/after diff); optional `## Alternatives` (chosen `over` rejected — because);
`## Rules` (invariants or `— none: why`); `## Contracts` (the `D` rules, one bullet each, or `— none: why`);
`## Risks` (each `— guard: <guard>`, or `— none: why`); `## Verification` (a `- [ ]` claim
each ending `— run: \`<command>\`` or `— judged`: every command and path traced to `path:line`,
the `gates` row's test run, the read-back equal to the draft; optional first-line `— keeps:
<now> → <after>`); `## Steps` (write or edit the target, read it back, run its gate — each ending
`— gate: <command>` or `— gate: judged`). `## Files` is composed from the `— files:` marks. Save
with `plan` action `write`, present its file with `plan` action `present`; a refinement
rewrites the same file with `file` and presents again.

## 7. Apply and report

Edit the target only — `write` for a new file, one `edit` call for a `stale` one —
read it back from disk, re-run `D1`–`D20` against what is there, and run the gate. A
check that fails for something the instruction file cannot cause is unrelated, not
the draft's fault. Report the path, the class, whether the interview was answered or
fell back, the reviewer's open findings, and the gate's result; name a missing fact
rather than filling it.

## Stop conditions

- A declined gateway, a secret-shaped file, or a fact with no `path:line`.
