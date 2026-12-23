# The cell, the medium and the capture contract

A round is worth capturing only if two sides can be compared and a person can read them in one pass.
This reference is the caps and the contract; it names no project.

## The cell — `screen`

| Field | What it fixes | How it goes wrong |
|---|---|---|
| ready expression | what must exist before the capture | a spinner, a lazy chunk, a font swap |
| viewport | the window, in CSS pixels | a suite's default reused for a phone width |
| device scale | one DPR for the round | 2 on a retina box, 1 on the next run |
| theme | the palette the project ships | both themes half-loaded |
| state | empty, typical, long, error | the wide default, hiding the failure |
| seed | clock, data, locale | a date, an id, a random draw |
| source | harness path, route or build, plus commit | a capture nobody can re-take |

## The capture — `text`

| Field | What it fixes | How it goes wrong |
|---|---|---|
| request / command | the exact call or invocation | a hand-edited response |
| fixture / env | the project's own seed and inputs | a different env on each side |
| ordering | sorted keys/lines, or set comparison only where order is not a promise | map iteration order drifting |
| masked fields | named volatile fields, printed on the sheet | masking everything, hiding the change |
| whole output | status + named headers + body, or whole stdout/stderr + exit code | a truncated body, a dropped exit code |
| source | script or fixture path, plus commit(s) | a capture nobody can re-take |

## The caps

- **Pairs / options**: at most 12 pairs for `delta`, two to four options for `choice`. A fifth option
  is the comparison nobody reads.
- **Widths**: the floor the design claims, plus the breakpoints the change touches; at most three.
- **States**: typical and the states the criteria name — empty, long, error only where the change
  touches one; at most three.
- **Themes**: only where the project ships both and the change touches the palette.
- **Sheets**: at most four; one sheet carries its pairs or options tiled and labelled.
- The worst screen case is 3 × 3 = nine pairs per claim, plus `expect`/`choice` cells; a cell that
  cannot differ from another is not shot, and a cell with no caption is not a cell.

## The `screen` contract

Seven rules, and they are the whole of what a shooter owes:

1. Serve the product's own stylesheet and components; never copy a style into the harness.
2. One device scale for every capture in a round.
3. `reduced motion` on, so a transition cannot be caught mid-flight.
4. Wait for `document.fonts.ready`, not for a timer.
5. A ready expression per capture — a selector that exists only once the state is painted.
6. `resize` and two rAFs after anything that grows the frame. An expansion need not fire `resize`, and
   a screenshot is not a measurement: a frame that grew while the layout did not re-measure photographs
   as blank canvas under the footer.
7. The full page at a fixed viewport, then the viewport restored before the next capture.

## The `text` contract

1. Call the project's own fixture/request/command at both commits; never hand-write a response or
   output.
2. Same env, seed and inputs for both sides; name anything that cannot be held fixed.
3. Normalise only what the contract says is not a promise (ordering, timestamp format); print the rule.
4. Mask only volatile fields, by name, and print the mask beside the pair.
5. Capture the whole output: status, named headers and body — or stdout, stderr and exit code.
6. Record the exact request/command and working directory; a reader must be able to re-run it.
7. One run twice compares byte-identical after normalisation; a non-empty diff is the fixture's fault.

## The manifest

One line per capture, in the reply and beside the sheets. `screen` carries its cell fields; `text`
carries its request/command:

```text
id                        claim  medium  source              commits   fixture     cell                          ready
before-card-390-typical   delta  screen  src/preview/x.html  abc..def  fixture.ts  390x844/1/light/typical        .card-row
after-card-390-typical    delta  screen  src/preview/x.html  abc..def  fixture.ts  390x844/1/light/typical        .card-row
before-api-items          delta  text    scripts/api.ts      abc..def  fixture.ts  GET /items 200 json/seed=1     status===200
expect-card-390-typical   expect screen  src/preview/x.html  head      fixture.ts  390x844/1/light/typical        .card-row
```

A recorded baseline (dirty tree or ephemeral data, captured before execution) names the baseline sha
and fixture in the same row; an `expect` row names the head it renders and is labelled an expectation.

## The determinism check

Capture one cell twice in a run on both sides, and the whole matrix once more after a rerun. A
non-empty diff is the seed's or fixture's, not the design's: fix the seed before trusting any
comparison. For `text`, normalise before diffing and compare through rule 7.

## The degrade ladder

1. The project's own harness or fixture tool — its viewport, ready expression, browser or request.
2. A headless browser or runner the project already depends on.
3. No harness but a served surface/endpoint: one URL or command per pair, opened, run and returned by
   the person — label the comparison as theirs.
4. No renderer or fixture at all: say what would have to exist, and stop. A mock is never a rung on
   this ladder.
