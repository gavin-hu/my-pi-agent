# What to read, and what each read proves

The lookup: read it once, before the list. [`SKILL.md`](../SKILL.md) says which source
applies, how to filter what a read turns up, and how to rank it; this file says what
exists to read and what a row proves.

Nothing here writes. The reads are the `git` and `worktree` tools' actions; where the tools
have no field for a flag, `bash` with the git command is the fallback — use the project's
own VCS for a project that is not on git, and `git` is the one tool whose reads are safe in
any state.

## The profile

Find these before the evidence, and read the rows whose facts the project actually has.

| Profile fact | What it decides |
|---|---|
| The instruction files, and whether they require isolation (a worktree, a branch) | Whether "get isolated" is the first item, and which check the list quotes |
| The check command — the one that proves the tree is green | The starting command quoted on most items, and where the full check lands |
| Where work is tracked: a roadmap, an issue tracker, the board, `TODO` docs, a plans directory | Which evidence rows exist at all |
| The release path: what a tag, a version bump, or an unreleased entry owes | Whether an unreleased change owes a changelog entry |
| The VCS, its branch model, and the last tag | Which commands and which window the evidence rows name |

Do not invent a source the project does not have; a project with no roadmap is triaged
from version control and the check alone. What the profile found is restated in the
report's State paragraph, because the list rests on it.

## The evidence

| Read | What it proves |
|---|---|
| `git` tool `status`, and `diff` with `stat` | Work in flight, and whose it is |
| `git` tool `log` with `ref: <last-tag>..HEAD` | What has landed unreleased, if the project tags |
| `worktree` tool `list`; `git branch --no-merged` in `bash` (the `git` tool creates branches, it does not list them) | An isolated tree left behind, a branch never merged |
| The changelog's unreleased section (`[Unreleased]` under Keep a Changelog) | Whether a landed change is recorded, and whether the window is empty |
| The roadmap, issue tracker, or `TODO` docs | The project's stated priorities, and which are already done |
| The board's open cards | The project's stated work, and what is in flight or waiting on a decision |
| The plan store the plan tool records, under the agent directory's `repos/<repo-id>/plans/` | An approved plan whose steps remain |
| The session's todo list, goal, job and subagent results | What the conversation promised and did not finish |
| The session's own diff, and the paths it recorded | What it changed, and what it left uncommitted |
| The check command | Whether the tree is green — cite the session's last result, and make running it the item's starting command rather than running it here |

A roadmap, a changelog, a board and a plan all lag the tree. Every candidate is checked
against the code before it is recommended: the gap between a document and the tree is a
finding only once the tree has been read.
