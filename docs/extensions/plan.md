# plan — decide before the model writes

Plan mode keeps the session read-only, then hands you a plan to approve.

<img src="../../assets/screens/plan.png" alt="The terminal plan review: a Plan Review title rule, a changed-section notice, the plan body with ◼/◻ step boxes, a scroll gauge naming the section and line range, and the Esc/a/r/w, scroll, and section-jump hints" width="2000" height="1582">

On that screen `◼` is a done step and `◻` a pending one, and after a
refinement a midline dot in the margin marks each section that changed.

- **Use it for** any change you would want to read before it lands.
- **`/plan <task>`** starts one; `Shift+Tab` toggles plan mode too.
- **Nothing in your tree is written** until you approve — no file, no command, no commit, the plan
  file aside. A card still in `plan` refuses a write until `board move <id> execute`, so approval and
  the move are two steps.
## What you can do

| What you want | What to do |
|---|---|
| Start a task read-only | `/plan add rate limiting to the public API` |
| Switch plan mode on or off | `/plan`, or `Shift+Tab` with bytefly |
| Let the model start plan mode | it asks first; declining keeps write access |
| Read the plan | the review screen: `n`/`p` between sections, scroll keys for the body |
| Approve and start | `a`, then `y` — steps become your todo list |
| Ask for a change | `r` to refine, or comment in the browser |
| Review with a teammate | `w` for the browser page, then **Share** for a QR or link on this Wi-Fi |
| Leave without approving | `Esc` sends it back for another round; `x` leaves plan mode — the plan file stays either way |
| Read a saved plan | `/plans`, then `Enter` |
| Keep the store small | `/plans`, then `s` — this store — or `S` for every store; each asks with the counts it would take |
| Remove one plan | `/plans`, then `d` on the row |

## Try it

```text
/plan add rate limiting to the public API
```

The model reads the code and the git history. When it is done it saves a plan under
`~/.pi/agent/repos/<repo-id>/plans/` and opens the review screen; `a` approves it, `r` sends it back.

```text
plan exit 2026-10-09-1809-add-rate-limiting
✓ Plan approved
```

Approving ends plan mode, hands write access back, and puts the plan's steps into
`/todos`, appended after any items already there, so the list is the one you watch
while the work runs. A full walkthrough — refining, commenting, sharing with a
teammate — is [Your first plan](../tutorials/first-plan.md).

## Reference

The `plan` tool has five actions; `/plan` is the command that drives it.

| Action | What it does |
|---|---|
| `enter` | take write access away, after asking you |
| `write` | save the plan — its promise as fields, its steps as the body; pass the file it returned to refine it |
| `exit` | read the plan back and present it for approval; on an approved plan, close it |
| `steps` | tick a step in the file and in its todo item, in one call |
| `cancel` | leave plan mode, keeping any saved plan |

**The store.** `/plans` lists the saved plans, newest first, and the command is the whole
of it: `Enter` opens a plan, `d` removes one with the revisions it wrote, `s` reaps this
repository's store, `S` every store on the machine, and the header prints where they live.
A plan is named by the file name the list prints. Nothing else protects a plan — a card records one by
name, so the board is what refuses a card whose plan has gone — and `s` will take a live card's plan as
readily as any. The card's row then says `plan: … · gone` and its next move refuses; re-save the file
under the same name, because a contract write would point the card at a new file and drop its approval.

**The plan file.** `~/.pi/agent/repos/<repo-id>/plans/<YYYY-MM-DD-HHmm>-<slug>.md` — one store per
repository, shared by its worktrees, each replaced revision kept beside it, five deep. One file holds a
promise block over a body: the promise is `outcome`, `checks` (each with the command that would show it),
`not_doing` and `alternatives`, and approval covers exactly those — their digest is what says "this is the
plan I approved", so the steps stay editable. The review draws that promise as labelled bands above the body, each row wrapped and each check numbered. The body is `## Steps`, one outcome per top-level item with
its detail nested, then any prose. Approving seeds those steps and sets the goal from `outcome`.

**Closing.** `exit` on an approved plan ends the run rather than approving again: it shows the checks with
their commands and asks once, and a check left unproven becomes a deviation claiming no step. Closing again
replaces that answer; nothing here runs a command, so the answer is yours.

**Ticking a step.** `steps` matches each entry's `expected` with inline markdown, case, and spacing
ignored, so the plan's own line works as written; a refusal names the plan file and the text it now
reads. The item a step seeded remembers which step it came from, so rewording it still ticks its row.

**Review screen keys.** `a` approve (`y`/`Enter` confirms), `r` refine inline, `Esc` keep planning,
`x` exit without approving, `w` open the browser review, `n`/`p` jump sections. `Ctrl+C` interrupts
without approving or rejecting
anything: plan mode stays on.

**Browser review.** `w` opens the plan as a page: comment in the margin, send feedback, or share a
link. A reviewer reads and comments and draws no **Approve & run**; only the machine that opened
the review approves, cancels, saves, or shares. The tab is the step, so `serve.autoOpen` does not
gate it — but a launcher that cannot start is named with the URL to paste, since a review nobody
can see waits on nobody. The page announces its two moves: a section jump
puts the keyboard on the section it scrolled to, so a screen reader reads the heading that
arrived, and a view the page cannot offer says why in the note under the switch rather than in a
title a keyboard reader never reaches. The rail's mark reads the pane's own scroll position, so
End and a scrollbar dragged to the bottom mark the section a stepped scroll would. The rules that
hold while you comment — the draft, `Esc`, the sections switch — are in
[the walkthrough](../tutorials/first-plan.md).

**Read-only means:** the model keeps what reads and loses what writes. It can still
look at the repository's git status and history through the [`git`](./git.md) tool, which
plan mode activates because a shell is refused outright here, redirects included. Reads are not
confined — the readers reach whatever the process can, as the Limits below say — and a worktree's
`guard.blockReadEscapes` is where that changes. A delegated agent runs with writing forced off. The
mode is one record in a stack (`lib/host/policy.ts`): its `allows` is the tool set kept, its
`check` is the gate, and the lines the model reads are its clauses, rendered once.

## Limits

- Read-only is a guard rail against accidents, not a sandbox — extensions share Pi's permissions.
- A plan holds at most 50 steps and 256 KiB; a bigger one is refused, not trimmed. Steps are the list under the body's
  `## Steps` heading and nothing else: with no such heading there is none to approve, and a list anywhere else is prose.
  A plan saved without the promise fields gets the title as its outcome and no checks — the fields are the promise, and
  nothing is read out of a heading. A session holding the board's seat cannot enter plan mode — planning strips the
  contract and the signature the seat is for, so `/lead drop` gives the seat back first.
- The board refuses the model's `plan` `enter` while the session holds no card of its own: claim one first, so
  the plan has a card to record it against, or the refusal names the way out. `/plan` and Shift+Tab are the
  person's doors and are not gated.
- Plan mode has no shell on any platform: `bash` and PowerShell are both refused, and the `git` tool is how the mode reads the repository; read files with `read`, `grep`, `find`, and `ls`.
- The browser review needs `serve` and a local browser; a reviewer's page is only reachable while
  its link is shared. At 1180px and below the sections list folds above the document and starts
  shut; below 640 the four actions become two and a **More** menu.

## Settings

**The store's bound** is `bytefly.json`'s `plan` section: `keep` (the newest 100 per repository) and
`maxAgeDays` (180). It counts plans, not bytes: the sweep's report names the files it can never remove —
screenshots and the like, by kind with their bytes — beside the store's size. The keys are in the
[reference](../configuration-reference.md#plan--the-plan-stores-bound); `enabled: false` leaves the
screen's `s`/`S` as the only door, and plan mode has no key — toggle `plan` in `/bytefly`.

## Learn more

- [Your first plan](../tutorials/first-plan.md) — the walkthrough.
- [`todo`](../extensions/todo.md) — where the steps land.
- [Security](../security.md) — what a shared review link is.
