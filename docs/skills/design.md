# design — write a change's design before it is planned

`design` is a read-only pass over a change you have already chosen. It returns one document —
five sections, two of them drawn: **Structure** as components and edges, **Visual** as a frame per
state — with two to four real options, the pick, and the fact that would overturn it. It writes
nothing: the document is the reply.

## What you can do

| What you want | What to do |
|---|---|
| Design a screen, a panel, or a command's output | `/skill:design the run screen for the sync command` |
| Decide where a module or a boundary belongs | `/skill:design where the retry loop should live` |
| Design an interaction and the keys it answers | `/skill:design the cancel flow and its keys` |
| Design a tool's or a function's interface | `/skill:design the sync command's JSON output` |
| Design a stored shape, and its migration | `/skill:design what the run record stores` |
| Red-team a plan you are about to approve | ask it to design the plan's weakest decision |

## Try it

```text
/skill:design where the retry loop should live
```

The reply is the document, in order: **Problem** (the question and the forces that decide it),
**Decision** (the options table, the pick, what would overturn it), **Structure** (edges, owners,
failure paths, migration), **Visual** (a frame per state, roles and marks), **Not doing**. Nothing
on disk changes.

## Reference

**Five sections, in one order.** The first two decide, the next two draw, the last bounds. Prose
before a table is one sentence; a section is a table, a sketch, or one line per fact. `Structure`
reads top-down as a graph — trace an edge, argue with an owner — and `Visual` reads as a frame per
state, so the empty case and the narrow width are argued before any code exists.

**It works in any repository, by two rules.** Every fact names the *class* of source it wants —
the instruction file, the design system, the schema, the tests — and the project supplies the
instance. And a rule the project does not state is named as absent rather than imported from
another project's habits. A force with no source is marked `assumed`, and the document shows it.

**The kinds.** `structural`, `visual`, `interaction`, `interface`, `data`, `content`. Most changes
are two of them, and the kinds decide what is asked and what must be drawn.

**The pick.** The decisive force, the option it beat, and the evidence. Then the disconfirming
fact — what would make this wrong — and the cheapest test that would show it, which is the first
step of the work.

**The neighbours.** `next` and `board-triage` choose what work comes next; `design` decides the
design of the work already chosen; `plan` sequences the result and approves it where the project
has one; `refactor` moves structure while behaviour stands still.

**Nothing is saved.** The document is the reply. If the project keeps designs as plans, ADRs or
pages, one line says which of its headings the document follows; saving it is that project's own
act.

## Limits

- It writes nothing — no file, no plan entry, no screenshot — so an unsaved document goes with
  the conversation.
- It is not an implementation plan: it stops where the remaining choices are cheap to reverse.
- A change that moves structure while behaviour stands still is a refactor, not a design; a bug
  with a known fix is a fix.
- A frame drawn in characters is not a rendered screen: the document names the capture or suite
  that will prove it, and claims no more than that.
- A project with no design system gets a design marked `assumed` where its vocabulary is missing,
  not an invented one.

## Learn more

- [Design system](../design-system.md) — this pack's own vocabulary of roles, marks and blocks,
  which a design pass reads rather than restates.
- [`plan`](../extensions/plan.md) — the read-only mode and the plan file a design can become.
- [`next`](./next.md) — what to do next, from this conversation or from the tree.
- [`refactor`](./refactor.md) — the behaviour-preserving change this skill hands over.
