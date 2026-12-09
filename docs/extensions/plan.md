# plan — decide before the model writes

Plan mode keeps the session read-only, then hands you a plan to approve.

<img src="../../assets/screens/plan.png" alt="The terminal plan review on a plan from this repository's own store: a Plan Review title rule naming the plan file, the plan's title, its claim and context as prose, its not-doing lines, a scroll gauge naming the section and the visible line range, and the Esc/a/r/w, scroll, and section-jump hints" width="2000" height="1620">

On that screen `◼` is a done step, `◻` a pending one, a dot marks what changed — and a `?` row above the body is a required section a hand edit removed. The picture above predates this contract and is owed a re-shoot.

- **Nothing in your tree is written** until you approve — no file, no command, no commit, the plan
  file aside. A card still in `plan` refuses a write until `card advance <id>`, so approval and the move are two steps.
- **`/plan <task>`** starts one; `Shift+Tab` toggles plan mode too.
## What you can do

| What you want | What to do |
|---|---|
| Start a task read-only | `/plan add rate limiting to the public API` |
| Switch plan mode on or off | `/plan`, or `Shift+Tab` with bytefly |
| Let the model start plan mode | it asks once per session: “allow for this session” stops it asking, and `plan.enter: auto` skips the ask |
| Read the plan | the review screen: `n`/`p` between sections, scroll keys for the body |
| Approve and start | `a`, then `y` — steps become your todo list |
| Ask for a change | `r` to refine, or comment in the browser |
| Leave without approving | `Esc` sends it back for another round; `x` leaves plan mode — the plan file stays either way |
| Move between the store's lanes | `/plans`, then `Tab`/`Shift+Tab` — `Unsigned`, `Approved`, `Closed`, `Unrecorded`, each with its count — and `Enter` to read one on the terminal screen, read-only: no `a`/`r`/`x`, and `w` inside it is the page. A lane is a view, never a selection: `d` and `s` still reach the plan under the cursor and the store |
| Keep the store small | `/plans`, then `s` — this store — or `S` for every store; each asks with the counts it would take |
| Remove one plan | `/plans`, then `d` on the row |

## Try it

The model reads the code and the git history. When it is done it saves a plan under
`~/.pi/agent/repos/<repo-id>/plans/` and opens the review screen; `a` approves it, `r` sends it back.

```text
plan present 2026-10-09-1809-add-rate-limiting
plan approve 2026-10-09-1809-add-rate-limiting
✓ Plan approved
```

`present` asks and writes nothing; `approve` signs the only answer. Approving ends plan mode, hands write
access back, and puts the plan's steps into `/todos`, after any items already there. Refining, commenting,
sharing: [Your first plan](../tutorials/first-plan.md).

## Reference

| Action | What it does |
|---|---|
| `enter` | take write access away, asking once per session unless `plan.enter` is `auto` |
| `write` | save the plan as sections; pass the file it returned to refine it |
| `present` | show the plan for review and record the answer; writes no plan file |
| `approve` | sign the plan the person approved: stamp the ledger, seed the steps, end plan mode |
| `cancel` | leave plan mode, keeping any saved plan |

**The store.** `~/.pi/agent/repos/<repo-id>/plans/<YYYY-MM-DD-HHmm>-<slug>.md` — one store per
repository, shared by its worktrees, each replaced revision kept beside it, five deep. `/plans` shows it in
four lanes, newest first. Two things keep a plan: a card in `cards/` that still names it — an archived or
ended card protects nothing — and a review tab open in this session; another Pi's is not spared. Re-save
under the same name: a contract write would point the card at a new file and drop its approval.

<img src="../../assets/screens/plans.png" alt="The /plans board: a header rule naming the Unsigned lane with that lane's 16 kB at its right edge; a strip of four lane counts — Unsigned 4, Approved 2, Closed 1, Unrecorded 1; four plan rows with the focused one accented, each carrying its step progress and age; the focused file's stem and size; and the hint row of Esc, Enter, d, s, S, r, Tab and scroll keys" width="1680" height="496">

**The plan file.** Its title, then the eight sections below in this order, then one HTML comment: the ledger,
which no renderer draws and no person edits. It holds the digest, the approval, the close and the notes a
review filed — each naming the section it is about, so the body stays the plan's words.

```text
# <title>                        composed from the title you give `write`; the body never types it
## Goal & Non-Goals              the claim; becomes the session goal — then `— not-doing:` a line each
## Context & Reference Patterns  why now, what exists, what to mirror, and `— files: ~ a.ts · + b.ts`
## Domain Rules & State…         optional: invariant, `A -> B`, role, idempotency key
## Data & Interface Contracts    type, payload, event, schema — or `— none: why`
## Edge Cases & Failure Modes    a bullet each, ending `— guard: <what stops it>`, or `— none: why`
## Definition of Done            `— keeps:`/`— reproduces:` with its two readings, then claims
## Execution Steps               one outcome per top-level item, each ending `— gate: cmd | judged`
## File Changes                   composed from the `— files:` marks: + added, ~ changed, − removed
```

The two readings on `## Definition of Done` are the before-and-after a reviewer compares, signed with their
section like every other word. `## Domain Rules & State Invariants` is the one a plan may leave out; any other
heading is yours.

Approval signs every section: one digest each, computed from the parser's words. A checkbox state, a
`[DONE:n]` marker and a paragraph's soft wrap are not words, so a tick or a re-wrap keeps the signature
while one edited sentence names the section that moved. The ledger also records `closed`: the checks a
landing left unproven, each by the digest of its words, and the merge that answered them. Your card's
landing writes it — the board announces the merge, and a session that starts without having heard the
announcement stamps the same close from that record. Where the plan declared its files, that close compares them
with the merge's own list and records any difference as a deviation; a plan no card records is never closed.
**Progress.** The todo list is what is next; a completed row ticks its step in the plan file, and a box is not a word.

**Review screen keys.** `a` approve (`y`/`Enter` confirms), `r` refine inline, `Esc` keep planning, `x` exit
without approving, `w` the browser review, `n`/`p` jump sections; `Ctrl+C` interrupts and approves nothing.

**Browser review.** `w` opens the plan as a page: press the `+` beside the paragraph you are reading, or
select the words first to quote them, then send. A note is filed under the block's section and keeps its quote,
so it survives the revision that answers it — Pi revises from what you sent and the same tab shows the new text.
Only that page approves, cancels, or saves; the tab is the step, so `serve.autoOpen` does not gate it. A section
jump moves the keyboard with the scroll, and `Changed` draws what a moved block replaced, struck above it.

**Read-only means:** the model keeps what reads and loses what writes. It can still look at the
repository's git status and history through the [`git`](./git.md) tool, which plan mode activates because a
shell is refused outright here, redirects included. Reads are not confined — the readers reach whatever the
process can, as the Limits below say — and a worktree's `guard.blockReadEscapes` is where that changes. A
delegated agent runs with writing forced off. The mode is one record in a stack: it keeps a list of
tools and refuses every call that is not on it.

## Limits

- Read-only is a guard rail against accidents, not a sandbox — extensions share Pi's permissions.
- A plan holds at most 50 steps and 256 KiB. Steps are the list under `## Execution Steps`, or the `## Approach` a
  stored plan kept — read as one section, never rewritten. A missing or out-of-order section is refused before
  writing, as is a schema-1 promise field (`outcome`, `checks`, `not_doing`, `alternatives`), naming the section that
  holds it — and a body spelling the ledger's opener, naming its line. Every shape fault is named at once and
  counted, never one per write. `— none:` names its reason, on the sections that take it. A `## Definition of Done`
  claim ending `— run:` ticks itself when that command runs, and names the area's command —
  `bun test extensions/plan/`, not a file's, since a moved case strands it. A card's `verify` is one of those
  claims, named at the present. An empty `## Goal & Non-Goals` is refused too: the goal is read from it. The
  board's seat cannot enter plan mode; `/lead drop` first.
- **Two shapes are refused, by name**: a schema-1 promise block and a `schema: 2` ledger. A signature over a
  heading cannot mean the same over an id, so an older plan is rewritten with `plan write`
- The board refuses the model's `plan` `enter` while the session holds no card of its own: claim one first, so
  the plan has a card to record it against, or the refusal names the way out. `/plan` and Shift+Tab are the
  person's doors and are not gated.
- Plan mode has no shell on any platform: `bash` and PowerShell are both refused, and the `git` tool is how the mode reads the repository; read files with `read`, `grep`, `find`, and `ls`.
- The browser review needs `serve` and a local browser, and a start it refused says why — serve's
  own reason, or the error a deferred module threw. Below 1180px the sections list folds above the
  document; below 640, three actions become two and a **More** menu.

## Settings

**The store's bound** is `bytefly.json`'s `plan` section: `keep` (the newest 100 per repository) and
`maxAgeDays` (180), both over the plans no card waits on. It counts plans, not bytes: the report names what
a sweep cannot remove, by kind, beside the store's size — the keys are in the
[reference](../configuration.md#plan--the-stores-bound-and-the-entry-door), which also carries `enter`: whether the
model's `enter` asks, and how long your answer lasts. `enabled: false` leaves `s`/`S` the only door.

## Learn more

- [Your first plan](../tutorials/first-plan.md) — the walkthrough.
- [`todo`](../extensions/todo.md) — where the steps land.
- [Security](../security.md) — what the review page's token guards.
