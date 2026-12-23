# The checks

One row per check. **Probe** is what the session runs — a tool call or a file read — never a desire to
look at something. **Finding when** is the condition that turns a clear row into a finding; it is the
report's `✕` or `!`, and it is this skill's own sentence, not a copy of a surface's verdict. A
condition must be one the probe can decide, and one the surface is not supposed to cause. **Action**
is the one door that fixes it, and it carries exactly one owner link: the page that owns the failure,
the cause and the fix. A symptom with a sentence belongs in the project's troubleshooting page first.

The session rows run wherever this package is installed. The repo rows run only in this package's
own checkout — the root `package.json` is this repository's (`"name": "@gavin-hu/my-pi-agent"`, or
its `repository.url` matches this repository) and `CONTRIBUTING.md` is present — because its landing
rules are its own, not a consumer's.

A row whose owning extension is absent from every loaded manifest, or switched off, is **skipped**:
dropped from the rows and named in the closing line, never `?` and never a finding. Skip only after
the manifests were read; a manifest that cannot be read leaves its rows `?` with the reason. The
loaded manifests are the skill package's own plus every package manifest configured in the agent
directory's `settings.json` and the project's `.pi/settings.json`. Owner links are absolute so they
resolve in an installed copy; the page they name owns the failure, cause and fix.

## Session

| Check | Probe | Finding when | Action |
|---|---|---|---|
| Host | `bash`: `pi --version`; the `@earendil-works/pi-coding-agent` range in the root `package.json` of the package this skill ships in — `devDependencies` when present, else `peerDependencies` | a concrete declared range (not `*`) has the running version below it | `pi update`, then start again · [install](https://github.com/gavin-hu/my-pi-agent/blob/main/docs/install.md#upgrade) |
| Load | your own tool roster against `pi.extensions` in every loaded manifest (this package's own, plus the packages in the agent directory's `settings.json` and the project's `.pi/settings.json`); `PI_DISABLED_EXTENSIONS`; the `extensions`/`packages` entries in those same `settings.json` files that switch an entry off | a manifest entry's tools and commands are both absent, it is not one of the two entries that register neither (serve, pending), and its name is in neither the disabled set nor a settings toggle | enable it in `/bytefly`, or drop it from `PI_DISABLED_EXTENSIONS`, then restart · [bytefly](https://github.com/gavin-hu/my-pi-agent/blob/main/docs/extensions/bytefly.md) |
| Config | `read` of `bytefly.json` in the agent directory and in the project's `.pi/` | a file does not parse, or a section names no extension in any loaded manifest and is none of the six an extension reads under another name (watch, price, notify, chrome, worktree, rewind) | fix the file, or say `?` when it cannot be read · [bytefly](https://github.com/gavin-hu/my-pi-agent/blob/main/docs/extensions/bytefly.md) |
| Environment | `/capability` or the `env` line in the injected capability block | the line says `none` or `unborn` while the work names a `team`, `card`, `worktree` or landing call | work in a git repository (`git init` and commit), or keep the work to `plan`/`todo` where no git project exists · [capability](https://github.com/gavin-hu/my-pi-agent/blob/main/docs/extensions/capability.md#environments) |
| Recall | the `[MEMORY]` block's tail, and `memory({ action: "list" })` | a policy the store holds is absent from the block, or a stored note is neither shown nor named in the tail's counts | `memory` verbs for one note; the store file by hand for the rest · [memory](https://github.com/gavin-hu/my-pi-agent/blob/main/docs/extensions/memory.md) |
| Seat | `team({ action: "state" })` | OWED names a signature the pen has not sent | `/board sign <id>` at the keyboard, or `card sign <id>` where the pen is the seat's · [team](https://github.com/gavin-hu/my-pi-agent/blob/main/docs/extensions/team.md) |
| Cards | `card({ action: "list" })` | a card reads execute, owes nobody a signature, and its owner has sat quiet past thirty minutes | the card's own verb: `card` close, `card` release, or `card` note · [team](https://github.com/gavin-hu/my-pi-agent/blob/main/docs/extensions/team.md) |
| Isolation | `worktree({ action: "list" })`, `git({ action: "status" })` | the session's checkout is detached, or its HEAD is not the branch its registry row records | `worktree` exit, then re-enter by path · [worktree](https://github.com/gavin-hu/my-pi-agent/blob/main/docs/extensions/git.md) |

Owners for the skip rule: Environment → `capability`; Recall → `memory`; Seat and Cards → `team`;
Isolation → `git`; Config → `bytefly`. Host and Load have no owning extension and never skip.

## Repo

| Check | Probe | Finding when | Action |
|---|---|---|---|
| Branch | `git({ action: "status" })`, `git({ action: "log" })` | work sits on the default branch, or the branch is behind the base it must land on | cut a worktree from the base, or merge it in before the gate · [CONTRIBUTING](https://github.com/gavin-hu/my-pi-agent/blob/main/CONTRIBUTING.md#branch-flow) |
| Landed | `card({ action: "list" })`, `card({ action: "show" })`, `worktree({ action: "list" })` | a card reads execute though its branch is already on `origin/main`, or the sign it holds does not cover the branch's tip | `/board land` at a keyboard, or `card` land from the seat, or `card` resign then `card` present at the new tip · [CONTRIBUTING](https://github.com/gavin-hu/my-pi-agent/blob/main/CONTRIBUTING.md#branch-flow) |
| Worktrees | `worktree({ action: "list" })` | a clean, unlocked, commit-free tree is older than `pruneAfterDays` | `worktree` prune; a merged tree with commits: merge the base with `--ff-only`, then enter and exit `remove: true` · [worktree](https://github.com/gavin-hu/my-pi-agent/blob/main/docs/extensions/git.md) |

## What a row never does

- Never probes another extension's health report: a row reads a tool or a file, or it does not exist.
- Never quotes a number a suite owns — a size bar, a suite height, a module count — because the gate
  is where those are measured.
- Never names a mutating command as a probe. Every mutating door is an Action, typed by the user.
- Never runs the project's gate or its tests: `bun run check` is named, and the user runs it.
