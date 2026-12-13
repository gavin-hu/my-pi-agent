# memory — facts worth remembering between sessions

`memory` keeps short notes the model recalls automatically: a preference, a convention,
a decision and its reason, the state of a thing that will change. A note can name the
**belief** it is the current value of, so a later session supersedes it instead of adding
a second version, and it carries a **kind** that decides how hard recall fights for it.
They live in plain markdown you can read and edit, and they survive `/new`, `/resume`,
and `/tree`.

<img src="../../assets/screens/outlives.png" alt="A note written to survive the session: the `memory → add (project): Prefers bun over npm` block answering `Added to project memory`, under the `worktree list` block naming the trees the turn happened in — the same window a reader opens next week" width="1740" height="931">

- **Two scopes**: global, or this project. One file each.
- **Recall is automatic** — stored notes arrive before each run, without you asking.
- **It is not a second instruction file**: one-liners, not long-form guidance.

## What you can do

| What you want | What to do |
|---|---|
| Make it remember something | say "remember that …" |
| Make a note the current value of one belief | say what it is about: "remember the test command is bun" |
| Stop a fact from going stale silently | a status takes an expiry; ask for one, or let the default rule |
| See what it remembers | `/memory` — the picker in the TUI, the same notes as text everywhere else |
| See only one scope | `Tab`/Shift+Tab in the picker moves between its scope tabs |
| Edit a note | `e`/Enter on it in the picker |
| Add a note by hand | `a` in the picker |
| Forget one note | `d` on it in the picker; the model can also `forget` it |
| Clear a whole scope | `x` in the picker, behind a confirmation that names the count |
| Remove what has expired | `x` on that scope, or `d` on the marked note |
| Fold two notes into one | ask the model to `merge` them, or give them one `key` so the newer wins |
| Move a note to the other scope | delete it and add it there, or edit the file by hand |
| Find where the files are | the Reference below names both |

## Try it

```text
Remember that I run tests with bun.
Remember that bar-margin is at 599 lines; call it a status that expires in a week.
Remember that a landing is a merge, not a rebase — that is a policy.
```

Then start a new session: those notes are in context again, in that order — the policy
first and never droppable, the fact next, the status last and gone once it expires.

## Reference

**The stores.** The global file is `~/.pi/agent/memory.md`. The project store is
`~/.pi/agent/repos/<repo-id>/memory.md`, with the rest of the repository's state, so a
subdirectory, every worktree and a second machine read the same file; it is read and written
only while the project is trusted. Either store is written owner-only (`0600`), because a note
is instruction the next session trusts.

**The record.** One bullet, human text first, machine fields in one trailing comment — the **last**
comment on the line, opened with a field — so a note may quote an opener and keep its `id` and `key`:
`- Run tests with bun <!-- id: a1b2c3 key: test-command kind: fact by: jack @ 2026-11-18T05:12:00.000Z -->`.

- `id` is six hex characters, minted on the first write and never changed: the handle
  `update`, `forget` and `merge` take, so a matched write names six characters instead of a
  paragraph. A line written by an older build or by hand has none until something rewrites it.
- `key` names the belief the note is the **current value** of, one live value per key. An `add`
  whose key is stored replaces it in place and answers with what it replaced, so the pane that
  held the old one learns it moved; without one a note is loose — only a near-duplicate check.
- `kind` is `policy`, `fact` or `status`; absent reads as `fact`. `expires` is an instant,
  written for a `status` from its `ttl` (default `statusTtlDays`).
- `by` and `at` are who asserted it and when. The label is a hint, not a signature: any
  session can claim any name, and the file is yours to edit by hand.

**Naming a note.** `update`, `forget` and `merge` take an `id`, then a `key`, then the exact text
(or the `[jack] text` a listing shows) — `text` is a selector only, so it carries no cap. `add`
writes the note in `note`, whose 500-character ceiling is in the schema: refused before the call.

**Kinds and expiry.** A `policy` is a rule recall must never lose; a `fact` is durable
knowledge; a `status` is a state of the tree that will go stale — an open question, a line
count, a card in flight. A status past its `expires` is left out of recall and marked `expired`
in the picker, where `d` or `x` removes it; nothing live is ever caught by that.

**Recall.** Notes are injected as a `[MEMORY]` context block before each run, grouped by
scope and ordered `policy`, then `fact`, then `status` — policies by belief, facts newest
assertion first, statuses by what expires first. A policy line carries no age; a fact
carries its age (`· 3w`), a status the days it has left (`· expires in 9d`). The policy
block is reserved first and a cap never drops a policy: if policies alone pass the budget the
block says so and names the way out. Past the cap the oldest facts go, and the tail names
them; expired statuses are named separately. One last line names any belief a peer reasserted
since this session loaded, so a pane whose fact moved under it can see that it did — never its own
write, which the session records as it lands it, label or no label.

**The picker.** `/memory` is one command with no arguments: in the TUI it opens a screen that shows
one scope at a time — All, Project, Global — with each note's handle and kind, and outside it
prints the same notes in recall's order, with a last line naming what recall did not carry. Every
act on a note or a store is one key on the row under the cursor — `e`/Enter edits it, `d` forgets
it, `x` clears the store it lives in behind a confirmation — and `a` adds to the scope on screen,
`Tab`/Shift+Tab move the place, `q`/Esc close. Under All a write follows the row under the cursor;
an untrusted project is no tab at all. Nothing is keyed for a second row: a merge is the model's
`merge` or one `key`, and a move is a delete and an add. Notes are re-read from disk every second,
so an external edit lands without a reload key, and an expired status is marked in its row.

**Migration.** A store written before this grammar reads as it always did; ids and fields are
added the next time a line is rewritten, and the header moves to `v2`, by hand, on purpose.

## Limits

- Short facts only: a rule that belongs in `AGENTS.md` or the project's guide stays there,
  reviewed; a copy in memory is the copy that rots.
- The duplicate check folds presentation only — case, runs of whitespace and a trailing
  punctuation mark — so a paraphrase lands as a second fact rather than being refused.
  Naming a `key` is the structural answer; an `add` that near-duplicates a stored note
  answers with the note it matched.
- A note is matched by text when it has no handle, and text is not unique: two notes reading
  the same are removed together by a `forget`.
- A store stops taking new notes at 256 KB. Growth past that is refused, and a write that
  shrinks it always lands — so `forget`, `x` in the picker and a shorter hand edit are the
  way back — while a store that reached the ceiling is still listed, read and injected.
  A note's own ceiling is 500 characters, carried by the schema on the field that writes one, so
  an over-long note is refused before anything is read or written; a `key` is 40.
- Two sessions adding a note at the same instant both land: an `add` appends one line rather
  than rewriting the store. A keyed supersede rewrites that one line, where the last
  assertion wins by design — and the loser reads what it replaced.
- A project's notes are trusted only while that project is; a global note is always read.
  A checkout written by an older build may hold a `.pi/memory.md`, taken across once.
- A store this build did not write — a newer version — is read but never written.
- Notes are markdown on disk, so an edit outside Pi lands on the next read.

## Settings

| Key | Default | What it does |
|---|---|---|
| `inject` | `true` | Recall stored notes before each run; off keeps the notes and stops injecting them. |
| `maxInjectBytes` | `8192` | Largest injected body, in UTF-8 bytes (512–32768). Facts and statuses yield to it; policies do not. |
| `statusTtlDays` | `30` | Days a `status` is recalled without a fresh assertion (1–365). |

They live in the `memory` section of `bytefly.json`
([configuration](../configuration.md#memory--durable-notes)). To switch the
extension off, toggle `memory` in `/bytefly`; the files stay on disk.

## Learn more

- [Install](../install.md) — where the agent directory lives.
- [`plan`](../extensions/plan.md) — a plan whose steps become your task list.
