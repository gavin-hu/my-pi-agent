# The cell, the matrix and the shooter

A matrix is worth shooting only if two of its cells can be compared and a person can read them in one pass. This
reference is the caps and the contract; it names no project.

## The cell

| Field | What it fixes | How it goes wrong |
|---|---|---|
| ready expression | what must exist before the shot | a spinner, a lazy chunk, a font swap |
| viewport | the window, in CSS pixels | a suite's default reused for a phone width |
| device scale | one DPR for the round | 2 on a retina box, 1 on the next run |
| theme | the palette the project ships | both themes half-loaded |
| state | empty, typical, long, error | the wide default, hiding the failure |
| seed | clock, data, locale | a date, an id, a random draw |
| source | harness path, route or build, plus commit | a shot nobody can re-take |

## The caps

- **Options**: two to four. A fifth is the comparison nobody reads.
- **Widths**: the floor the design claims, plus the breakpoints the change touches; at most three.
- **States**: empty, typical and long — plus error only where the change touches one.
- **Themes**: only where the project ships both and the change touches the palette.
- The worst case is 4 × 3 × 3 = 36 cells, and they land as tiles inside at most four sheets, one per option.
- A cell that cannot differ from another is not shot, and a cell with no caption is not a cell.

## The shooter contract

Seven rules, and they are the whole of what a shooter owes:

1. Serve the product's own stylesheet and components; never copy a style into the harness.
2. One device scale for every shot in a round.
3. `reduced motion` on, so a transition cannot be caught mid-flight.
4. Wait for `document.fonts.ready`, not for a timer.
5. A ready expression per shot — a selector that exists only once the state is painted.
6. `resize` and two rAFs after anything that grows the frame. An expansion need not fire `resize`, and a
   screenshot is not a measurement: a frame that grew while the layout did not re-measure photographs as blank
   canvas under the footer.
7. The full page at a fixed viewport, then the viewport restored before the next shot.

## The manifest

One line per shot, in the reply and beside the images:

```text
id                        source                commit  fixture     viewport  scale  theme  state    ready
opt-1-390-typical-light   src/preview/x.html    <sha>   fixture.ts  390x844   1      light  typical  .card-row
```

## The determinism check

Shoot one cell twice in a run, and the whole matrix once more after a rerun. A non-empty diff is the seed's, not the
design's: fix the seed before trusting any comparison.

## The degrade ladder

1. The project's own browser harness — its viewport, its ready expression, its browser.
2. A headless browser the project already depends on.
3. No browser but a server: one URL per option, opened, and the person's report is the comparison — label it as
   theirs.
4. No renderer at all: say what would have to exist, and stop. A mock is never a rung on this ladder.
