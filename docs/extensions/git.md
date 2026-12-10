# git — read the repository, and write it without a shell

The `git` tool answers sixteen questions about the repository — ten that read it and six that change
it — and never hands a command string to a shell. It builds git's own argument list from typed fields,
so a path cannot become a flag and a ref cannot become an option.

- **A read never writes, and a write says what it changes**: the ten readers are `status`, `diff`,
  `log`, `show`, `blame`, `ls-tree`, `cat-file`, `rev-parse`, `merge-base`, `describe`; the six writers
  are `commit`, `restore`, `switch`, `branch`, `fetch`, `push`.
- **Two admission modes, decided by the session**: plan mode admits the ten readers only, and a write
  needs a card in `execute`.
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
| Put paths back | `restore` — `paths` and the `source` they come from |
| Change branch | `switch`, with `ref` |
| Create a branch | `branch`, with `ref` and an optional start `other` |
| Update origin | `fetch`, with an optional `ref` |
| Publish a branch | `push`, with `ref` and the `expected` sha you read |

## Try it

```text
While planning, ask the model to read the last five commits. It can: plan mode keeps the ten readers
active. Ask it to commit, and it is refused — a write needs a card in `execute`, which is the round's
own sentence rather than the tool's.
```

## Reference

**The reads.** `status`, `diff`, `log`, `show`, `blame`, `ls-tree`, `cat-file`, `rev-parse`,
`merge-base`, `describe`. `log` takes `limit` from 1 to 200 and defaults to 20. `show`, `log`, `diff`,
`ls-tree`, `status` and `blame` take `path`, which is always passed after `--`. `blame` without a path
is refused rather than guessed at. `cat-file` takes `print` — `content` (`-p`), `type` (`-t`), or `size`
(`-s`) — and `rev-parse` takes `short`.

**The writes.** `commit` takes `message` and `paths`, and `amend` rewrites the tip instead of adding to
it — which needs `expected`, the sha you read, because an amend that rewrote a moved tip would rewrite
a commit nobody read. `restore` takes `paths` and either a `source` to put them back from
or `staged` to unstage them — or both, which moves the index to that tree. `switch` changes branch, `branch` creates one, `fetch` updates `origin`'s refs, and
`push` publishes a branch to `origin`, replacing the remote ref only with `--force-with-lease` against
the `expected` sha you just read.

**What it refuses.** A `ref`, `other` or `expected` that starts with `-`, because that is an option
wearing a revision's clothes: the schema's pattern refuses it before the call runs, and the argv builder
refuses it again for a caller that skips the schema. A `paths` entry of `.` or the empty string. A
`commit` with no message, a `restore` with no source and no `staged`, a `push` or `switch` with no ref.
`push` to `main`, which is `card land`'s to publish. `switch` and `branch` inside a managed worktree,
where the branch is the task's identity. And nothing that is not a verb: no `reset --hard`, `clean`,
`stash`, `merge`, `rebase`, `branch -D`, `add -A` or `--no-verify` has a spelling at all.

**What a call returns.** The command it ran (`$ git log --oneline …`) and git's output, or the stderr of
a failure with `isError` set — stderr first, then stdout, then `git exited with code N`. A write also
reports the `sha` it left `HEAD` at or the `branch` it moved. Output past 20 000 characters is cut with
a `… output truncated` marker. A tree verb is killed at 60 seconds, a network verb at 120, and a network
verb never waits on a credential prompt.

**Where it comes from.** Git itself, resolved from `PATH`; a session without it refuses with a sentence
naming what stopped working. `fetch` and `push` always speak to `origin`.

## Limits

- Read-only is a property of the verbs, not a sandbox: `blame` and `diff` read whatever the process can,
  and a `commit` runs the repository's own hooks, because `--no-verify` is not a flag this tool has.
- It is offered while planning and to a member whose cards are not in `execute`; the readers work in
  both, a write is refused with the sentence that names the door.
- A write that replaces something is a compare-and-swap only where the tool takes a sha (`amend`,
  `push`); `restore` puts paths back from a ref you name, and nothing else.
- A read-only delegated child agent does not get it: delegation is a narrower contract, and its readers
  are files and the web.

## Settings

None. `git` is toggled with its extension in `/bytefly`, and it registers inactive either way — being
enabled makes it available to a mode, not present in every session.

## Learn more

- [`plan`](./plan.md) — the read-only mode that keeps the ten readers active.
- [`board`](./board.md) — the round that offers it, and refuses a write without a card in `execute`.
- [Tools and commands](./README.md#tools-and-commands) — every tool in the pack, on its page.
