---
name: design
description: "Decide a change's design before it is planned: the constraints that must survive and their authority, two to four placements and their costs, one falsifiable pick, the parts it will be built from with how each fails and is proved, and a sketch only where prose would blur the shape. Use when the design is not obvious — a service, a screen, a schema, a flow; read-only, writes nothing."
---

# Design a change before it is planned

Goal: decide the expensive-to-reverse part of a change and write it down as one document — a strip of three
cells over five sections, drawn or not — so the person approving it and the person building it read the same
decision. It is a thinking pass: it reads, argues, and returns markdown in the reply. It writes nothing, and
saving it is the person's own act.

Who does what: `next` and `board-triage` choose what work comes next, this skill decides the design of the
work chosen, `plan` sequences the result and approves it, `refactor` moves structure while behaviour stands
still, and a bug with a known fix is a fix.

## 1. State the claim

One sentence: this change will do Y, given Z. A request that arrives as a solution — "add a cache" — is
already one option; recover the problem behind it first. If the sentence cannot settle the question, ask one
`question` call with two to four labelled options; never run an interview.

## 2. Read the evidence, and say what you could not

The project's own rules are constraints, not background: its tests, its size and layering bars, its design
system, its schema, its compatibility promises, its audit policy; then the nearest existing shape at
`path:line`, and any parked card or earlier attempt whose stated reason is evidence. Every fact names a
*class* of source and the project supplies the instance; the `Evidence` line names what was read, what was
not, and the revision.

## 3. List what must remain true

`C1..Cn`, each with an **authority**: `mandated` from outside the repository — a regulation, a contract, an
audit policy; `chosen` when the project enforces it, so name the file or test that says so; `assumed` when
nobody sourced it, and say why. A mandated constraint is never spent by an option, two that disagree name who
decides, and a rule the project does not state is absent rather than imported.

## 4. Sketch two to four placements

Each a different *where* — where in the frame, where the code lives, which key, which field, what is stored
and when — never a different amount of effort. One row of `Decision` each, six cells:
[`references/options.md`](./references/options.md) has the schema and the bar.

## 5. Pick one, and what would overturn it

The decisive constraint by id and authority, the option it beat, and the evidence for the margin. Then the
disconfirming fact and the cheapest test that would show it — that test is `Proof`'s first row and the work's
first step. Anything unsatisfied goes in `Unmet` with a name who accepted it.

## 6. Break it into parts

One row per part in `Shape`: its medium, its owner and lifetime, how it fails, how it is repaired, what proves
it. A part that writes state outside the system, or that only a person can correct, owes a repair path; else `—`.
[`references/shape.md`](./references/shape.md) has the media, [`money.md`](./references/money.md) the money record rules.

## 7. Draw what prose would blur

For each part ask whether a competent builder could misbuild it from its row alone. If yes, draw it in the
medium that carries the answer; if no, the row is the design and the document says which part it meant. Never
a sketch to satisfy a name, and never a section per kind of thing.

## 8. Prove it

`Proof`: the falsifier first, then one row per part, each naming where the proof lives — the suite, the
capture, the run. A proof with no home is a promise.

## 9. Red team once

Hand the document and its constraints to the project's reviewer if it has one, else read it cold after a
break, with nothing else attached. Ask the checks of every medium drawn; for anything a person reads ask the
narrow width, the empty state and the light theme first, because the wide default hides them. Fold each
finding, or record its disposition and why. Skip it only when one option survived and nothing is stored.

## 10. Return the document

The whole markdown, as the reply, on the skeleton in [`references/doc.md`](./references/doc.md); its worked
example sits beside it in [`references/example.md`](./references/example.md). If the project has its own plan,
ADR or page template, add one line naming which of its headings this follows and use its words. Say the
document is unsaved and name the project's own way to keep it; then stop.

## Quality gate

- The strip's three cells — the pick, its cost, its falsifier — name the pick `Decision` chose.
- Every constraint carries an authority and a source; `assumed` is the only word for one nobody sourced.
- Every option row carries all six cells, and the smallest reversible move is one of them.
- Every constraint is answered by the pick and proved, or named in `Unmet` with who accepted it.
- Every part answers its five obligations — `—` is an answer — every medium drawn has its checks met, and every
  sketch is fenced `text` and labelled with its medium.
- Every red-team finding has a disposition, or the absence of the pass is stated; the `Evidence` line is dated
  and names what was not read.
- Nothing was written: no file, no plan, no store.

## Stop conditions

- The design is obvious and one option survives: say so in three lines and stop; do not manufacture options.
- The change moves structure while behaviour stands still: it is a refactor, not a design.
- It is a bug with a known fix: it is a fix.
- It is already built and the question is how to improve it: it is a review.
- A fact nobody knows decides it: the first step measures, and the design waits for the number.
- The design needs an asset recaptured: that is the change that makes it stale, not this pass.
- Someone asks for the document to be saved: that is the project's way and their call, not a write here.
