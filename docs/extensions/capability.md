# capability — the model's tools first, and a question when something is missing

A model that cannot find a tool does not stop: it writes forty lines of Python in
a shell, in a language your repository does not use, and answers a different
question. This extension keeps it on its tools: it refuses a shell *program* at
the call, and answers with the install line, or a question to you. It never runs
a tool on the model's behalf — it **refuses** what is not one of its tools, and
**names** what would be.

## What you can do

| What you want | What to do |
|---|---|
| The model to reach for `read`/`edit`/`git` instead of `cat`/`sed -i`/a script | Nothing: the gate's lines are in front of it each turn, and a program is refused with what to use instead |
| To see what this session can do | `/capability` |
| To let one fragment through | `/capability snippets` — until the session ends, or you say it again |
| To stop the gate entirely | `/capability off`, or `PI_DISABLED_EXTENSIONS=capability` |
| A missing program installed rather than reimplemented | The model asks you with `question`, naming the install line |

## Try it

```text
/capability
```

Then ask for something a tool owns — "read `docs/report.pdf`" — and then for
something that is not installed. The first is refused with the advice to use the
tool that reads it; the second comes back with one `question` naming the install
line, not with a script.

## Reference

The block every turn starts with:

```text
Capabilities: use a tool before a shell command.

refused  a program or a whole-disk walk in bash: -c · -e · heredoc · sed -i · curl|sh · npx without a version · find /
missing  ask with `question`, naming the install: magick · ffmpeg · jq · pandoc · 7z · tesseract · rg · gh · sqlite3 · gs · shellcheck · dot
escape   /capability snippets (allow a fragment this session) · /capability off (stop the gate)
env      repository · main checkout
```

The last line is the environment line: `none — plan and todo still work; team, worktree and git history are closed`,
`unborn — make a commit before worktree or landing`, `repository · main checkout` or `repository · worktree`.
It is asked of the directory, refreshed next turn while the directory is outside a repository or has no commit
yet, and `/capability` prints it beside the gate state.

It names no tool, on purpose: the list of what a session can do is Pi's own tool
block, and a copy kept here drifts. A *refusal* names tools because it asks first —
`pi.getAllTools()` at the call — so the sentence offers only readers the session could have reached.

What is refused, as families rather than spellings, so changing interpreter
changes nothing:

| Family | What it is | Instead |
|---|---|---|
| A program | `python3 -c …`, `node -e …`, `perl -ne …`, a heredoc into an interpreter | the readers this session has — `read` to look, `grep` to search — or `question` |
| An edit in place | `sed -i`, `perl -pi`, `awk -i inplace`, `tee`, `dd of=`, `> file` | `edit`, or `write` for a new file |
| A program from the network | `curl … \| sh`, `wget … \| bash` | `web_fetch`, then `write` |
| An unpinned package | `npx pkg`, `bunx pkg`, `pnpm dlx pkg` | `bun install pkg@version`, then run it |
| A wrapped one | the four above behind `env`, `sudo`, `nice`, `time`, `command`, or `sh -c '<code>'` | the same command, written plainly |
| A whole-disk walk | `find /`, `du -sh /`, `ls -R /`, `grep -rn x /` — a recursive walker pointed at a bare root, where `-prune` and `-not -path` filter the output without bounding the descent | name the directory that holds it: `-maxdepth` bounds by depth, `-xdev` by device (one filesystem, not small) |

The rule is about the program, not its spelling: `python.exe -c …`,
`C:\Python\python.exe -c …` and a quoted path with a space are the same refusal as
`python3 -c …`, because Windows names the same program with a drive letter and a suffix, and the gate reads the name through both.

A read is never refused for being a read: `rg`, `ls`, `git log`, `bun test`, `bun run check`,
`pdftotext in.pdf -`, `pnpm exec tsc` all pass. A walk is refused for its root alone — `find /`,
`du -sh /` — because no filter inside the command bounds how far it descends. A script in the
checkout passes too — `python3 scripts/audit.py` — because a file you can review is a program;
the same file in the temporary directory is that fragment with a detour, whatever its casing.

Writing to a device is not writing to a file, in either shell's spelling:
`echo hi > /dev/null` and `dir 2>nul` are both reads by this gate's reckoning.

Every refusal is three lines: what the call was, what to use instead, and the door
out (`question`, or `/capability snippets`).

A failed command whose program is missing comes back with one paragraph appended
after the shell's own output — never over it — naming the install line when the
register knows the program, and asking you when it does not. The line is the one
your platform's manager takes: **Homebrew** on macOS, **apt** on Linux and every
platform that is neither (substitute your own there), and **winget** on Windows.

| Program | macOS | Linux | Windows |
|---|---|---|---|
| `magick` | `brew install imagemagick` | `apt install imagemagick` | `winget install ImageMagick.ImageMagick` |
| `ffmpeg` | `brew install ffmpeg` | `apt install ffmpeg` | `winget install Gyan.FFmpeg` |
| `jq` | `brew install jq` | `apt install jq` | `winget install jqlang.jq` |
| `pandoc` | `brew install pandoc` | `apt install pandoc` | `winget install JohnMacFarlane.Pandoc` |
| `7z` | `brew install p7zip` | `apt install p7zip-full` | `winget install 7zip.7zip` |
| `tesseract` | `brew install tesseract` | `apt install tesseract-ocr` | `winget install UB-Mannheim.TesseractOCR` |
| `rg` | `brew install ripgrep` | `apt install ripgrep` | `winget install BurntSushi.ripgrep.MSVC` |
| `gh` | `brew install gh` | `apt install gh` | `winget install GitHub.cli` |
| `sqlite3` | `brew install sqlite` | `apt install sqlite3` | `winget install SQLite.SQLite` |
| `gs` | `brew install ghostscript` | `apt install ghostscript` | `winget install ArtifexSoftware.GhostScript` |
| `shellcheck` | `brew install shellcheck` | `apt install shellcheck` | `winget install koalaman.shellcheck` |
| `dot` | `brew install graphviz` | `apt install graphviz` | `winget install Graphviz.Graphviz` |

Six are absent on purpose, because a wrong line is worse than the general answer:
`fd` (Debian ships `fdfind`), `yq` (another implementation), `pdftotext`/`qpdf`
(no confident Windows id, and `read_doc` needs neither), `convert` (ImageMagick 6's
name, and `convert.exe` on Windows converts disks), and every runtime.

The command: `/capability` prints the state and the block, `on` and `off` move
the gate, `snippets` allows a fragment for the rest of the session. Nothing is
stored: the state is the session's, so a `/resume` starts with the gate on.

## Environments

The `env` line is the summary; this is what each environment allows and what names its door.

| Environment | Works | Refuses, and what it names |
|---|---|---|
| A directory outside git | readers, `write`/`edit`, bash, `plan`, `todo`, `goal`, `memory`, conversation `/rewind`, `question`, subagent, `job`/`watch` | every `team`/`card` door (one sentence naming `git init`), `worktree`, `codebase` reviews, git code snapshots, and every `git` verb (one sentence naming the readers, with no process started) |
| A git repository with no commit | the above plus `team` join and cards | `worktree enter` (a commit to branch from) and a landing, until `git commit` |
| A repository's main checkout | everything, including `team` and `card` | `card take` adds a tree line naming `worktree enter`; review and landing refuse work with no branch or commit past the base |
| A linked worktree | everything, with relative paths re-rooted | `git switch`/`branch` are refused while isolated; shell forms that leave the tree are best-effort |
| No UI (`print`/`json`) | tools and reads | `question`, plan confirm/present, and a missing program's ask return `unavailable` |
| A missing program or no `serve` | the rest | `capability` names the install line; `codebase` and plan browser pages name the switch or the local browser |

## Limits

- The contract names no tool: this session's set is Pi's own tool block, which
  cannot drift. A refusal does, and only with tools this call could reach — the
  table is filtered by `pi.getAllTools()` at the call and capped at three, which is
  the answer to `#1611`'s lie rather than a shorter sentence.
- Your sessions have no search tool until you say so: Pi's default set is `read`,
  `bash`, `edit`, `write`, and `grep`, `find`, `ls` are builtins only offered when
  named. Add `"defaultTools": ["+grep", "+find", "+ls"]` to
  `~/.pi/agent/settings.json` and a refusal starts naming them.
- `powershell` commands are not judged. The grammar is POSIX shells'; a second one
  is a second table, and it is not here yet. Its *results* are read, so a missing
  program in a PowerShell failure gets the same paragraph a bash failure gets.
- There is no `command -v` probe: the shell's own `command not found` and 127 are
  the answer, so the repair runs on the result rather than on the call.
  Windows' shells report their own codes — cmd 9009, PowerShell 1 — so their shapes
  (cmd's `'x' is not recognized as an internal or external command`, PowerShell's
  `The term 'x' is not recognized as the name of a cmdlet`) stand on the failure,
  anchored at a line's start and agreeing with the program named before it.
- `job start` and `watch add` are judged with the POSIX grammar, and on Windows they
  run under `cmd`: a cmd-only construct (`for /f`, `@echo`) passes, because the gate
  reads a program's name wherever it starts.
- The register's subject words only choose which install line a refusal names.
- A wrapper is unwrapped only by the prefixes listed above, and to a depth of
  three. `xargs`, a variable holding a program, and a base64 blob are outside it.

## Learn more

- [`file-read`](./file-read.md) — `read_doc`, which needs no `pdftotext` at all.
- [`job`](./job.md) — the long command, which is the right answer to "run this in
  the background".
- [`plan`](./plan.md) — the other gate a call passes through, and what it asks.
