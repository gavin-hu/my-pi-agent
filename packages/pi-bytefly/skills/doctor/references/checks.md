# The checks

One row per check. **Probe** is what the session runs — a tool call or a file read — never a desire to
look at something. **Finding when** is the condition that turns a clear row into a finding; it is the
report's `✕` or `!`, and it is this skill's own sentence, not a copy of a surface's verdict. A
condition must be one the probe can decide, and one the surface is not supposed to cause. **Action**
is the one door that fixes it.

The session rows run wherever this package is installed. The repo rows run only in this package's
own checkout — the root `package.json` is this repository's (`"name": "@gavin-hu/my-pi-agent"`, or
its `repository.url` matches this repository) and `CONTRIBUTING.md` is present — because its landing
rules are its own, not a consumer's.

A row whose owning extension is absent from every loaded manifest, or switched off, is **skipped**:
dropped from the rows and named in the closing line, never `?` and never a finding. Skip only after
the manifests were read; a manifest that cannot be read leaves its rows `?` with the reason. The
loaded manifests are the skill package's own plus every package manifest configured in the agent
directory's `settings.json` and the project's `.pi/settings.json`.

## Session

| Check | Probe | Finding when | Action |
|---|---|---|---|
| Host | `bash`: `pi --version`, against the minimum this skill states in its `compatibility` line (`Pi >= 1.12.0`) | `pi` is not on PATH (the probe cannot run), or the running version is below that minimum | if `pi` is not on PATH, install Pi and put `pi` on PATH, then restart; otherwise `pi update`, then start again |
| Load | your own tool roster against `pi.extensions` in every loaded manifest (this package's own, plus the packages in the agent directory's `settings.json` and the project's `.pi/settings.json`); `PI_DISABLED_EXTENSIONS`; the `extensions`/`packages` entries in those same `settings.json` files that switch an entry off | a manifest entry's tools and commands are both absent, it is not one of the two entries that register neither (serve, pending), and its name is in neither the disabled set nor a settings toggle | enable it in `/bytefly`, or drop it from `PI_DISABLED_EXTENSIONS`, then restart |
| Config | `read` of `bytefly.json` in the agent directory and in the project's `.pi/` | a file does not parse, or a section names no extension in any loaded manifest and is none of the six an extension owns directly (`project`, price, notify, chrome, worktree, rewind), nor `team`, which the settings screen writes for the team pack even when that pack is not installed | fix the file, or say `?` when it cannot be read |
| Agents | the `[project readiness]` `agents` row, or a `read` of the root instruction files (`AGENTS.override.md`, `AGENTS.md`, `AGENTS.MD`, `CLAUDE.md`, `CLAUDE.MD`) | no instruction file exists at the project root | invoke the `init` skill (or `/skill:init`); it writes after plan approval |
| Verify | the `[project readiness]` `verify` row, `.pi/bytefly.json`'s `project.check`, and the manifest script | no check command is found, or a detected manifest script is not recorded (`unknown`) | no command: ask the user for the check command, then call `project` with `action: verify` and `command`; detected but unrecorded: call `project` with `action: verify` after one confirmation; or name `verify` in the contract |
| Environment | the `[project readiness]` `git` row, `/capability`, or the `env` line in the injected capability block | the line says `none` or `unborn` while the work names a `team`, `card`, `worktree` or landing call, or says `no-git` (no runnable git on PATH) | `no-git`: install git, then restart Pi; otherwise call the `project` tool with `action: git` after one confirmation, or keep the work to `plan`/`todo` where no git project exists |
| Capability | `/capability` and the `policy`/`sandbox` lines in the injected capability block | no profile is printed, or `policy`/`sandbox` is missing, or the profile is not `workspace`, `strict` or `off` | set the session with `/capability profile workspace` (or `strict`/`off`), or change the Capability profile row in `/bytefly`; `sandbox: none` means the host has no sandbox, so use a container or Gondolin when isolation is needed |
| Team | the `[project readiness]` `team` row and your own tool roster | the team pack is loaded, the directory is a git repository, and `card`/`team` are not active | enable the team extension in `/bytefly` or `pi config`, then restart Pi; a solo board needs no join |
| Recall | the `[MEMORY]` block's tail, and `memory({ action: "list" })` | a policy the store holds is absent from the block, or a stored note is neither shown nor named in the tail's counts | `memory` verbs for one note; the store file by hand for the rest |
| Seat | `team({ action: "seat" })` | OWED names a signature the pen has not sent | `/board sign <id>` at the keyboard, or `card approve <id>` / `card review <id>` where the pen is the seat's |
| Cards | `card({ action: "list" })` | a card reads execute, owes nobody a signature, and its owner has sat quiet past thirty minutes | the card's own verb: `card` close, `card` release, or `card` note |
| Isolation | `worktree({ action: "list" })`, `git({ action: "status" })` | the session's checkout is detached, or its HEAD is not the branch its registry row records | `worktree` exit, then re-enter by path |

Owners for the skip rule: Agents, Verify and Environment → `bytefly`; Capability → `capability`; Recall
→ `memory`; Seat, Cards and Team → `team`; Isolation → `git`; Config → `bytefly`. Host and Load have no
owning extension and never skip.

## Repo

| Check | Probe | Finding when | Action |
|---|---|---|---|
| Branch | `git({ action: "status" })`, `git({ action: "log" })` | work sits on the default branch, or the branch is behind the base it must land on | cut a worktree from the base, or merge it in before the gate · [CONTRIBUTING](https://github.com/gavin-hu/my-pi-agent/blob/main/CONTRIBUTING.md#branch-flow) |
| Landed | `card({ action: "list" })`, `card({ action: "show" })`, `worktree({ action: "list" })` | a card reads execute though its branch is already on `origin/main`, or the sign it holds does not cover the branch's tip | `/board land` at a keyboard, or `card` land from the seat, or `card` resign, `card verify` at the new tip, then `card present` · [CONTRIBUTING](https://github.com/gavin-hu/my-pi-agent/blob/main/CONTRIBUTING.md#branch-flow) |
| Worktrees | `worktree({ action: "list" })` | a clean, unlocked, commit-free tree is older than `pruneAfterDays` | `worktree` prune; a merged tree with commits: merge the base with `--ff-only`, then enter and exit `remove: true` |

## What a row never does

- Never probes another extension's health report: a row reads a tool or a file, or it does not exist.
- Never quotes a number a suite owns — a size bar, a suite height, a module count — because the gate
  is where those are measured.
- Never names a mutating command as a probe. Every mutating door is an Action the user confirms or types, never a probe.
- Never runs the project's gate or its tests: `bun run check` is named, and the user runs it.
