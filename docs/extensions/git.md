# git — the repository, the checkout, and the undo

One extension over one repository: **sixteen verbs** that read it and write it, the **`worktree` tool**
that moves a session into its own checkout, and **`/rewind`**, which puts the tree or the conversation
back. The tool never hands a command string to a shell — it builds git's own argument list from typed
fields, so a path cannot become a flag and a ref cannot become an option.

- **A read never writes, and a write says what it changes**: the ten readers are `status`, `diff`, `log`,
  `show`, `blame`, `ls-tree`, `cat-file`, `rev-parse`, `merge-base`, `describe`; the six writers are
  `commit`, `restore`, `switch`, `branch`, `fetch`, `push`.
- **Two admission modes**: plan mode admits the ten readers only, and a write needs a card in `execute`.
- **A repository's own programs never run**: every diff verb is forced to
  `--no-textconv --no-ext-diff --no-color`.
- **What cannot be named does not exist**: no field becomes `-A`, `--hard`, `-f` or `--no-verify`.

## What you can do

| What you want | What to do |
|---|---|
| See what changed | `status` — short, with the branch line |
| Review uncommitted work | `diff`, with `staged` for the index and `stat` for the summary |
| Read the last few commits | `log`, with `limit` (default 20) and an optional `ref` |
| See one commit | `show`, with `ref` and optionally `path` |
| See who wrote a line | `blame`, with `path` (required) |
| List a directory in a commit | `ls-tree`, with `recursive` to walk it |
| Read one object | `cat-file`, with `print` of `content`, `type` or `size` |
| Resolve a revision | `rev-parse`, with `short` for the abbreviation |
| Find where two branches split | `merge-base`, with `ref` and `other` |
| Describe a commit | `describe`, with `tags` and `always` |
| Record work | `commit` — `message` and the `paths` it writes |
| Put paths back | `restore` — `paths` and either a `source` or `staged` to unstage |
| Change branch | `switch`, with `ref` |
| Create a branch | `branch`, with `ref` and an optional start `other` |
| Update origin | `fetch`, with an optional `ref` |
| Publish a branch | `push`, with `ref` and the `expected` sha you read |
| Isolate a task | `/worktree enter <name>` — a checkout of its own |
| Go back to an earlier prompt | `/rewind` — restore the code, the talk, or both |

The checkout has a screen of its own, and so does the undo:

<img src="../../assets/screens/worktree.png" alt="The /worktree screen: a Worktrees title rule with a count summary, a current row carrying its ahead count, a dirty row, a merged row and a stale-locked row, the focused row's path and base with the Not isolated gap under it, and the key hints" width="1680" height="576">

<img src="../../assets/screens/rewind.png" alt="The /rewind screen: prompt rows newest first, a diamond marking prompts with a code snapshot, and a detail line naming the snapshot the focused prompt holds" width="1680" height="476">

## Try it

```text
/worktree enter feature-auth
```

Run the tests, make the change, commit as usual — then `/worktree exit`, which names the branch, how far
it is ahead, and the two commands that land it. A worktree with changes asks before it goes. For the
other half: `/rewind`, pick the prompt, then the scope.

## Reference

**The reads.** `log` takes `limit` from 1 to 200 and defaults to 20. `show`, `log`, `diff`, `ls-tree`,
`status` and `blame` take `path`, always passed after `--`. `cat-file` takes `print` — `content` (`-p`),
`type` (`-t`), `size` (`-s`) — and `rev-parse` takes `short`.

**The writes.** `commit` takes `message` and `paths`; `amend` rewrites the tip instead of adding to it and
needs `expected`, the sha you read, because an amend that rewrote a moved tip would rewrite a commit
nobody read. `restore` takes `paths` and a `source`, `staged` to unstage, or both. `push` replaces the
remote ref only with `--force-with-lease` against the `expected` sha you just read.

**What it refuses.** A `ref`, `other` or `expected` starting with `-`, refused by the schema before the
call runs and by the argv builder again. A `paths` entry of `.` or the empty string. A `commit` with no
message, a `restore` with no source and no `staged`, a `push` or `switch` with no ref. `push` to `main`,
which is `card land`'s. `switch` and `branch` inside a managed worktree, where the branch is the task's
identity. And nothing that is not a verb: no `reset --hard`, `clean`, `stash`, `merge`, `rebase`,
`branch -D`, `add -A` or `--no-verify` has a spelling at all.

**What a call returns.** The command it ran (`$ git log --oneline …`) and git's output, or the stderr of a
failure with `isError` set. A write also reports the `sha` it left `HEAD` at or the `branch` it moved.
Output past 20 000 characters is cut with a marker. A tree verb is killed at 60 seconds, a network verb
at 120, and a network verb never waits on a credential prompt.

**The checkout.** `/worktree enter feature-auth` makes `<repo>/.pi/worktrees/feature-auth` on
`worktree-feature-auth` and re-roots the session there: `read`, `write`, `edit`, `bash`, `grep`, `find`
and `ls` keep taking relative paths, and only the root they resolve against changes. Writes may not leave
the checkout — not by the path a tool is handed, not through a symlink. The registry that records where
each came from lives at `~/.pi/agent/repos/<repo-id>/worktrees.json`. It never commits, merges or pushes;
the exit handoff prints those commands.

| Action | What it does |
|---|---|
| `enter` | create a worktree by `name`, or enter an existing one by `path`, and re-root the session |
| `exit` | return to the main checkout; removes it when nothing would be lost, asks otherwise, and prints the handoff. `force` discards uncommitted files. The branch goes only when the trunk contains it |
| `list` | read-only: active root, overrides, isolation gaps, every managed worktree |
| `prune` | remove clean, unused, old worktrees; reports each one kept and why |

`/worktree` opens the list screen — `j`/`k` or arrows move, `Enter` opens, `e` enters, `x` exits, `p`
prunes, `Esc` closes — and `/worktree enter|exit|prune` are the same actions from the terminal. A
worktree in use is locked, so another session's prune cannot take it, and `enter` refuses one whose lock
belongs to a live session rather than reopening it underneath that session. A child `pi` binds to the
same worktree, read-only for the lifecycle.

**The undo.** `/rewind` snapshots the working tree before each prompt's first change: pick a prompt, then
restore the **code**, the **conversation**, or **both**. A snapshot is a git commit under
`refs/pi/rewind/<id>` — never a stash — so a restore never moves `HEAD` or touches the index, and the
state it replaces is snapshotted first, which makes a restore undoable. A code restore keeps the talk; a
conversation rewind cuts the transcript back to that prompt, keeps the files, and puts the prompt in the
editor; the branch you leave stays. A restore with several changed paths asks **Everything (N files)** or
**Choose paths…**, and the checklist takes `Space` per file, `a`/`n` for all or none, `Enter` to confirm.
A merge, rebase, cherry-pick, revert or bisect in progress refuses the restore rather than fighting it,
and a project that is not a git repository still gets conversation rewinds — only code snapshots need git.

## Limits

- Read-only is a property of the verbs, not a sandbox: `blame` and `diff` read whatever the process can,
  and a `commit` runs the repository's own hooks — `--no-verify` is not a flag this tool has.
- The checkout guard is best-effort at the shell level: a shell you run yourself (`!`) is not re-rooted,
  `powershell` is refused while isolated rather than parsed, and a `bash` write that names its target as
  an argument — `tee`, `cp`, `mv`, `sed -i` — is not refused.
- The undo's path checklist is terminal-only: RPC, print and JSON runs restore the whole tree. Ignored
  files are never captured, so a deleted `.env` does not come back, and snapshots are not cleaned up at
  session end — the next automatic one prunes them.
- A read-only delegated child agent does not get the tool: delegation is a narrower contract.

## Settings

Both areas' keys are in [configuration](../configuration.md): `worktree.*` for the checkout (where its
worktrees live, the base ref, the exit default, and the six `guard.*` switches) and `rewind.*` for the
undo (how many snapshots, what is captured, the status chip). `/bytefly` switches each surface off by its
own name — `git` for everything, `worktree` for the checkout alone, `rewind` for the undo alone.

## Learn more

- [`plan`](./plan.md) — the read-only mode that keeps the ten readers active.
- [`board`](./board.md) — the round that refuses a write without a card in `execute`.
- [Work in a worktree](../tutorials/first-worktree.md) — the whole cycle.
