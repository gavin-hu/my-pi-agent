---
name: design
description: "Decide a feature's design before it is planned: what a person can now do and its states, the constraints that must survive and their authority, two to four placements and their costs, one falsifiable pick, the parts with how each fails and is repaired, the rollout, and the proof. Use when the design is not obvious — a service, a screen, a schema, a flow; it writes one HTML file and opens it."
---

# Design a feature before it is planned

Goal: decide the expensive-to-reverse part of a change and write it down as one document — a strip of three
cells over ten sections — so the person approving it and the person building it read the same decision. It
reads, argues, writes one HTML file, opens it in the browser, and returns the strip with the file's path.

Who does what: `next` and `board-triage` choose what work comes next, this skill decides the design of the
work chosen, `plan` sequences the result and approves it, `refactor` moves structure while behaviour stands
still, and a bug with a known fix is a fix.

## 1. State the claim

One sentence: this change will do Y, given Z. A request that arrives as a solution — "add a cache" — is
already one option; recover the problem behind it first. If the sentence cannot settle the question, ask one
`question` call with two to four labelled options; never run an interview.

Name the tier: **small** (nothing stored, one surface) returns the strip and sections 1, 4, 5, 8 and 9; above it, all ten.

## 2. Read the evidence, and say what you could not

The project's own rules are constraints, not background: its tests, its size and layering bars, its design
system, its schema, its compatibility promises, its audit policy; then the nearest existing shape at
`path:line`, and any parked card or earlier attempt whose stated reason is evidence. Every fact names a
*class* of source and the project supplies the instance; the `Evidence` line names what was read, what was not,
and the revision.

## 3. State the feature, and its states

What a person can now do that they could not, in three to six steps a reader could watch happen; then the
states of it — empty, loading, partial, error, permission-denied, long — and how a person gets out of the ones
that strand them. Three to seven acceptance criteria, each observable and testable, and the non-goals a user
would reasonably expect. Name no component: [`references/feature.md`](./references/feature.md) has the rules.

## 4. List what must remain true

`C1..Cn`, each with an **authority**: `mandated` from outside the repository — a regulation, a contract, an
audit policy; `chosen` when the project enforces it, so name the file or test that says so; `assumed` when
nobody sourced it, and say why. A mandated constraint is never spent by an option, two that disagree name who
decides, and a rule the project does not state is absent rather than imported.

## 5. Place two to four options, and pick one

Each a different *where* — where in the frame, where the code lives, which key, which field, what is stored
and when — never a different amount of effort. One row of `Decision` each, six cells:
[`references/options.md`](./references/options.md) has the schema and the bar. Then the decisive constraint by
id and authority, the option it beat, the margin, and the disconfirming fact with the cheapest test that would
show it — that test is `Proof`'s first row and the work's first step. Anything unsatisfied goes in `Unmet`
with a name who accepted it.

## 6. Break it into parts, and draw what prose would blur

One row per part in `Shape`: its medium, its owner and lifetime, how it fails, how it is repaired, what proves
it. A part that writes state outside the system, or that only a person can correct, owes a repair path; else `—`.
[`references/shape.md`](./references/shape.md) has the media, [`money.md`](./references/money.md) the money
record rules. Then ask, per part, whether a competent builder could misbuild it from its row alone: if yes,
draw it in the medium that carries the answer; if no, the row is the design and the document says which part it
meant — never a sketch to satisfy a name, never a section per kind of thing.

## 7. Bind the rollout, and prove it

`Proof`: the falsifier first, then one row per part, each naming where the proof lives — the suite, the
capture, the run. A proof with no home is a promise. Bind the rollout too: who flips the flag, what cannot be
rolled back, and the signal that turns it off. Then hand the document, and nothing else, to the project's
reviewer, or read it cold: ask the checks of every medium drawn, and for anything a person reads ask the narrow
width, the empty state and the light theme first. Fold each finding, or record its disposition — skip the pass
only when one option survived and nothing is stored.

## 8. Write the document, and open it

Fill [`references/doc.html`](./references/doc.html) — one self-contained file, CSS inline, no script — and
leave the section order alone; [`references/example.html`](./references/example.html) is the worked example.
Fill the sign-off matrix — one row per discipline, a name or why it is not required — and draw a part only
where step 6 earned it. Write `<date>-<slug>.html` beside the plans the host keeps, open that path with the
opener the session has (`open`, `xdg-open`, `start`, else `/open`), and reply with the strip and the path.

## Quality gate

- The strip's three cells — the pick, its cost, its falsifier — name the pick `Decision` chose.
- `The feature` names no component, and every state it lists says what a reader sees.
- Every constraint carries an authority and a source; `assumed` is the only word for one nobody sourced.
- The sign-off matrix names every discipline once — a name, or why it is not required.
- Every option row carries all six cells, and the smallest reversible move is one of them.
- Every constraint is answered by the pick and proved, or named in `Unmet` with who accepted it.
- Every part answers its five obligations — `—` is an answer — and every sketch is labelled with its medium.
- Every red-team finding has a disposition, and `Evidence` names what was not read.
- One file was written and opened, and the reply carries the strip and its path — never a second file, and
  never a write into the project.

## Stop conditions

- The design is obvious and one option survives: say so in three lines and stop; do not manufacture options.
- The change moves structure while behaviour stands still: it is a refactor, not a design.
- A bug with a known fix is a fix; an improvement to something already built is a review.
- A fact nobody knows decides it: the first step measures, and the design waits for the number.
- The design needs an asset recaptured: that is the change that makes it stale, not this pass.
- A second document is asked for: one pass, one file — revise it in place, or run a second pass.
