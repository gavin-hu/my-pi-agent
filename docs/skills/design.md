# design — write a change's design before it is planned

`design` is a read-only pass over a change you have already chosen. It returns one document: a strip of
three cells — the pick, what it costs, what would overturn it — over `Problem`, `Decision`, `Shape`, `Proof`
and `Not doing`. `Shape` is a row per **part** of the change, each with its medium, owner and lifetime, how it
fails, how it is repaired and what proves it, plus a sketch only where prose would blur the shape. It writes
nothing: the document is the reply.

## What you can do

| What you want | What to do |
|---|---|
| Design a screen, a panel, or a command's output | `/skill:design the run screen for the sync command` |
| Decide where a module or a boundary belongs | `/skill:design where the retry loop should live` |
| Design a flow and the keys it answers | `/skill:design the cancel flow and its keys` |
| Design a tool's or a function's interface | `/skill:design the sync command's JSON output` |
| Design a stored shape, and its migration | `/skill:design what the run record stores` |
| Design a money movement and its repair path | `/skill:design taking a payment once per order` |
| Red-team a plan you are about to approve | ask it to design the plan's weakest decision |

## Try it

```text
/skill:design where the retry loop should live
```

The reply is the document, in order: the strip, `Problem` (the question, and `C1..Cn` with the **authority**
behind each — `mandated` from outside the repository, `chosen` by it, `assumed` when nobody sourced it),
`Decision` (two to four placements answering those ids, the pick, what would overturn it, `Unmet`, and the
red team's dispositions), `Shape` (the parts, their five obligations, and the sketches that were earned),
`Proof` (the falsifier first, then one row per part) and `Not doing`. Nothing on disk changes.

## Reference

**One question replaces a classification.** The pass never asks which kind of design this is. Per part it
asks *would a competent builder misbuild this from its row alone?* — and if so, draws it in the medium that
carries the answer: a **component graph**, a **sequence** of an operation's hops and its transaction
boundary, a **frame** per state, an **action table** for who may act, a **protocol delta** for what a caller
passes, a **record** for what survives a restart, or a **page outline** for prose. If not, the row is the
design, and the document says which part it meant.

**No architecture is prescribed.** Layered is one design way among several. Each way is a constraint the
project already holds, and it changes which media a design leans on — never which sections exist:

| Design way | Its binding constraint | The media it leans on | The proof it usually owes |
|---|---|---|---|
| layered | inward edges only | graph, sequence, delta | the import-rule test |
| ports and adapters | the core depends on abstractions | graph at the seam, delta per port | the port's contract test |
| event-driven | at-least-once, order per key, late consistency | sequence per handler, record, delta | replay, duplicates, ordering |
| batch or pipeline | idempotent steps, resumability | sequence per run, record | a rerun that equals a fresh run |
| plugin surface | no core knowledge of any plugin | delta, graph | the contract suite across two versions |
| screen-first | the frame carries the meaning | frame, action table | the states table, a capture at the floor |

**The pick is falsifiable and the coverage is named.** The strip repeats the pick so a reader decides in one
screen; `Overturned if` names the fact that would make it wrong and the cheapest test that would show it,
which is `Proof`'s first row and the first step of the work. Anything the pick does not satisfy is `Unmet`,
with a name or a role who accepted it. A mandated constraint is never spent by an option.

**Money, audit, repair.** A part that moves money, or leaves an outside party holding state only it can
correct, owes a repair path: the reversal, the suspense account, the reconciliation that pairs it. A record
of money is minor units and a currency, append-only, with `effectiveAt` beside `recordedAt`, and a backfill
reconciled by total rather than by row count.

**The worked example.** One finance change, filled end to end — PCI scope, a double-entry posting, a suspense
account, a seven-year audit record and no frame — is the shipped example a design pass copies from. Read it
when a cell is not obvious; the template itself is one screen. It sits outside the drafting budget on
purpose, so it may run as long as the document needs while what a pass reads before drafting stays short.

**The neighbours.** `next` and `board-triage` choose what work comes next; `design` decides the design of the
work already chosen; `plan` sequences the result and approves it where the project has one; `refactor` moves
structure while behaviour stands still.

**Nothing is saved.** The document is the reply. If the project keeps designs as plans, ADRs or pages, one
line says which of its headings the document follows; saving it is that project's own act.

## Limits

- It writes nothing — no file, no plan entry, no screenshot — so an unsaved document goes with the
  conversation.
- It is not an implementation plan: it stops where the remaining choices are cheap to reverse.
- A change that moves structure while behaviour stands still is a refactor, not a design; a bug with a known
  fix is a fix.
- A frame drawn in characters is not a rendered screen: the document names the capture or suite that will
  prove it, and claims no more than that.
- A project with no design system gets a design marked `assumed` where its vocabulary is missing, not an
  invented one.
- The pass designs a change, or a layering when that is the change; it does not draw a system map for no
  change.

## Learn more

- [Design system](https://github.com/gavin-hu/my-pi-agent/blob/main/lib/surface/tui/README.md#what-a-screen-must-do) — this pack's own vocabulary of roles, marks and blocks, which a
  design pass reads rather than restates.
- [`plan`](../extensions/plan.md) — the read-only mode and the plan file a design can become.
- [`next`](./next.md) — what to do next, from this conversation or from the tree.
- [`refactor`](./refactor.md) — the behaviour-preserving change this skill hands over.
