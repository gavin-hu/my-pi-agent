# capability — the model's tools first, and a question when something is missing

A model that cannot find a tool does not stop: it writes forty lines of Python in
a shell, in a language your repository does not use, and answers a slightly
different question. This extension keeps the model on its tools: it refuses a
shell *program* at the call, and answers with the install line, or a question to
you.

It never runs a tool on the model's behalf. It **refuses** what is not one of
those things, and **names** what would be.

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

refused  a program in bash: -c · -e · heredoc · sed -i · curl|sh · npx without a version
missing  ask with `question`, naming the install: magick · ffmpeg · jq · pandoc · 7z · tesseract
escape   /capability snippets (allow a fragment this session) · /capability off (stop the gate)
```

It names no tool, on purpose. The list of what this session can do is Pi's own
tool block, printed beside this one from the tools the session actually has; a
copy kept by hand here drifts, and a refusal that names a tool you do not have is
worse than a refusal that names none.

What is refused, as families rather than spellings, so changing interpreter
changes nothing:

| Family | What it is | Instead |
|---|---|---|
| A program | `python3 -c …`, `node -e …`, `perl -ne …`, a heredoc into an interpreter | `read`, `edit`, or the tool this session has for the subject |
| An edit in place | `sed -i`, `perl -pi`, `awk -i inplace`, `tee`, `dd of=`, `> file` | `edit`, or `write` for a new file |
| A program from the network | `curl … \| sh`, `wget … \| bash` | `web_fetch`, then `write` |
| An unpinned package | `npx pkg`, `bunx pkg`, `pnpm dlx pkg` | `bun install pkg@version`, then run it |
| A wrapped one | the four above behind `env`, `sudo`, `nice`, `time`, `command`, or `sh -c '<code>'` | the same command, written plainly |

A read is never refused: `rg`, `ls`, `git log`, `bun test`, `bun run check`,
`pdftotext in.pdf -`, `pnpm exec tsc` all pass. A script in the checkout passes
too — `python3 scripts/audit.py` — because a file you can review is a program; the
same file in the temporary directory is the fragment with a detour.

Every refusal is three lines: what the call was, what to use instead, and the door
out (`question`, or `/capability snippets`).

A failed command whose program is missing comes back with one paragraph appended
after the shell's own output — never over it — naming the install line when the
register knows the program, and asking you when it does not. The register's lines
are Homebrew's, as this page states them; another platform's are yours to
substitute.

The command: `/capability` prints the state and the block, `on` and `off` move
the gate, `snippets` allows a fragment for the rest of the session. Nothing is
stored: the state is the session's, so a `/resume` starts with the gate on.

## Limits

- The tool list is not this extension's, and it names no tool at all — not in
  the contract, not in a refusal. What this session has is Pi's own tool block,
  which cannot drift from the tools it registered.
- `powershell` is not judged. The grammar is POSIX shells'; a second one is a
  second table, and it is not here yet.
- There is no `command -v` probe: the shell's own `command not found` and exit code
  127 are the answer, which is why the repair runs on the result and not the call.
- The register's subject words only choose which install line a refusal names; a
  command about nothing in the table gets the family's general answer.
- A wrapper is unwrapped only by the prefixes listed above, and to a depth of
  three. `xargs`, a variable holding a program, and a base64 blob are outside it.
- `job start` and `watch add` are judged with `bash`; other actions are not this
  gate's question.

## Learn more

- [`file-read`](./file-read.md) — `read_doc`, which needs no `pdftotext` at all.
- [`job`](./job.md) — the long command, which is the right answer to "run this in
  the background".
- [`plan`](./plan.md) — the other gate a call passes through, and what it asks.
