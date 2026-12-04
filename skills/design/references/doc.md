# The design document

Five sections, in this order. The first two decide, the next two draw, the last bounds. Prose
before a table is one sentence; a section is a table, a sketch, or one line per fact.

Read top-down, `Structure` is a graph: trace an edge, argue with an owner, see what is deleted.
Read across, `Visual` is a frame per state: argue with the empty case and the narrow width before
a line of code exists. If the project has its own plan, ADR or style template, its headings are
used instead, and one line at the top says which it followed.

````markdown
# Design — <the change, one line>

## Problem
<What is true today, and what is wrong with it.>

**Question.** How should <X> <do Y>, given <Z>?

**Must hold.** <The forces that decide the design, each with its source: compatibility, stored
state and its lifetime, the always-on cost, the bars, the failure modes, the budget. A force with
no source says `assumed`.>

## Decision
| Option | In one line | Cost, and what it forecloses | Effort |
|---|---|---|---|
| A | one call per file | no shared retry | S |
| B | a run record | one stored shape | M |
| C | wait; extend nothing | the complaint stays this release | — |

**Chosen: B, over A**, because <the decisive force> — <the evidence for it>.
**Overturned by:** <the fact that, if true, makes B wrong>, shown by <the cheapest test>. That
test is the work's first step.
**Risks accepted:** <the red team's finding, and why it was overruled>.

## Structure
```text
cli ─▶ sync ─▶ fetch ─▶ store
        │                 │
        └──▶ progress ◀───┘    rows printed, never stored
```
- **Owns:** `sync/run.ts` the run (process lifetime) · `sync/store.ts` the last completed run
  (on disk).
- **On failure:** a fetch fails → its row goes bad, the run continues, exit 1; a store write fails
  → the run is retried, never half-written.
- **Deleted, migrated:** the per-file loop goes; an old store gains one record, and is not
  rewritten.
- **Preserved:** <the project's invariant, named>.

## Visual
```text
──────────────────────────────────
 sync — 3 of 9 files
──────────────────────────────────
  ✓ src/a.ts               done
  ▸ src/b.ts          running
  ◌ src/c.ts          pending
──────────────────────────────────
 j/k scroll · Enter open · Esc cancel
──────────────────────────────────
```
- **States:** empty → one label row · error → the row in the error role, the hint gains retry ·
  narrow (40) → the count drops, long paths lose to `…`, `Esc` stays · light → the roles swap.
- **Roles and marks:** title `title`, failed `bad`, running `▸`. Nothing is encoded by colour
  alone.
- **Width:** 40 columns is the floor, and the cells give way in the order above.
- **Proof:** the view suite's states table, and a capture at 80 and at 40.

## Not doing
- A — revisit if the retry loop stays.
- C — not this release.
````

## The conventions

- **A sketch is fenced `text`**, so it renders in any reader: characters for a layout, one line
  per edge with `─▶` for a call and `◀` for a callback, `└` `├` for a fork. Nothing wider than
  the columns the surface promises.
- **One row per component, state or option.** A prose paragraph inside a section means the table
  is hiding a decision.
- **A cell names a role, a mark or a path — never a colour, a pixel or a size in the abstract.**
  `bad` is a role; `#e5484d` is a different project's decision.
- **The example above is deliberately small.** A real document has the same sections and more
  rows, never more sections.

## The three failures this catches

- A force with no source: the design rests on a habit, and the reader cannot tell which project
  chose it.
- An option with no cost: the pick has no argument, so any objection reopens the decision.
- A state with no sketch: the frame is right only in the case the author happened to imagine.

## Handing it on

If the project keeps designs as plans, ADRs or pages, the same five sections map onto them —
`Problem` to a plan's context, `Decision` to its considered options, `Structure` and `Visual` to
its design and visual sections, `Not doing` to its non-goals. Say which mapping you used; if
saving it is a write in that project, it is that project's gate's to run, not this skill's.
