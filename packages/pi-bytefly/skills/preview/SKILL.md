---
name: preview
description: "Preview a UI choice from real rendered options: render the project's own components and styles in one harness, shoot a capped matrix of widths, states and themes, sheet each option as one image, and return one pick or a markup by shot id, then the pick re-shot on the route that ships. Use when choosing between placements or showing a screen; writes one disposable harness and its sheets."
compatibility: "A browser or Playwright harness for the rendered shots, or a URL the person can open; with no renderer it names what is missing and stops."
---

# Render the options, then let the person pick

Goal: turn a UI choice into a pick a person can point at — two to four real options rendered from the project's
own stylesheet and components, one image each, then the pick re-shot on the route that ships. The answer is a
letter or a markup addressed by a shot id; taste stays with the person.

It writes, unlike the audit skills: one harness page for the round and its sheets, both disposable. It writes no
product behaviour and records no decision — that goes to the plan, the commit or the project's own record.

This takes the capture a framed shape asks for. `plan` sequences the change,
`refactor` moves structure while behaviour stands still, and `next` or `board-triage` (with the team pack) decide what is worth a round.

## 0. Look for an option that already exists

A route, a flag or a component gallery is shot there, and step 2 is skipped. This is the only step that can delete
a file a round would otherwise have written.

## 1. Frame the choice

- Two to four options, each one sentence and one named cost. A single option is a demo, not a choice.
- The criteria by name, in the person's words — `narrow floor`, `empty state`, `keyboard reach` — never numbers.
- A request that names no options gets one `question` call with two to four labelled options, never an interview.
- The matrix the round fills is capped in [`references/capture.md`](./references/capture.md).

## 2. Render from the product's assets

- A harness imports the product's own stylesheet, components and fixtures. A retyped style is refused: it previews
  fiction, and what a person picks from fiction is fiction too.
- It sits at one named path inside the tree, because that is the only place the project's resolver finds its
  imports — the project's ignored scratch directory, else `<root>/.preview/`. A route from step 0 needs none.
- Seed everything the page reads: a fixed clock, fixed data, one locale.

## 3. Shoot the cells

- Use the project's own browser harness where it has one. Where it has none, follow the contract in
  [`references/capture.md`](./references/capture.md): a ready expression per shot, fonts settled, `resize` and two
  rAFs after anything that grows the frame, one device scale, reduced motion on, the full page at a fixed viewport.
- Shoot one cell twice and diff it before trusting the matrix. A non-empty diff is the seed's fault, not the
  design's.
- Name each shot for its cell and record it in the manifest.
- No browser: hand one URL per option, open it, and let the person report. No renderer at all: say so and stop — a
  mock is never a capture.

## 4. Sheet it, four images at most

One image per option, its widths tiled narrowest first and every tile labelled. With the differences table, that is
the whole comparison — the layout and its rules are in [`references/sheet.md`](./references/sheet.md).

## 5. Ask once

The reply is at most twelve lines: the request in one line, each option with its cost and the criterion it meets or
fails, the sheet paths, and the manifest. Then one `question` call — `A`, `B`, or a markup like
`opt-2-390-typical: padding 12`. The id is what makes a markup addressable, so no second screenshot is needed to say
which shot was meant.

## 6. Prove the pick on the route that ships

Re-shoot the pick from the served route at the commit that would land it, at the narrow floor and the default width.
A harness cannot prove what ships; this shot can. Where the option must ship behind a flag to be reachable, name the
flag on the card and remove it before the change lands.

## 7. Clean, and hand the decision on

- Remove the harness, and the sheets too unless the person asked to keep them. The `git` tool's `status` touching more than the
  harness is the defect.
- The decision goes to the plan, the commit or the project's record — never into the directory the sheets were
  written to.

## Quality gate

- At most four sheets, every label is option · width · state · theme, and every label matches a manifest row.
- Every shot names its source — harness path, route or build — with the commit and the fixture.
- The contract was applied, including `resize` and two rAFs after a growth, and one cell was shot twice.
- The criteria in the reply are the ones the person named, and the answer is a pick or a markup.
- The landing shot exists, or one sentence says why it cannot.
- The `git` tool's `status` after the round touches the harness and nothing else.

## Stop conditions

- The shape is not chosen yet: preview renders only what the person already framed.
- One option only: show it, call it a demo, and stop.
- No renderer at all: name what would have to exist, and stop.
- The page needs data or auth that cannot be seeded: the seed is the work's first step, not this round.
- The person cannot receive images: hand one URL per option and ask for a sentence back.
- The ask is "does this regress": that is the project's browser suite, not a preview.
