---
name: init
description: "Initialize or refresh a project's agent instructions — the root context file Pi loads first (AGENTS.override.md, AGENTS.md, AGENTS.MD, CLAUDE.md, CLAUDE.MD) — from repository evidence plus one short interview, reviewed as a plan before a line is written. Use when a project has no instruction file or its instructions are stale; run /skill:init or let the agent invoke it."
---

# Initialize agent instructions

Goal: create or update the instruction file Pi reads at the project root, from the
repository's evidence plus the few facts only the user knows. Plan mode is the gate for a
write: only `new`, `empty`, or `stale` enter it (see §3), and nothing in the project is
written before approval.

## 1. Target

Pi loads at most one instruction file per directory, the first that exists:
`AGENTS.override.md`, `AGENTS.md`, `AGENTS.MD`, `CLAUDE.md`, `CLAUDE.MD`. The target is
the first existing one at the project root, or `AGENTS.md` when none exists. A new
`AGENTS.md` beside a lower-priority loaded file (`AGENTS.MD`, `CLAUDE.md`, `CLAUDE.MD`)
makes that file dead text; beside `AGENTS.override.md`, the new `AGENTS.md` is the dead
text. Name the shadowing under `related` and in the plan; the `Target` answer may edit the
loaded file in place or consolidate it into `AGENTS.md` and remove the loaded file. Pi
also loads context files from ancestor directories and the agent directory: read them and
report a root context file above the project root or in the agent directory, never edit
outside the project, and do not copy a rule one already carries (D10). Instruction files
nested in packages are linked or left alone, never created or edited here.

## 2. The sheet

One table: `field | value | source path:line | resolved|unknown`, over `stack`,
`packageManager`, `install`, `build`, `test`, `lint`, `typecheck`, `check`,
`generated`, `vendored`, `boundaries`, `purpose`, `audience`, `traps`, `isolation`,
`done`, `deps`, `release`, `commits`, `related`, and `gates` — every test that reads
the instruction file, since those are its acceptance tests. Sources: manifest and
lockfile, README and docs index, source layout, tests, CI, formatter config, `.gitignore`,
the contributor guide, recent git subjects, and the other instruction files. Gather
read-only and never with a shell: build the sheet with `read`, `grep`, `find`, `ls`, the
read-only `code` tool when a CodeGraph index exists, `git`'s reading verbs, and a
read-only `subagent` when delegating to `explorer`.

- A large repository is handed this schema, not "go and look": delegate it to
  `explorer` and keep its empty fields empty. If `explorer` is unavailable, read the
  schema directly and record the fallback.
- Never read `*.env`, `.env*`, `*.pem`, `*.key`, `*.p12`, `id_*`, `.netrc`, `.npmrc`,
  `secrets.*`, `.aws/credentials`, `kubeconfig`, or any path named for credentials or
  secrets in any language; read the `*.example` and the docs instead.
- A field with no `path:line` stays `unknown`: asked or omitted, never inferred.
- `gates` stays `unknown` when no test reads the instruction file; verification is
  `— judged` then.

## 3. Classify

Classify once, from the sheet: `empty` (nothing but an initial commit, and no
instruction file — not merely no code), `new` (an existing project with no instruction
file), `stale` (an instruction file exists and the sheet contradicts a command, path or
rule in it), or `accurate` (an instruction file exists and the sheet contradicts
nothing it says). **`accurate` reports and exits**: name what was checked and why
nothing is owed, write no plan, change no file, and enter no plan mode. For `new`,
`empty`, or `stale`, enter plan mode with `plan` action `enter` if it is not active; a
declined or refused gate (no UI, or plan mode unavailable) stops the skill and names the
door it needs.

## 4. The interview

[`references/questions.md`](./references/questions.md) holds the questions, default sets
and label rules: scan the rows in the order written (specific before broad), collect the
headers of every matching row that the sheet left unresolved, skip repeats, and ask the
first four in that order.
That is one `question` call at most; the `Rewrite` choice in §5 is the one other call.
When the call is not made (nothing unknown, unavailable, or cancelled), continue from
the sheet and record each gap as an assumption. An answer that contradicts the code is
intent: keep both in the plan rather than choosing quietly.

## 5. Draft, then a cold read

Draft for `new` or `empty`; exact hunks for `stale`, each justified by a sheet field
or an answer's header; nothing for `accurate`. Read [`references/draft.md`](./references/draft.md)
before drafting and again before saving the plan — its `D1`–`D21` are the file's content
rules, and the plan names that range as what the draft was re-read against.

A stale file whose remaining lines are accurate stays verbose: a line changes only when
a field or an answer says so, and if roughly a third of the file would change, offer
`Rewrite` as its own choice through one `question` call — `Rewrite` or `Keep it and edit
only the stale lines` — and name what would be removed.

Then hand `reviewer` the draft or diff and the sheet, nothing else, and keep a
finding you overrule as a `## Risks` line. Skip the cold read only for `empty`; if
`reviewer` is unavailable, self-review against the sheet and record the skipped cold
read as a `## Risks` line.

## 6. The plan

Build the plan from the `plan` tool's own skeleton and section rules, adding what `init`
owes: `## Goal` with its `— not-doing:` lines; `## Context` with the sheet, the set row it
derived, each answer's use, `— files:` marks for each target (`~` changed, `+` new, `−`
removed), and the draft or a fenced before/after diff; optional `## Alternatives`,
`## Rules` (the `D` rules the draft relies on, one bullet each, plus the `D1`–`D21` range
the draft was re-read against, or `— none: why`), `## Contracts`, and `## Risks` (each
overruled finding as `— guard: <guard>`, or `— none: why`); `## Verification` with a
`- [ ]` claim each ending `— run: \`<command>\`` or `— judged`, every command and path
traced to `path:line`, the `gates` test when it resolved, the read-back equal to the
draft, and the optional first-line `— keeps: <now> → <after>`; `## Steps` with one
outcome per target, including removal only when the Target answer consolidates it, reading
it back and running its gate, each ending `— gate: <command>` or `— gate: judged`.
`## Files` is composed from the `— files:` marks; never hand-write it. Save with `plan`
action `write`, present its file with `plan` action `present`; a refinement rewrites the
same file with `file` and presents again.

## 7. Apply and report

Apply only the files the approved plan names — `write` a new file, one `edit` call per
changed file, and remove a file only when the Target answer consolidates it or the
plan's `— files:` marks it `−` — read every written file back from disk, re-run
`D1`–`D21` against what is there, and run the gate. A check that fails for something
the instruction file cannot cause is unrelated, not the draft's fault. Report the path
or paths, the class, any shadowed or ancestor context files seen, whether the interview
was answered or fell back, the reviewer's open findings, and the gate's result; name a
missing fact rather than filling it.

## Quality gate

- Every field the draft relies on carries a `path:line` or is named as an assumption; no
  secret-shaped file was read.
- Only the plan's `— files:` targets were written; every written file was read back and
  re-run against `D1`–`D21`.
- Every verification command and path traces to `path:line`; the `gates` test ran when it
  resolved, and its result is reported.
- The reply names the class, shadowed and ancestor context files, whether the interview
  was answered or fell back, the reviewer's open findings, and the gate's result, with no
  missing fact filled in.

## Stop conditions

- A declined or refused plan gate, a secret-shaped file, or a fact with no `path:line`.
