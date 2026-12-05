# plan — decide before the model writes

Plan mode keeps the session read-only, then hands you a plan to approve.

<img src="../../assets/screens/plan.png" alt="The terminal plan review: a Plan Review title rule, a changed-section notice, a GAPS block naming the two sections a review expects and this plan lacks, the plan body with ◼/◻ step boxes and a margin dot on the section that changed, a scroll gauge naming the section and the visible line range, and the Esc/a/r/w, scroll, and section-jump hints" width="2000" height="1582">

On that screen `◼` is a done step, `◻` a pending one, the `?` rows above the body are sections a review expects and this plan lacks, and a dot marks what changed.

- **Use it for** any change you would want to read before it lands.
- **`/plan <task>`** starts one; `Shift+Tab` toggles plan mode too.
- **Nothing in your tree is written** until you approve — no file, no command, no commit, the plan
  file aside. A card still in `plan` refuses a write until `card advance <id>`, so approval and the move are two steps.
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
| Move between the store's lanes | `/plans`, then `Tab`/`Shift+Tab` — `Unsigned`, `Approved`, `Closed`, `Unrecorded`, each with its count — and `Enter` to read one. A lane is a view, never a selection: `d` and `s` still reach the plan under the cursor and the store |
| Keep the store small | `/plans`, then `s` — this store — or `S` for every store; each asks with the counts it would take |
| Remove one plan | `/plans`, then `d` on the row |

## Try it

```text
/plan add rate limiting to the public API
```

The model reads the code and the git history. When it is done it saves a plan under
`~/.pi/agent/repos/<repo-id>/plans/` and opens the review screen; `a` approves it, `r` sends it back.

```text
plan present 2026-10-09-1809-add-rate-limiting
plan approve 2026-10-09-1809-add-rate-limiting
✓ Plan approved
```

`present` asks and writes nothing; `approve` signs the only answer. Approving ends plan mode, hands write
access back, and puts the plan's steps into `/todos`, after any items already there: the list you watch
while the work runs. Refining, commenting, sharing: [Your first plan](../tutorials/first-plan.md).

## Reference

The `plan` tool has five actions; `/plan` is the command that drives it.

| Action | What it does |
|---|---|
| `enter` | take write access away, after asking you |
| `write` | save the plan as sections; pass the file it returned to refine it |
| `present` | show the plan for review and record the answer; writes no plan file |
| `approve` | sign the plan the person approved: stamp the ledger, seed the steps, end plan mode |
| `cancel` | leave plan mode, keeping any saved plan |

**The store.** `/plans` is a board of those four lanes — the file's own record says which one a plan is in
— and each is newest first: `Enter` opens the focused plan, `d` removes one with its revisions, `s` reaps
this repository's store, `S` every store on the machine, and the notice prints the same four heads. A plan
is named by the file name the list prints, and two things keep one: a card in `cards/` that still names it
— an archived or ended card protects nothing — and a review tab open in this session, which is the limit:
another Pi's tab is not spared. Re-save under the same name — a contract write would point the card at a
new file and drop its approval.

**The plan file.** `~/.pi/agent/repos/<repo-id>/plans/<YYYY-MM-DD-HHmm>-<slug>.md` — one store per
repository, shared by its worktrees, each replaced revision kept beside it, five deep. A plan is markdown
sections, then one HTML comment at the end: the ledger, which no renderer draws and no person edits. The
promise *is* the document — `## Outcome` (the claim, and the session goal), `## Context`, `## Approach`
(the steps: one outcome per top-level item, its detail nested, and these become your todo list),
`## Verification` (each item a claim, ending `— run: `cmd`` or `— judged`) and `## Not doing`. Those five
are required and `write` refuses a plan without one, by name; `## Design`, `## Visual`, `## Risks` and
`## Considered` are expected, and the review names their absence as gaps. Any other section is yours.

Approval signs every section: one digest each, computed from the parser's words. A checkbox state, a
`[DONE:n]` marker and a paragraph's soft wrap are not words, so a tick, a proven check or a re-wrapped
sentence keeps the signature while one edited sentence names the section that moved. The ledger also
records `closed`: the checks a landing left unproven, each named by the digest of its words, and the
merge that answered them. Your card's landing writes it — the board announces the merge and the plan
the card records, and a session that starts without having heard the announcement stamps the same
close from that record. A plan no card records is never closed, nor one closed by instruction.

**Progress.** The plan file stops carrying it at approval: `approve` seeds each step into the todo list,
and the list is the one record from then on. Mark a step completed with the `todo` tool — the file is
never rewritten for progress, so the approval it carries stays true while the work runs. The review and
the close draw a tick by joining the plan's steps to those rows; a later session shows no step progress.

**Review screen keys.** `a` approve (`y`/`Enter` confirms), `r` refine inline, `Esc` keep planning,
`x` exit without approving, `w` open the browser review, `n`/`p` jump sections. `Ctrl+C` interrupts
without approving or rejecting
anything: plan mode stays on.

**Browser review.** `w` opens the plan as a page: comment in the margin, or on a promise row with
the `+` beside it, then send feedback or share a link. A reviewer reads and comments and draws no **Approve & run**; only the machine that opened
the review approves, cancels, saves, or shares. The tab is the step, so `serve.autoOpen` does not
gate it — but a launcher that cannot start is named with the URL to paste, since a review nobody
can see waits on nobody. The page announces its two moves: a section jump puts the keyboard on the
section it scrolled to, so a screen reader reads the heading that arrived, and a view the page cannot
offer says why in the note under the switch. The rules that hold while you comment — the draft, `Esc`,
the sections switch — are in [the walkthrough](../tutorials/first-plan.md).

**Read-only means:** the model keeps what reads and loses what writes. It can still
look at the repository's git status and history through the [`git`](./git.md) tool, which
plan mode activates because a shell is refused outright here, redirects included. Reads are not
confined — the readers reach whatever the process can, as the Limits below say — and a worktree's
`guard.blockReadEscapes` is where that changes. A delegated agent runs with writing forced off. The
mode is one record in a stack (`lib/kernel/host/policy.ts`): its `allows` is the tool set kept, its
`check` is the gate, and the lines the model reads are its clauses, rendered once.

## Limits

- Read-only is a guard rail against accidents, not a sandbox — extensions share Pi's permissions.
- A plan holds at most 50 steps and 256 KiB; a bigger one is refused, not trimmed. Steps are the list under
  `## Approach`, and a plan missing one of the five required sections is refused before it is written — the promise
  fields (`outcome`, `checks`, `not_doing`, `alternatives`) are refused too, each naming the section that replaced it. A session holding the board's seat cannot enter plan mode — planning strips the
  contract and the signature the seat is for, so `/lead drop` gives the seat back first.
- The board refuses the model's `plan` `enter` while the session holds no card of its own: claim one first, so
  the plan has a card to record it against, or the refusal names the way out. `/plan` and Shift+Tab are the
  person's doors and are not gated.
- Plan mode has no shell on any platform: `bash` and PowerShell are both refused, and the `git` tool is how the mode reads the repository; read files with `read`, `grep`, `find`, and `ls`.
- The browser review needs `serve` and a local browser, and a start it refused says why — serve's
  own reason, or the error a deferred module threw. A reviewer's page is reachable only while its link
  is shared. Below 1180px the sections list folds above the document; below 640, four actions become two and a **More** menu.

## Settings

**The store's bound** is `bytefly.json`'s `plan` section: `keep` (the newest 100 per repository) and
`maxAgeDays` (180), both over the plans no card waits on. It counts plans, not bytes: the report names
what a sweep cannot remove, by kind, beside the store's size — the keys are in the
[reference](../configuration-reference.md#plan--the-plan-stores-bound), and `enabled: false` leaves
`s`/`S` as the only door. Plan mode has no key: toggle `plan` in `/bytefly`.

## Learn more

- [Your first plan](../tutorials/first-plan.md) — the walkthrough.
- [`todo`](../extensions/todo.md) — where the steps land.
- [Security](../security.md) — what a shared review link is.
