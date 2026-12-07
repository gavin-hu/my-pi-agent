# preview — render real UI options and return one pick

`preview` turns a UI choice into something you can look at and point at: two to four options drawn from the
project's own stylesheet and components, one image each, then the pick re-shot on the route that ships. It is
the only skill in the pack that writes — a harness page and its sheets, both disposable — and it never scores
the design. You choose; it shows.

## What you can do

| What you want | What to do |
|---|---|
| Choose between two or three placements | `/skill:preview 22rem or 28rem lane measure at the narrow floor` |
| Check a screen at the floor, not the default width | `/skill:preview the settings panel at 360px` |
| See a state the page hides behind a click | `/skill:preview the error state of the sync row` |
| Settle a measured value from pixels, not adjectives | `/skill:preview 22, 24 or 28rem` |
| Answer with a markup instead of a letter | answer `opt-2-390-typical: padding 12` |
| Know what a shot proves, and what it cannot | read Reference below |

## Try it

```text
/skill:preview 22rem or 28rem lane measure at the narrow floor
```

The reply is at most twelve lines — the request, each option with its cost and the criterion it meets or
fails, the sheet paths, and one question:

```text
preview — 22rem vs 28rem · sheets: .preview/lane/opt-1.png opt-2.png · 3 widths, 2 states
A  22rem  fits the floor, the strip stays two lines     meets narrow floor; fails long labels
B  28rem  the strip spans, lanes breathe                meets long labels; fails the 1180 picker floor
Which — A, B, or a markup like `opt-2-390-typical: padding 12`?
```

Answer `B`, and one more shot arrives: the pick re-shot from the route that ships, at the narrow floor and the
default width. Then the harness and the sheets go with the round, and the decision goes to the plan or the
commit — never to the sheet directory.

## Reference

**The harness renders, the route proves.** A harness imports the project's own stylesheet, components and
fixtures, because at the moment of a design decision the options usually do not exist in the product yet. The
pick is then re-shot on the route that ships, because a harness cannot prove what ships. A retyped style is
refused: what a person picks from fiction is fiction.

**Four images at most.** One sheet per option, its widths tiled narrowest first, every tile captioned with its
width, state and theme. Beside them a differences table: the criteria you named as rows, the options as
columns, a cell `met` or `fails` with the shot id that shows it.

**The ids are the address.** A shot is `opt-<n>-<width>-<state>-<theme>`, which is why an answer can be a
markup — `opt-2-390-typical: padding 12` names one tile and one change, with no second screenshot to explain
which shot was meant.

**The capture contract.** A round shoots with the project's own browser harness where it has one; where it has
none, the reference the skill carries names what the shooter owes: a ready expression per shot, fonts settled,
`resize` and two rAFs after anything that grows the frame, one device scale, reduced motion, the full page at a
fixed viewport, a manifest line per shot, and one cell shot twice before the matrix is trusted.

**The degrade ladder.** The project's harness, then a headless browser it already depends on, then one URL per
option and your report, then — with no renderer at all — the sentence saying what would have to exist. A mock
is never a rung on that ladder.

**The neighbours.** `design` decides a shape and this takes the capture it names; `plan` sequences the change;
`next` and `board-triage` decide what is worth a round.

## Limits

- It writes: one harness path inside the tree, because the project's resolver needs it there, and the sheets
  outside the change. Both are removed once the pick lands, and `git status` is the proof.
- It is not a design review: no score, no "cleaner", no colour names — the criteria you supplied are the only
  judgement the reply carries.
- It is not a regression baseline: "does this regress" is the project's browser suite.
- It does not decide the shape: with nothing framed yet, that is `design`.
- One option is a demo, not a comparison.
- A page that cannot be rendered is named as impossible, never replaced by a mock.

## Learn more

- [design](./design.md) — the pass that decides a screen and names the capture preview takes.
- [plan](../extensions/plan.md) — the approval the pick's change travels through.
- [Design system](https://github.com/gavin-hu/my-pi-agent/blob/main/lib/surface/tui/README.md#what-a-screen-must-do) — the roles, marks and blocks a screen is built from.
- [next](./next.md) — what to do when no UI choice is on the table yet.
