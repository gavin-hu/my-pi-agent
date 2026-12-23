# The sheet

One sheet carries the round's evidence, so it carries no taste and no measurement it cannot label.

## Common

- At most four sheets. A sheet names its claim (`choice` / `expect` / `delta`), its medium and every
  capture id.
- A pair is `before-<cell>` beside `after-<cell>`, one caption for the pair. An option is one labelled
  image or block.
- Ids are the address: `before-card-390-typical`, `after-card-390-typical`,
  `opt-2-390-typical`. A reply or verdict points at one id without a second screenshot.

## Delta pair — `screen`

- Left: `before-<cell>`; right: `after-<cell>`; one caption `width · state · theme`.
- Full page, at the cell's width, so a pair shows what the change does at that width and nothing else.
- Header: `DELTA` and `base..head` commits, the fixture and the captured commit pair.

## Choice — `screen`

- One sheet per option, at most four; the option's name and one-line cost above the tiles.
- Its widths tiled left to right, narrowest first, one rule between tiles, each tile captioned
  `width · state · theme`.
- Header: `CHOICE`, the criteria in the person's words, no taste words.

## Text pair

- Before block and after block side by side, or one unified diff with removed/added ranges; the caption
  names the request/command, status and cell.
- Long lines wrap; only an explicitly marked elision may shorten a body, never an unmarked truncation.
- Masked volatile fields are printed beside the pair; ordering and normalisation rules are named.
- Header: `DELTA` with `base..head`, or `EXPECTATION — harness, not shipped` for an intended output.

## Expect sheet

- `现状` on the left, the intended shape or output on the right, one caption for the pair.
- Header says `EXPECTATION — harness, not shipped` and names the base sha, fixture and head rendered.
- The person's confirmation goes on the plan with the table and ids; the sheet is never called proof.

## The tables

Delta verdict — one row per locked criterion, in the person's/plan's words:

| criterion | class | expected | observed | verdict | capture id |
|---|---|---|---|---|---|
| narrow floor | changes | two-line strip | two-line strip | matches | `before-…` / `after-…` |
| empty state copy | stands | unchanged | unchanged | matches | `before-…` / `after-…` |

Every row says `matches`, `differs` or unanswered with the id that shows it. Any changed region or
line outside the rows is listed under **unexpected**, with its id. A pixel or line diff locates change;
it never fills a verdict.

Expect confirmation:

| criterion | class | expected | capture id | confirmed |
|---|---|---|---|---|
| strip height | changes | 2 lines at 390 | `expect-strip-390-typical` | yes / no |

Choice differences:

| criterion | A | B |
|---|---|---|
| narrow floor | met · `opt-1-390-typical` | fails: label clips · `opt-2-390-typical` |

Rows are the criteria the person named; a criterion no capture answers is left out, and the reply says
so.

## What a sheet never does

- Carries a taste word — "cleaner", "nicer", "better" — because the criteria are the judgement.
- Names a colour, a pixel value or a ratio that is not a label.
- Grows past four sheets, hides a width or a commit, or presents an `expect` sheet as proof.
- Truncates a text body without marking it, or masks a field without printing the mask.
- Scores the options or the delta in prose: the table answers, the reply asks.
