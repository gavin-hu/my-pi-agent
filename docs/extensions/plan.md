# plan — decide before the model writes

Plan mode keeps the session read-only, then hands you a plan to approve.

In the plan's body `◼` is a done step, `◻` a pending one, a dot marks what changed, and a `?` row above the body is a required section a hand edit removed. Nothing in your tree is written until you approve — no file, no command, no commit, the plan file aside. A `board`/`card` write, a `memory` note or a `git fetch` asks once; what changes the tree is refused.
## What you can do

| What you want | What to do |
|---|---|
| Start a task read-only | `/plan add rate limiting to the public API` |
| Switch plan mode on or off | `/plan`, or `Shift+Tab` with bytefly |
| Let the model start plan mode | it asks once per session: “allow for this session” stops it asking, and `plan.enter: auto` skips the ask |
| Read the plan | `present` asks where: **Terminal** first, or the browser page — and remembers the choice for this plan until plan mode ends |
| Approve and start | `a`, then `y` — steps become your todo list and judged checks are named for acceptance (or `Approve & run` on the page) |
| Sketch a UI change | write `— surface: <name> · <width> · <state>` under `## Context` above a ```wireframe fence drawing the before/after layout, then state what changes and what stands as `## Verification` claims that name the surface |
| Ask for a change | terminal: `r` refines the whole plan in typed words (multi-line allowed); the browser page has notes and `c` to file one on a section |
| Leave without approving | `Esc` sends it back for a round; `x` leaves plan mode — the file stays either way |
| Move between the store's lanes | `/plans`, then `Tab`/`Shift+Tab` — `Unsigned`, `Approved`, `Closed`, `Unrecorded`, each with its count — and `Enter` to read one: the first time it asks terminal or browser page and remembers it for the session, `v` asks again, and the terminal read is read-only (no `a`/`r`/`x`, `w` opens the page). A lane is a view, never a selection: `d` and `s` still reach the plan under the cursor and the store |
| Keep the store small, or prune it | `/plans`: `s` sweeps this store, `S` every store, `d` removes the row under the cursor |

## Try it

The model reads the code and the git history. When it is done it saves a plan under
`~/.pi/agent/repos/<repo-id>/plans/` and asks where to review it; `a` approves, `r` sends it back.

```text
plan present 2026-10-09-1809-add-rate-limiting
✓ Plan approved
```

`present` is the ask and the signature: the person's approve stamps the ledger, ends plan mode, hands write
access back, and puts the plan's steps into `/todos`, after any items already there, with a closing verification
row last (`Accept the plan's judged checks: …`, or the commands that prove the rest). The approval result also names
the judged checks that person accepts when the work lands. Only an approved
plan can be recorded on a card: `card` action `contract` refuses an unsigned, closed or unreadable
plan and names `plan` action `present` with the file — distinct from `card present`, which asks the
contract's signature.
## Reference

| Action | What it does |
|---|---|
| `enter` | take write access away, asking once per session unless `plan.enter` is `auto` |
| `write` | save the plan as sections; pass the file it returned to refine it, and `answers` to record what became of each note the review carried |
| `present` | show the plan for review, and sign an approval: stamp the ledger, seed the steps, end plan mode |
| `exit` | leave plan mode, keeping any saved plan |

**The store.** `~/.pi/agent/repos/<repo-id>/plans/<YYYY-MM-DD-HHmm>-<slug>.md` — one store per repository,
shared by its worktrees, each replaced revision kept beside it, five deep. Outside git the identity is the
project root (the nearest ancestor naming `package.json`, `.pi/bytefly.json`, `pyproject.toml`, `Cargo.toml`
or `go.mod`, else the directory itself), so a session in a subdirectory reads the same store; a store filed
under a pre-git `local-<pathKey>` root is carried into the git identity on the first open after `git init`. `/plans` shows it in four lanes,
newest first. Two things keep a plan: a card that still names it, and a review tab open in this session.
Re-save under the same name: a contract write would point the card at a new file and drop its approval.

**The plan file.** Its title, the nine sections below in this order, then one HTML comment: the ledger, which no renderer draws and no person edits. It holds the digest, the approval, the close and the notes the browser review filed.

```text
# <title>                        composed from the title you give `write`; the body never types it
## Goal              the claim; becomes the session goal — then `— not-doing:` a line each thing it leaves out
## Context  why now, what exists, what to mirror; one `— files: ~ \`<path>\` · + \`<path>\`` when files change
## Alternatives      optional section: a bullet each — chosen `over` rejected, `— because <reason>`
## Rules             optional section: a bullet each — invariant, `A -> B`, role, key — or `— none: why`
## Contracts           a bullet each: type, payload, event, schema — or `— none: why`
## Risks               a bullet each, ending `— guard: <what stops it>`, or `— none: why`
## Verification      a `- [ ]` claim each, ending `— run: <command>` or `— judged`
## Steps               one outcome per top-level item, each ending `— gate: <command> | judged`
## Files               composed by `withFileChanges` from the `## Context` marks: + added, ~ changed, − removed; never hand-written
```

A UI plan draws its expected look as a sketch under `## Context`, introduced by a `— surface:` line:
`— surface: <name> · <width> · <state>`, directly above one `wireframe` (or `text`) fence with `BEFORE` beside
`AFTER` and its marks — `+` new, `~` changed, `=` stands, `−` removed. State what changes and what stands as
`## Verification` claims that name the surface (in the claim's words or its `— judged:` reason: `— judged: Surface settings panel · 390`) — `— judged` where a person decides, `— run:` where a command proves it. The sketch is part of
Context, so the approval signs it; both review surfaces show a `SURFACES` row (with its change/stand counts) above the
body, the terminal draws a `wireframe` fence without folding its columns, and a review gap names a sketch that marks
nothing or a surface no claim names. `write` refuses a malformed caption, a missing fence, a fence with no `wireframe`
or `text` kind, and an unclosed sketch.

````text
## Context (UI sketch example)
— surface: settings panel · 390 · typical
```wireframe
BEFORE (origin/main)                  AFTER (this plan)
┌──────────────────────────┐          ┌──────────────────────────┐
│ Settings           [Save]│  =       │ Settings           [Save]│
│ API key [sk-…        ]   │  ~       │ API key                  │
│ Rate    [10 req/min ▾]   │          │ [sk-…               ]    │
└──────────────────────────┘          └──────────────────────────┘
```
````

Every writer-supplied slot in this diagram and in `enter`'s skeleton is an angle-bracket placeholder — `<title>`, `<what lands>`, `<path>`, `<command>`, `<guard>`, `<rule>` — while the markup that carries grammar (`— files:`, `·`, backticks, `+`, `~`, `−`, `— guard:`, `— gate:`, `— run:`, `— judged`, checkboxes and list markers) is literal; `enter`'s notes teach the `— surface:` sketch and its `wireframe`/`text` fence beside the skeleton. A placeholder carries no markdown markup, so the skeleton itself passes the write gate. The claims on `## Verification` are checkboxes, and a plain bullet, prose or a fence is refused by line and words; an empty section is refused for holding no claim. A stored plan's `— keeps:` or `— reproduces:` opener on its first line still parses as `now → after` and draws its kind, but a new plan need not write one. Write refuses a risk with no `— guard:` value, a step with no `— gate:` (`<command>` or `judged`), an `## Alternatives` bullet that does not name the choice, what it was chosen over and why, a `## Rules` or `## Alternatives` section holding neither bullets nor a reasoned `— none: why`, a bare `— none:` with no reason, and a malformed `— files:` mark (one `— files:` line per plan under `## Context`, entries joined by `·` — `— files: ~ \`<path>\` · + \`<path>\`` — each entry a `+`, `~` or `−` then a concrete file path, backticked when the path has a space), a malformed `— surface: <name> · <width> · <state>` line or a sketch fence that is missing, unclosed or not `wireframe`/`text`, naming the line and its words; a second `— files:` line is refused as one line only. `## Files` is composed by `withFileChanges` from the Context marks and must not be hand-written: a hand-written `## Files` alongside marks is replaced by the composition, and one with no marks is refused naming the Context line. `## Rules` and `## Alternatives` are the optional written sections and may be omitted; `## Files` is composed, not optional; every other written section is required, and any other heading is yours. `## Verification` was `## Done`, and `## Definition of Done` before that: a stored file that still says either is refused by the heading it is missing, never read as the section.

Approval signs every section: one digest each, from the parser's words. A tick or a re-wrap
keeps the signature; one edited sentence names the section that moved. The ledger also records `closed`: the
checks a landing left unproven, each by digest, and the merge that answered them — your card's landing writes it,
and a session that starts without having heard the merge stamps the same close from that record. The close notice
and `/plans`' Closed row name the unproven claims in the plan's own words, and say `every check proven` when none are
left. Where the plan declared its files, the close compares them with the merge's own list and records any difference
as a deviation; a plan no card records is never closed. **Progress.** The todo list is what is next; a completed row
ticks its step, the closing verification row is the acceptance the person owes, and a box is not a word.

**Review screen keys.** `a` approve (`y`/`Enter` confirms, and the footer names what it will do: plan mode off, the
steps it seeds, the judged checks it names, the goal it sets), `r` refine the whole plan in the inline editor
(`Enter` submits, `Shift+Enter` or `Ctrl+J` inserts a newline and a multi-line paste keeps its lines), `Esc` keep
planning, `x` exit without approving, `n`/`p` jump sections; `Ctrl+C` interrupts and approves nothing. Notes belong
to the browser page: this screen has no note key, no NOTES block and no drafts. There is no browser key: `present`
asks where to review — **Terminal first**, Browser page second — before either surface opens, and remembers the
answer for this plan for the session; leaving plan mode forgets it. A terminal refine sends the typed words as the
direction, with no note or timestamp invented for the ledger.
**Browser review.** Choose **Browser page** at `present`: the plan opens as a page called `plan`, and every later round of it
publishes into that tab. Its row holds four doors, strongest first: `Approve & run` (`a`,
behind its own confirmation), `Refine` (`r`), `Save feedback` (`s`) and `Back to Pi` (`Esc`, which folds into More
on a phone). A door is pending until the server answers; a refused request hands the verbs back and leaves the review standing, and the verbs return with the revision the round asked for while `Back to Pi` stays live. Refine opens a dialog of its own and posts its own answer: the words are the round's `refinement`,
the notes you added are saved with them, and the page parks so Pi rewrites from the direction. While a round is
Pi's the chip says `working · with Pi` and its mark turns, and the next `present` publishes the revision into it without asking;
The footer's `rev ▾` compares with a revision the store kept, and `This revision` puts it back. Press `c` — or `+` beside a
paragraph, or `+ note` in the column — and the card opens under that text: `Note` argues and `Ask` returns words
(a direction is the row's verb, not a note's kind), `Edit` reopens both, and beside the plan the
notes column rides the
plan's own scroll rather than carrying a scrollbar of its own — a note's line is the line of the block it is on —
and under 860 the column is a row under the document, where it scrolls itself. In the composer, its editor, and the
refine dialog, `Enter` is a newline and `Ctrl+Enter` (`⌘+Enter` on a Mac) adds or sends; the buttons do the same, and a
note keeps its lines. A note is written the moment you add it, so
the other surface reads the same plan and a reload restores what you have not sent: the card wears `✎ draft` until
a round promotes it, and `s` is what does; a dot on the Save door marks notes this tab has not filed, and the door says its own outcome when they land — `Save feedback ✓` for a moment, not a sentence in the header. The thread survives the revision that answers it — each note comes back `applied in rev 3`, `declined in rev 3: why` or `answered in
rev 3: words`. The model reads them marked: `[refine · plan]` is a direction to rewrite that far, `[ask]` wants
words on its card, an unmarked line is a note to weigh, and a state a note's kind cannot carry is refused. The
header's second row names the section the reader is in, and `View only` on a shared link. Only that page approves,
cancels, or saves; the tab is the step, so `serve.autoOpen` does not gate it, and a save parks it so the next `present` publishes there. `Save feedback` with an unchanged note list asks for nothing and says `Nothing to save.` rather than parking a round. That publish returns the reader's turn — a round that only writes the plan's ledger does not move its words, so the page waits on the round, not on a revision it already renders. A section jump moves the keyboard with the scroll, `j`/`k` walk the plan's blocks — `n`/`N` only those with notes — and a step moves the keyboard and the reading line with the mark, saying `Block 3 of 12`; the number beside a section's name in the rail is how many blocks it holds, and `Changed` draws what a moved block replaced, struck above it.

**Read-only means:** the record answers one *call*, not one tool, with `allow`, `ask` or `deny`. `allow` runs
the readers (`read`, `grep`, `find`, `ls`, `read_doc`), the trackers, `memory list`, `git`'s ten reading verbs, and
`card list`/`card show`. `ask` puts one dialog in front — `Allow once`, `Allow for this session`, `No` — of a
`git fetch` (it moves remote-tracking refs), a `web_search` or `web_fetch` (a query or request leaves for a
third party), a `board`/`card` write, a `memory` note, and an MCP tool whose `readOnlyHint` sits beside a schema that names
no file — a count like `maxFiles` is not one, and neither is a key a project qualifies that ends on a place
(`projectPath`, `workspaceFolder`, `repoRoot`), while `filePath` and `outputDir` are.
`deny` refuses with the sentence that says why: `write`, `edit`, every shell, `worktree`, `send_wechat`, `git`'s six writing verbs, `card land`, and any verb that runs a command in a tree whatever its class says. A session with no UI answers `No`, so nothing runs unanswered; a turn's answers are its own, and a remembered yes is one entry on the branch, per call. Reads are not confined — the readers reach whatever the process can, as the Limits say — and a worktree's `guard.blockReadEscapes` is where that changes. A delegated agent runs pinned read-only. The mode is one record in a stack, and a second mode can only tighten it. A direct call to a tool the mode removed answers with this refusal rather than `Tool <name> not found`.

## Limits

- Read-only is a guard rail against accidents, not a sandbox — extensions share Pi's permissions.
- A plan holds at most 50 steps and 256 KiB. Steps are the list under `## Steps`, and one spelling reads it.
  A missing or out-of-order section is refused before
  writing, as is a schema-1 promise field (`outcome`, `checks`, `not_doing`, `alternatives`) — one sentence for all
  four — and a body spelling the ledger's opener, naming its line. Every shape fault is named at once, once per fix — a block of
  ten lines is one — and counted, never one per write. `— none:` names its reason, on the sections that take it. A `## Verification`
  claim ending `— run:` ticks itself when that command runs, and names the area's command —
  `bun test extensions/plan/`, not a file's, since a moved case strands it. A card's `verify` is one of those
  claims, named at the present. An empty `## Goal` is refused too: the goal is read from it. The
  board's seat cannot enter plan mode; `/lead drop` first.
- **Two shapes are refused, by name**: a schema-1 promise block and a `schema: 2` ledger, since a signature over a heading cannot mean the same over an id — rewrite with `plan write`.
- The board refuses the model's `plan` `enter` while the session holds no card of its own: claim one first, so
  the plan has a card to record it against. `/plan` and Shift+Tab are the person's doors and are not gated.
- Plan mode has no shell on any platform: `bash` and PowerShell are both refused, and the `git` tool is how the mode reads the repository; read files with `read`, `grep`, `find`, and `ls`. Outside a git repository the `git` tool refuses with one sentence naming those readers rather than a git fatal — there is no history to read. Entering plan mode in a repository with no commit yet or on a detached HEAD adds a tree note naming `git commit` or a branch to check out.
- The browser review needs `serve` and a local browser, and a start it refused says why — serve's own
  reason, or the error a deferred module threw. Below 1180px the sections list folds above the document;
  below 640, three actions become two and a **More** menu.

## Settings

**The store's bound** is `bytefly.json`'s `plan` section: `keep` (the newest 100 per repository) and `maxAgeDays`
(180), both over the plans no card waits on. It counts plans, not bytes: the report names what a sweep cannot
remove, by kind, beside the store's size — the keys, and `enter`, are in the
[reference](../configuration.md#plan--the-stores-bound-and-the-entry-door), and `enabled: false` leaves `s`/`S` the only door.

## Learn more

- [Your first plan](../tutorials/first-plan.md) — the walkthrough.
- [`todo`](../extensions/todo.md) — where the steps land.
- [Security](../security.md) — what the review page's token guards.
