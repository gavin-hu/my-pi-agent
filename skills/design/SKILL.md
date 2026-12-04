---
name: design
description: "Decide a change's design before it is planned: the question, the forces that decide it, two to four options with their costs, one recommendation and what would overturn it, and the design drawn — structure as components and edges, visual as a frame per state. Use when the design is not obvious (a screen, a boundary, a schema) or when asked to design before building; read-only, it writes nothing."
---

# Design a change before it is planned

Goal: decide the expensive-to-reverse part of a change and write it down as one document — five
sections, two of them drawn — so the person approving it and the person building it read the same
decision. It is a thinking pass: it reads, argues, and returns markdown in the reply. It writes
nothing — no file, no plan, no capture — and saving it is a separate act by whoever wants it kept.

Who does what: `next` and `board-triage` choose what work comes next, this skill decides the
design of the work already chosen, `plan` sequences the result and is the gate that approves it,
`refactor` moves structure while behaviour stands still, and a bug with a known fix is a fix. The
project's own instructions win over anything here.

Two rules make this work in any repository. Every fact names the *class* of source it wants — the
instruction file, the design system, the schema, the tests — and the project supplies the
instance. And a rule the project does not state is named as absent, never imported from another
project's habits.

## 1. State the question

One sentence: how should X do Y, given Z? A request that arrives as a solution — "add a cache",
"put it in a modal" — is already one option; recover the problem behind it first. If the sentence
cannot settle the question, ask one `question` call with two to four labelled options; never run
an interview.

## 2. Classify the subject

Which kinds is this design made of: structural, visual, interaction, interface, data, content.
Most changes are two of them, and the kinds decide what the next steps ask and what the document
must draw. [`references/kinds.md`](./references/kinds.md) has one row per kind.

## 3. Read the vocabulary, then the tree

The project's own rules are forces, not background: its check command, its size and layering
bars, its design system's roles and marks, its documentation rules, its compatibility promises.
Read them before drawing anything.

Then the nearest existing shape, at `path:line`: the screen or module that already solves this
class of problem, the sibling surface, the pattern the code repeats, and any parked card, issue
or earlier attempt whose reason is evidence. Name what you could not read.

## 4. List the forces

For each kind, the forces that decide the design: compatibility, stored state and its lifetime,
the always-on cost, the bars plus contrast and width rules, the failure modes the change must not
create, and the budget. A force with no source in the project is marked `assumed`, and the
document says so. These belong in `Problem`, beside the question they constrain.

## 5. Sketch two to four options

An option is a different *placement* of the decision in its kind's axis — where in the frame,
where the code lives, which key, which field, what is stored and when — never a different amount
of effort. Each carries its mechanism in one line, the forces it favours, its cost (what it makes
harder or forecloses), what it deletes, its blast radius, its effort in S, M or L, and its
failure mode.

The smallest reversible move — extend what exists, or wait — is always one of them, priced like
the others. An option nobody would pick is a straw man: cut it rather than listing it.
[`references/options.md`](./references/options.md) has the axes and the bar.

## 6. Pick one, and what would overturn it

Name the decisive force, the option it beat, and the evidence for both. Then the disconfirming
fact — the thing that, if true, makes this wrong — and the cheapest test that would show it. That
test is the first step of the work, so the build starts after the risk, not after the easy part.

## 7. Draw the two halves

`Structure`, then `Visual`, on the skeleton in [`references/doc.md`](./references/doc.md). Draw
both when the change has both; a design that draws neither is a plan with opinions. Stop where
the remaining choices are cheap to reverse: those belong to the work, not to the design.

## 8. Red team once

Hand the document and the forces to the project's reviewer subagent if it has one — else read it
cold after a break — with nothing else attached. Fold each finding in, or keep it as one line
under `Risks accepted` with the reason it was overruled. For the visual half, ask the narrow
width, the empty state and the light theme first, because the wide default hides them. Skip the
pass only when one option survived and nothing is stored — and say so.

## 9. Return the document

The whole markdown, as the reply. If the project has its own plan, ADR or style template, add one
line naming which of its headings this follows and use its words. Say in one line that the
document is unsaved and name the project's own way to keep it; then stop.

## Quality gate

- Every force has a source, or is marked `assumed`.
- Every option carries a cost, a blast radius, an effort and a failure mode.
- The pick names its decisive force and its disconfirming evidence, and that test is step one.
- `Structure` draws its edges and names each piece of state's owner and lifetime.
- `Visual` has one sketch per state, and names roles and marks rather than colours.
- The proof — the suite or capture that shows the design is right — is named.
- The project's own words are used where it has them, and none are invented where it does not.
- The red-team pass happened, or its absence is stated.
- Nothing was written: no file, no plan, no store.

## Stop conditions

- The design is obvious and one option survives: say so in three lines and stop; do not
  manufacture alternatives.
- The change moves structure while behaviour stands still: it is a refactor, not a design.
- It is a bug with a known fix: it is a fix.
- It is already built and the question is how to improve it: it is a review.
- A fact nobody knows decides it: the first step measures, and the design waits for the number.
- The design needs an asset recaptured: that is the change that makes it stale, not this pass.
- Someone asks for the document to be saved: that is the project's way and their call, not a write
  this skill makes.
