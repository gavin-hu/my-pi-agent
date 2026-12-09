# worktree — an isolated checkout for one task

`worktree` moves a Pi session into its own `git worktree` — a second checkout on a
new branch — and manages the ones it creates. Every built-in tool keeps taking
relative paths; only the root they resolve against changes.

<img src="../../assets/screens/worktree.png" alt="The /worktree screen: a Worktrees title rule with a count summary, a current row carrying its ahead count, a dirty row, a merged row and a stale-locked row, the focused row's path and base with the Not isolated gap under it, and the key hints" width="1680" height="576">

- **One task, one checkout.** `<repo>/.pi/worktrees/<name>` on `worktree-<name>`. The registry that
  records where each came from is state, and lives at `~/.pi/agent/repos/<repo-id>/worktrees.json`.
- **The built-ins follow.** `read`, `write`, `edit`, `bash`, `grep`, `find`, `ls`.
- **Writes may not leave the checkout** by the path a tool is given, through a symlink, or by a
  shell redirect; a command that writes through its own arguments is not parsed (see
  [Limits](#limits)), and reads stay put only with `guard.blockReadEscapes` in
  [configuration](../configuration.md#worktree--isolated-worktrees).
- **It never commits, merges, or pushes** — the exit handoff prints those commands.

## What you can do

| What you want | What to do |
|---|---|
| Start an isolated task | `/worktree enter feature-auth`, or launch with `--worktree feature-auth` |
| See what is open | `/worktree` — one row per worktree with its state |
| Enter one from the list | `e` on the focused row |
| Leave, keeping the work | `/worktree exit` — clean ones are removed, dirty ones ask |
| Finish the branch | follow the handoff's `git merge --no-ff` or `gh pr create` |
| Clean up old worktrees | `/worktree prune` |
| Seed gitignored files | list them in `.worktreeinclude` at the repository root |
| Check a PR's code | `/worktree enter pr-<n>` |
| Come back later | `/resume` or `--continue` restores the active worktree |

## Try it

```text
/worktree enter feature-auth
```

Run the tests, make the change, commit as usual — then:

```text
/worktree exit
```

The result names the branch, how far it is ahead, and the two commands that land
it. A worktree with changes asks before it goes; one with no work is removed.

[Work in a worktree](../tutorials/first-worktree.md) walks the whole cycle.

## Reference

One tool with four actions, one lifecycle:

| Action | What it does |
|---|---|
| `enter` | create a worktree by `name`, or enter an existing one by `path`, and re-root the session |
| `exit` | return to the main checkout; removes it when nothing would be lost, asks otherwise, and returns the handoff. `force` discards uncommitted files. The branch goes when the trunk contains it, and the trunk is never itself a target |
| `list` | read-only: active root, overrides, isolation gaps, every managed worktree |
| `prune` | remove clean, unused, old worktrees; reports each one kept and why |

`/worktree` opens the list screen; `/worktree enter <name>`, `/worktree exit`, and
`/worktree prune` are the same actions from the terminal, and `--worktree <name>`
enters at session start. On the screen: `j`/`k` or arrows move, `g`/`G` jump to
the ends, `Enter`/`l` opens the detail, `e` enters, `x` exits, `p` prunes,
`Esc`/`q` closes.

**Which trunk decides.** An `exit` deletes the branch only when the trunk already contains it, and
it reads the published `origin/<base>` first and the checkout's own `<base>` second, naming the one
it judged. A landing publishes its merge to `origin/main` without moving any checkout's local
`main`, so a session that has not pulled still sees its branch as landed rather than as work to
merge; a branch neither ref contains is kept, and the handoff says which ref it counted against, so
"not merged" tells an unpublished branch from an unfetched one. A worktree whose branch *is* the
trunk is kept whole.

**Root-following.** Relative paths resolve inside the worktree for the built-in
tools. A write or edit outside it is refused, a symlinked escape is refused, and
`bash` refuses `git -C <main>`, `GIT_DIR=`, `GIT_WORK_TREE=`, and `cd` outside the
worktree.

**Locking.** A worktree in use is locked, so another session's prune cannot remove
it, and `enter` refuses one whose lock belongs to a live session — by `name` and by
`path` alike — rather than reopening or resetting it underneath that session. A lock
whose owner is gone is taken over, and so is this process's own lock when its reason
names a session id the process no longer runs: a `/new` replaces the id, and the pid
alone would otherwise lock the process out of its own tree. A start then reconciles
the locks the process left behind — the tree it is standing in is locked again under
the session running now, and the rest are released. That lock is held by a worktree
the session created or took over; entering an unlocked checkout by path does not lock
it. A session that restores its recorded worktree claims the lock again at start, so a
`/resume` works under its own lock rather than the one a dead process wrote. A clean,
unused worktree older than `pruneAfterDays` is eligible; everything else is kept and
named.

**Child sessions.** A `pi` started from inside a session binds to the same
worktree, read-only for the lifecycle, so a delegated run cannot exit or prune
it behind your back.

## Limits

- The guard is best-effort at the shell level: a shell you run yourself (`!`) is
  not re-rooted, and substitution, `eval`, and `sh -c` are covered only with
  `guard.blockUnparsableCommands` on.
- `powershell` is refused while isolated rather than parsed; with
  `guard.blockPowershell: false` it is allowed and unguarded, and `/worktree`
  reports that gap.
- The tool is unavailable while planning: plan mode hides the whole tool, and
  `/worktree` still reads the inventory.
- It is not a branch manager: no rename, rebase, merge, or push.
- A `bash` write that names its target as an argument — `tee`, `cp`, `mv`, `sed -i`, `dd` —
  is not refused: the fence reads redirects and the paths a tool is handed, not the
  arguments of a command that writes.
- A shutdown releases the lock behind a 250 ms deadline, and a start's reconcile caps each git call
  at 5 s so a repository that never answers cannot hold the reload; a call either step misses leaves
  the lock for the next start to reclaim.
- If another extension owns `bash`, set `skipOverrides` and that tool runs in the
  main checkout, unguarded for relative paths.
- Its verdict is slow-gated: `extensions/worktree/exit.test.ts` skips without `CI` or `PI_SLOW_TESTS=1`, so a
  green `bun run check` says nothing about "not merged into `origin/main`"; `PI_SLOW_TESTS=1 bun test extensions/worktree/` does.

## Settings

| Key | Default | What it does |
|---|---|---|
| `onExit` | `"ask"` | What `exit` does by default: ask, always keep, or always remove. |
| `dir` | `".pi/worktrees"` | Where managed worktrees live, under the repository root. |
| `baseRef` | `"fresh"` | Branch a new worktree starts from: the fetched default branch, or local HEAD. |
| `include` | `[]` | Gitignored files copied in, when `.worktreeinclude` is absent. |
| `pruneAfterDays` | `7` | Age after which `prune` may remove a clean, unused worktree. |

The rest — `branchPrefix`, `fetchRemote`, `fetchTimeoutMs`, `skipOverrides`, and
the six `guard.*` switches — are in
[configuration](../configuration.md#worktree--isolated-worktrees). To switch the
extension off, toggle `worktree` in `/bytefly`; the session then works in the
main checkout.

## Learn more

- [Work in a worktree](../tutorials/first-worktree.md) — the whole cycle.
- [`rewind`](../extensions/rewind.md) — snapshot before each prompt's first change.
- [`session-bus`](../extensions/session-bus.md) — several sessions, one repository.
