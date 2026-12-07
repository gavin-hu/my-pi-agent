# git — read the repository without a shell

The `git` tool answers ten read-only questions about the repository — status, diff, log, show,
blame, the tree, an object, a revision, a merge base, a describe — and never hands a command
string to a shell. It builds git's own argument list from typed fields, so a path cannot become a
flag and a ref cannot become an option.

- **Ten verbs, and nothing that writes**: no commit, stage, push, checkout, or file.
- **Off unless a mode or a round asks for it**: registered inactive, so it costs nothing in a
  session that already has a shell. Plan mode activates it, and the board's envelope offers it
  beside `board` and `card` to a member whose work is not yet in `execute`.
- **A repository's own programs never run**: every diff verb is forced to
  `--no-textconv --no-ext-diff --no-color`.

## What you can do

| What you want | What to do |
|---|---|
| See what changed | `git` with `action: "status"` — short, with the branch line |
| Read the last few commits | `action: "log"`, with `limit` (default 20) and an optional `ref` |
| See one commit | `action: "show"`, with `ref` and optionally `path` |
| Review uncommitted work | `action: "diff"`, with `staged` for the index, `stat` for the summary |
| See who wrote a line | `action: "blame"`, with `path` (required) |
| List a directory in a commit | `action: "ls-tree"`, with `recursive` to walk it |
| Read one object | `action: "cat-file"`, with `print` of `content`, `type`, or `size` |
| Resolve a revision | `action: "rev-parse"`, with `short` for the abbreviation |
| Find where two branches split | `action: "merge-base"`, with `ref` and `other` |
| Describe a commit | `action: "describe"`, with `tags` and `always` |
| Give a verb a path | `path`, passed after `--` — one path or pathspec |

## Try it

```text
While planning, ask the model to read the last five commits with the git tool.
```

In plan mode there is no shell, so `git` is how the mode looks at the repository: entering it
activates the tool, leaving it takes the tool away again.

## Reference

**The verbs.** `status`, `diff`, `log`, `show`, `blame`, `ls-tree`, `cat-file`, `rev-parse`,
`merge-base`, `describe`. `log` takes `limit` from 1 to 200 and defaults to 20. `show`, `log`,
`diff`, `ls-tree`, `status`, and `blame` take `path`, which is always passed after `--`. `blame`
without a path is refused rather than guessed at. `cat-file` takes `print` — `content` (`-p`),
`type` (`-t`), or `size` (`-s`) — and `rev-parse` takes `short`.

**What it refuses.** A `ref` or `other` that starts with `-`, because that is an option wearing a
revision's clothes; the schema's pattern refuses it before the call runs, and the argv builder
refuses it again for a caller that skips the schema. A command string. Anything that writes.

**What a call returns.** The command it ran (`$ git log --oneline …`) and git's output, or the
stderr of a failure with `isError` set — stderr first, then stdout, then `git exited with code N`.
Output past 20 000 characters is cut with a `… output truncated` marker, and a call that runs
past 30 seconds is killed.

**Where it comes from.** Git itself, resolved from `PATH`; a session without it refuses with a
sentence naming what stopped working.

## Limits

- Read-only is a property of the verbs, not a sandbox: `blame` and `diff` read whatever the
  process can. `--no-textconv` and `--no-ext-diff` are what stop a repository's own configuration
  from running a program on your behalf.
- It is offered while planning and to a member whose cards are not in `execute`. Off a team,
  holding no card in `execute`, and outside plan mode, a session has neither the tool nor a shell
  that reads git — entering plan mode is the way back.
- A read-only delegated child agent does not get it: delegation is a narrower contract, and its
  readers are files and the web.

## Settings

None. `git` is toggled with its extension in `/bytefly`, and it registers inactive either way —
being enabled makes it available to a mode, not present in every session.

## Learn more

- [`plan`](./plan.md) — the read-only mode that keeps this tool active.
- [`board`](./board.md) — the round that offers it to a narrowed member.
- [Tools and commands](./README.md#tools-and-commands) — every tool in the pack, on its page.
