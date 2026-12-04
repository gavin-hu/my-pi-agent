# The checks

One row per check. **Probe** is what the session runs — a tool call or a file read — never a desire to
look at something. **Finding when** is the condition that turns a clear row into a finding; it is the
report's `✕` or `!`, and it is this skill's own sentence, not a copy of a surface's verdict. **Action**
is the one door that fixes it, and it carries exactly one owner link: the page that owns the failure,
the cause and the fix. A symptom with a sentence belongs in the project's troubleshooting page first.

The session rows run everywhere. The repo rows run only where `package.json` names this package,
because its landing rules are its own.

## Session

| Check | Probe | Finding when | Action |
|---|---|---|---|
| Host | `bash`: `pi --version`; the range `package.json` declares | the version is below the declared range | `pi update`, then start again · [bytefly](../../../docs/extensions/bytefly.md) |
| Load | your own tool roster against `pi.extensions`; `PI_DISABLED_EXTENSIONS`; the toggles in both `bytefly.json` files | a manifest entry's tools are absent and its name is in neither the disabled set nor a toggle | enable it in `/bytefly`, or drop it from `PI_DISABLED_EXTENSIONS`, then restart · [bytefly](../../../docs/extensions/bytefly.md) |
| Config | `read` of `bytefly.json` in the agent directory and in the project's `.pi/` | a file does not parse, or a section names no loaded extension | fix the file, or say `?` when it cannot be read · [bytefly](../../../docs/extensions/bytefly.md) |
| Recall | the `[MEMORY]` block's tail, and `memory({ action: "list" })` | the tail names notes it left out, or a stored note is absent from the block | `memory` verbs for one note; the store file by hand for the rest · [memory](../../../docs/extensions/memory.md) |
| Coordination | `board({ action: "state" })`, `board({ action: "read" })`, `session({ action: "status" })`, `card({ action: "show" })` | a card in *execute* with no write for half an hour, a claimed path no execute card names, or a signature owed and unsent | the card's own verb, `/lead take`, or `session` mail · [board](../../../docs/extensions/board.md) |
| Isolation | `worktree({ action: "list" })`, `git({ action: "status" })` | the tree is dirty on a task, the checkout is detached, or a merged tree outlives its branch | `worktree` exit or prune · [worktree](../../../docs/extensions/worktree.md) |

## Repo

| Check | Probe | Finding when | Action |
|---|---|---|---|
| Branch | `git({ action: "status" })`, `git({ action: "log" })` | work sits on the default branch, or the branch is behind the base it must land on | cut a worktree from the base, or merge it in before the gate · [CONTRIBUTING](../../../CONTRIBUTING.md) |
| Landed | `board({ action: "read" })`, `git({ action: "log" })` | a card is in *execute* though its branch is merged, or a sign covers a tip the merge moved | `card` land, or present again at the new tip · [CONTRIBUTING](../../../CONTRIBUTING.md) |
| Worktrees | `worktree({ action: "list" })` | a clean, merged, unlocked tree is older than the prune age | `worktree` prune; enter and exit a held one · [worktree](../../../docs/extensions/worktree.md) |
| Doc set | the tree: a skill or extension page, its row in both entry READMEs, its row in `docs/_data/docs.json`, and every count a page states | any of them disagrees with the tree | `bun run check` names the failing guard · [CONTRIBUTING](../../../CONTRIBUTING.md) |

## What a row never does

- Never probes another extension's health report: a row reads a tool or a file, or it does not exist.
- Never quotes a number a suite owns — a size bar, a suite height, a module count — because the gate
  is where those are measured.
- Never names a mutating command as a probe. Every mutating door is an Action, typed by the user.
- Never runs the project's gate or its tests: `bun run check` is named, and the user runs it.
