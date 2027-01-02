---
name: ui-pick
description: "Settle a UI choice with one pick from real rendered options: render the project's own components and styles in one disposable harness, shoot a capped matrix of widths, states and themes, sheet each option as one image, ask once for a pick or a markup by shot id, then re-shoot the pick on the route that ships. Use when a UI choice has two to four candidate placements, states or themes and a person must choose; not for showing one screen (that is a demo), not for open-ended design exploration, and not for regression (that is the browser suite)."
compatibility: "Pi >= 1.12.0; an HTML surface with a browser or Playwright harness, or a served URL the person can open; terminal/TUI surfaces are out of scope; with no renderer it names what is missing and stops."
---

# Render the options, then let the person pick

Goal: settle a pending UI choice the way only a person can — two to four real options rendered from the project's
own stylesheet and components, one sheet each, then the pick re-shot on the route that ships. The answer is a pick
or a markup addressed by a shot id; taste stays with the person.

`ui-pick` is a decision round, not a preview utility: one choice per round, one disposable harness and its sheets,
no product behaviour and no recorded decision. The decision goes to the plan, the commit or the project's own
record — never to the sheets' directory.

This takes the capture a framed choice asks for. `plan` sequences the change, `review` checks it before landing,
and `next` or `board-triage` (with the team pack) decide what is worth a round.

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
  imports — the project's ignored scratch directory, else `<root>/.ui-pick/`. A route from step 0 needs none.
- Seed everything the page reads: a fixed clock, fixed data, one locale.

## 3. Shoot the cells

- Use the project's own browser harness where it has one. Where it has none, follow the contract in
  [`references/capture.md`](./references/capture.md): a ready expression per shot, fonts settled, `resize` and two
  rAFs after anything that grows the frame, one device scale, reduced motion on, the full page at a fixed viewport.
- Shoot one cell twice and diff it before trusting the matrix; after a seed fix, re-run the whole matrix once more.
  A non-empty diff is the seed's fault, not the design's.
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

- Remove the harness, and the sheets too unless the person asked to keep them. Before cleanup the `git` tool's
  `status` may show the harness and nothing else; after cleanup it is clean, or holds only the sheets the person
  asked to keep.
- The decision goes to the plan, the commit or the project's record — never into the directory the sheets were
  written to.

## Quality gate

- At most four sheets, every label is option · width · state · theme, and every label matches a manifest row.
- Every shot names its source — harness path, route or build — with the commit and the fixture.
- The contract was applied, including `resize` and two rAFs after a growth, one cell shot twice, and the whole
  matrix re-run after a seed fix.
- The criteria in the reply are the ones the person named, and the answer is a pick or a markup.
- The landing shot exists, or one sentence says why it cannot.
- The `git` tool's `status` is clean after cleanup, or holds only the sheets the person asked to keep.

## Stop conditions

- The shape is not chosen yet: ui-pick renders only what the person already framed.
- One option only: show it, call it a demo, and stop.
- No renderer for the surface (no browser, or a terminal/TUI): name what would have to exist, and stop.
- The page needs data or auth that cannot be seeded: the seed is the work's first step, not this round.
- The person cannot receive images: hand one URL per option and ask for a sentence back.
- The ask is "does this regress": that is the project's browser suite, not a ui-pick round.
