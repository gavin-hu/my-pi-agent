# The init question bank

The questions `init` may ask, the set it asks for a given evidence sheet, and the three rules a label follows. The set is a lookup, not a choice: read the sheet's `unknown` fields, take the first matching row, ask its headers in the order written, and skip the call entirely when no row asks anything. No prose rule lives here — a question's *what* is this file, its *when* is a row below, and the interview's conduct is `SKILL.md`'s.

## Questions

| Header | Shape | Ask | Options from |
|---|---|---|---|
| Target | Single-select: Edit `AGENTS.override.md`; Consolidate into `AGENTS.md` and remove the override | Which instruction file should `init` maintain? | both files' `path:line` |
| Existing file | Single-select: Review and update in place; Keep it and add only gaps; Rewrite from the sheet and these answers | How should the current instruction file be handled? | the file's `path:line` and length |
| Stack | Free-form | What are you building, and with what language or framework? | `stack`, the manifest description |
| Commands | Free-form | Which install, build, test, lint and typecheck commands do you intend to use? | nothing: an empty repository has none |
| Verify | Multi-select: the detected check command; the detected test command; one file's test command; no reliable command yet | Which command should an agent trust to verify a change? | `check`, `test` |
| Purpose | Free-form | What is this project, and who are you building it for? | `purpose`, `audience` |
| Isolation | Single-select: Worktree per task, then PR; Branch in the current checkout, then PR; Commit directly to the default branch; Follow the repository's instructions | How should agents isolate and land work? | `isolation`, CI triggers |
| Done | Multi-select: Tests pass; Lint and typecheck pass; Docs and changelog updated; Diff self-reviewed | What must be true before a task is done, on top of landing? | `done`, CI steps |
| Traps | Free-form | What has broken here before, or what do you keep correcting? | `traps`, open TODOs, fix subjects |
| Related docs | Single-select: Link to them and add only gaps; Consolidate them into the target; Leave them alone | How should the target relate to the other instruction files? | `related` |
| Sensitive | Free-form | Which files, directories or workflows are off-limits? | `generated`, `vendored`, `.gitignore` |
| Commits | Single-select: Conventional Commits with type and scope; Plain descriptive messages; This repository's own convention; No preference | What commit convention should agents follow? | `CONTRIBUTING`, recent subjects |
| External changes | Single-select: Add dependencies when needed; Ask before adding; No new dependencies and no network | May an agent add dependencies or use the network? | `deps`, lockfile, CI steps |
| Preserve | Free-form | Which current instructions must stay? | the existing file's headings |
| Scope | Single-select: Repository root only; Root plus package-level files; Follow the existing file | Where should the instruction file apply? | `boundaries`, nested files |
| Release | Single-select: The maintainer handles releases; Follow the documented steps; There is no release process yet | What release or versioning step must an agent follow? | `release`, CI publish job |
| Environment | Free-form | What local services or setup steps does an agent need? | `install`, compose files, setup docs |

## Default sets

| The sheet says | Ask, in this order |
|---|---|
| A root `AGENTS.override.md` at the project root | Target, Existing file, Traps, Isolation |
| Existing project, no instruction file, purpose unknown | Purpose, Traps, Verify, Isolation |
| Existing project, no instruction file, purpose resolved | Traps, Isolation, Done, Verify |
| Instruction file present, its sections unclear | Existing file, Preserve, Traps, Isolation |
| Instruction file present, stale sections named | Existing file, Preserve, Isolation, Done |
| Empty or near-empty repository | Stack, Commands, Purpose, Traps |
| Git repository with no written guidance | Isolation, Verify, Done, Traps |
| Related instruction files present | Related docs, Existing file, Traps, Isolation |
| Published or versioned project, process unclear | Release, Traps, Isolation, Done |
| Monorepo or nested packages, scope unclear | Scope, Isolation, Done, Verify |
| Commands conflict, or none found | Verify, Done, Isolation, Traps |
| Generated, vendored or secret-shaped paths, boundary unclear | Sensitive, Isolation, Done, Traps |
| A contributor guide exists but says nothing about commits | Commits, Isolation, Traps, Done |
| A manifest exists and dependency or network rules are unclear | External changes, Isolation, Done, Traps |
| Setup needs local services | Environment, Verify, Commands, Done |

## Modifiers

| Modifier | Effect |
|---|---|
| Every field resolved, nothing unknown | no call |
| The interview tool is unavailable, or the user cancels | no call; assumptions |
| No git repository | drop: Isolation |

## Labels

| Rule | What it means |
|---|---|
| A select label | the sheet's own value for that field, quoted with its `path:line` |
| The free-form escape | never listed as an option: the tool always adds it |
| A free-form question | takes no options at all |
