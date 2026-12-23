# The sheet

One image per option, and the differences table beside it. A sheet is what the person looks at, so it carries no
taste and no measurement it cannot label.

## The image

- One per option, at most four; the cap is the person's attention, not the renderer's budget.
- The option's name and its one-line cost above the tiles.
- Its widths tiled left to right, narrowest first, one rule between tiles, each tile captioned with its width, its
  state and its theme: `390 · typical · light`.
- Full page, at the frame's own width, so a tile shows what the option does at that width and nothing else.

## The differences table

| criterion | A | B |
|---|---|---|
| narrow floor | met · `opt-1-390-typical-light` | fails: the label clips · `opt-2-390-typical-light` |
| empty state | met · `opt-1-390-empty-light` | met · `opt-2-390-empty-light` |

Rows are the criteria the person named, in their words; columns are the options; a cell is `met` or `fails` with the
shot id that shows it. A criterion no shot answers is left out, and the reply says so.

## Ids

An id is `opt-<n>-<width>-<state>-<theme>`, and it is the address a markup uses: `opt-2-390-typical: padding 12`.
Ids are stable inside a round, so a reply points at one tile without a screenshot of its own.

## What a sheet never does

- Carries a taste word — "cleaner", "nicer", "better" — because the criteria are the judgement and the person owns
  them.
- Names a colour, a pixel value or a ratio that is not a label.
- Grows past four images, or hides a width it shot.
- Scores the options in prose: the table answers, the reply asks.
