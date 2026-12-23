# The init question bank

The questions `init` may ask, the set it asks for a given evidence sheet, and the rules a label and call follow. No prose rule lives here — a question's *what* is this file, its *when* is a row below, and the interview's conduct is `SKILL.md`'s.

## Questions

| Header | Shape | Ask | Options from |
|---|---|---|---|
| Target | Single-select: Keep the loaded file and edit it in place; Consolidate into `AGENTS.md` and remove the shadowed file | Which instruction file should `init` maintain? | the loaded root file and `AGENTS.md`, each `path:line` |
| Current file | Single-select: Review and update in place; Keep it and add only gaps; Rewrite from the sheet and these answers | How should the current instruction file be handled? | the file's `path:line` and length |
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
| Dependencies | Single-select: Add dependencies when needed; Ask before adding; No new dependencies and no network | May an agent add dependencies or use the network? | `deps`, lockfile, CI steps |
| Preserve | Free-form | Which current instructions must stay? | the existing file's headings |
| Scope | Single-select: Repository root only; Follow the nested instruction files that exist | Where should the instruction file apply? | `boundaries`, nested instruction files |
| Release | Single-select: The maintainer handles releases; Follow the documented steps; There is no release process yet | What release or versioning step must an agent follow? | `release`, CI publish job |
| Environment | Free-form | What local services or setup steps does an agent need? | `install`, compose files, setup docs |

## Default sets

Rows are ordered specific to broad. Walk the table top to bottom: every row whose
condition holds contributes the headers it names that the sheet left unresolved, in the
order written, skipping repeats; the first four collected headers are the set to ask.

| The sheet says | Ask, in this order |
|---|---|
| A root file other than `AGENTS.md` is the first loaded (`AGENTS.override.md`, `AGENTS.MD`, `CLAUDE.md`, `CLAUDE.MD`), `Target` unknown | Target, Current file, Traps, Isolation |
| Monorepo or nested packages, `boundaries` unknown | Scope, Isolation, Done, Verify |
| Local services or setup needed, `install` unknown | Environment, Verify, Commands, Done |
| Generated, vendored or secret-shaped paths, `generated` or `vendored` unknown | Sensitive, Isolation, Done, Traps |
| A contributor guide exists, commit convention unknown | Commits, Isolation, Traps, Done |
| A manifest exists, `deps` unknown | Dependencies, Isolation, Done, Traps |
| Commands conflict, or `check` or `test` unknown | Verify, Done, Isolation, Traps |
| Published or versioned project, `release` unknown | Release, Traps, Isolation, Done |
| Related instruction files present, `related` unknown | Related docs, Current file, Traps, Isolation |
| Class `stale`, stale sections named | Current file, Preserve, Isolation, Done |
| Class `stale`, its sections unclear | Current file, Preserve, Traps, Isolation |
| Class `new`, `purpose` unknown | Purpose, Traps, Verify, Isolation |
| Class `new`, `purpose` resolved | Traps, Isolation, Done, Verify |
| Class `empty` | Stack, Commands, Purpose, Traps |

## Modifiers

| Modifier | Effect |
|---|---|
| Every field resolved, nothing unknown | no call |
| The interview tool is unavailable, or the user cancels | no call; assumptions |
| No git repository | drop: Isolation |

## Labels

| Rule | What it means |
|---|---|
| A call | at most four questions, each with a unique header of at most 12 characters, ignoring case |
| A select question | two to four options with unique labels: the fixed wording the row names, used verbatim, or a value from the row's `Options from` source quoted with its `path:line` |
| More than four candidates | keep the row's named options and its decline option; take only as many sourced values as fit four |
| The free-form escape | never listed as an option: the tool always adds it |
| A free-form question | takes no options at all |
