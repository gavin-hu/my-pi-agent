# lib/web — how a page looks

The tokens, the reset and the device answers, the app shell, the `bf-*` components and the sheet
that lays them down: the look, and nothing that assembles it. The served pages draw with it — the plan review
([`../../extensions/plan/web/web-page.ts`](../../../extensions/plan/web/web-page.ts)),
file browse ([`packages/pi-bytefly-code/extensions/codebase/view/browse/styles.ts`](../../../../../packages/pi-bytefly-code/extensions/codebase/view/browse/styles.ts))
and the code review ([`packages/pi-bytefly-code/extensions/codebase/view/review/styles.ts`](../../../../../packages/pi-bytefly-code/extensions/codebase/view/review/styles.ts))
— and the three directories beside this one answer the other three questions: [`../page/`](../page/)
assembles a document, [`../stream/`](../stream/) keeps it current, and [`../markdown/`](../../base/markdown/)
reads what it says. The module-by-module inventory is the `web/` row of
[`../README.md`](../../README.md); this file is the conventions those modules exist to make easy.

Both pages serve a same-origin document through the shared HTTP layer
([`../http/index.ts`](../http/index.ts)) under one CSP. The kit is the one policy
for how that document looks and moves — a second palette, focus ring, or dialog
is the bug this directory prevents.

## Compose the layers in order

A page calls `pageSheet(own)` ([`sheet.ts`](./sheet.ts)) and passes only its own rules: the
function states `@layer tokens, reset, shell, components, page` and puts each block in its layer —
`WEB_THEME_CSS` under `tokens`, `WEB_RESET_CSS` and `WEB_MEDIA_CSS` under `reset`, `WEB_SHELL_CSS`,
`WEB_COMPONENTS_CSS`, then the page's sheet under `page`. The order is the contract — a page
overrides a kit class at equal specificity, which only a later layer can — and it is
written once, so a sixth layer is one edit. A layer is also where a rule moves without changing
precedence.

One rule is served **outside** the layers: `[hidden]` ([`reset.ts`](./reset.ts), emitted by the
sheet). An important declaration in a layer beats an unlayered one, and beats every normal
declaration — an inline `style.display` included — which is what hiding needs; kept unlayered, it
still loses to a page's printed un-hide, which is an important rule in the page layer. Inside the
reset layer it would have won that, and a printed review would hide the blocks it means to show.

Each block appears **once**: a repeated block still renders, so only a count catches it, and every
page suite counts its own stylesheet (`pages.test.ts`, `web.test.ts`). A page rule is namespaced
(`review-*`, `browse-*`) and overrides a kit class rather than re-declaring it.

## Color is a role

`WEB_THEME_TOKENS` is the terminal's palette, per appearance, derived in `tokens.ts` from
`themes/bytefly-dark.json` and `bytefly-light.json`: a page and the terminal are one product, so a
TUI theme change restyles both. What a page states for itself is what a glyph grid cannot — see the
derivations below. The *shape* of the contract is what the kit keeps: one token name, one value per
appearance, and every component reading `var(--token)`.

A surface that cannot import TypeScript carries a **copy** of that palette, and a test holds it to
the owner: the documentation site ([`docs/assets/css/site.css`](../../../../../docs/assets/css/site.css),
`test/theme.test.ts`) and the posting cards
([`assets/cards/cards.css`](../../../../../assets/cards/cards.css), `scripts/cards.test.ts`), where Pages
serves the stylesheet as written and a poster opens from `file://`. The tool blocks keep the
terminal's theme, because their frames are the terminal.

**Two registries, and only one of them carries meaning.** Five roles are semantic — `--accent`
(identity), `--accent-alt` (the mark, and nothing else), `--success`, `--warn`, `--danger` — and a law in
[`test/gates/rules/palette-distinctness.ts`](../../../../../test/gates/rules/palette-distinctness.ts) holds
every pair apart in both appearances: ≥10° of hue or ≥1.5:1 of luminance, ≥8 in OKLab×100 after a
deuteranope or protanope projection unless the pair is in the law's `MARKED` table with the glyph that
separates it, and never a status ink as a background without its own `--on-accent` ink or `--tick`
glyph. The syntax inks (`--tok-*`: keyword, string, number) are a second registry and carry no meaning —
a token is a token, so a colour a reader cannot name costs nothing there. The mark is the first
registry's special case: it is the fly on the byte, a violet that is never body text, never a status,
never a fill behind words. A `MARKED` row is a record rather than a
permission: each names the mark doing the work, so a role added later has to answer the same question.

What a theme cannot state, the kit derives, so no appearance can hand-pick it and drift:

- `--accent-soft` — the accent at 15% (dark) or 10% (light), for a selection or the active nav row.
- `--search-soft` — the theme's search highlight, stepped 40% (dark) toward `--canvas` and left as
  the theme's value in light. A terminal states that colour as a background behind its own
  foreground; the page sets 12px `--muted` on it as the plan lane's paper, where the theme's value
  reaches 4.05:1. The step puts it at 4.97:1 and keeps the amber.
- `--raised` — `--surface` mixed 6% (dark) or 3% (light) toward `--text`, for a block that has to
  read as a plane above the page rather than as an outline. The step is per appearance because one
  that reads on a dark canvas is invisible on a white one, and the light accent drops under AA at
  the dark one.
- `--tick` — the check mark a done task wears, as an image stroked in the appearance's own
  `--canvas`: a data URI cannot read a token, and the literal white it replaced measured 2.54:1 on
  dark's `--success`. The pair table in `test/helpers/palette-contrast.ts` states the pair it is
  made of, `canvas on success`, at the 3:1 a drawn control owes; print carries the light image
  because the print block re-declares every light token, and forced colours drop it with the
  `background` shorthand.
- `--dim` — the theme's own faint tier. Both media now ask one thing of it: a terminal wants 3:1 on a
  selected row, and the theme's value reaches 6.05:1 (light) and 6.08:1 (dark) on a page's raised
  plane, so there is nothing to step. `QUIET` in the floor table still holds it under `--muted`.
- `--border`/`--border-strong` — `--canvas` mixed 16%/26% (dark) or 11%/20% (light) toward
  `--text`. A terminal draws two line weights on a cell grid — a panel outline at 2:1 and a row
  divider at 1.4:1 — because a cell's line is a glyph rather than a hairline. A page reads the old
  single weight as a frame: every separator, record and footer took it, and the chrome read heavier
  than the content it held. The pair is a hairline and a step above it, so a separator and a border
  that means something can still be told apart; the case pins each step to its inputs and the ratio
  band it produces.

`--on-accent` (the canvas colour, because a label on the accent fill is a label on the page's own
paper), `--scrim` and `--shadow-1`/`--shadow-2` (elevation) are stated per appearance. No component
here takes `--shadow-1`: it is the docs site's overlay step, its search results and the drawer a
phone opens its nav in, and `test/theme.test.ts` pins the site's one `--shadow` to it because Pages
serves that stylesheet as written. A dialog takes `--shadow-2` and the brand's `--shadow-glow`; a
board card takes `--shadow-1` only where it lifts toward a pointer, and only under
`prefers-reduced-motion:no-preference`. A card at rest takes neither: it is a tint and a hairline on
the page's own plane, so nothing floats under a sheet that is part of the page. A component may name
one of the three shadows and nothing else; a literal blur fails the same test a literal hex does.

**Three ornaments, and the shape they come from.** `themes/bytefly-design.html` states the product's
shape, and it arrives here as tokens rather than as spellings: `--radius-pill` for the ends of a pill
(the theme toggle's track, a count), the ladder's `--radius-sm|md|lg` at the page's own 8/12/20 for
everything else, `--gradient-brand` for the brand's line — the rule under the mark, the rule above a
record that asked for one, a document's `hr` — and `--shadow-glow` for a float that is the product's.
The gradient is three `var()` stops and no literal, so a theme that moves a brand ink moves every
ornament that wears it; paper and `forced-colors` fall each one back to a token, in `media.ts`.
A record's 2px brand rule is opt-in (`[data-rule="brand"]`), because a stripe above a sheet in a
dense list reads as a state rather than as a brand.

The wordmark is not one of the three: it is the page's own ink, and the gradient stops at the rule
under the mark. A clip put `--signature` — 3.75:1 on the dark canvas — through the middle of a 15px
word, which a logotype is exempt from rather than passing; the lockup read dimmer in its middle than
at its ends at the one size a header is read at. The mark's box is `--brand-mark` and nothing else:
a 4x2 grid whose unit is a quarter of it, so 32px is an 8px unit and a 4px half-block, whole pixels
at 1x, and the rule under it takes the same token for its width and `--space-1` for its gap.

**The face is part of the role.** `--font-ui` carries every label, control and heading, and
`--font-mono` is kept for what *is* code — a command, a card id, a file path, a key — because a
reader recognises those by their even spacing. A monospace button reads as a terminal key, and
an uppercased mono label reads as one twice.

Components read tokens only: no literal hex or `rgba()` in the kit, and a test fails one. Contrast
is asserted, not assumed, and the table lives beside the suites that read it:
[`test/helpers/palette-contrast.ts`](../../../../../test/helpers/palette-contrast.ts) states
`AA`, `AA_LARGE`, `STEP` and `QUIET` and names every pair the kit paints in `PAIRS`, which
`palette.test.ts` reads so no suite restates a floor — text, muted, accent and dim at 4.5:1 on
every plane, the primary label at 4.5:1 on the accent fill, the status colours at 3:1, and `--dim`
never closer than 0.94 to `muted`.

The theme layer emits the dark palette at `:root`, the explicit light override,
the system-light fallback, the `tok-*` syntax rules, and **last** a print block
that resets to the light palette: paper is white whatever the screen shows.

## The shell

`.bf-app` is a definite-height column — `100vh`, then `100dvh` — so the header,
sidebar, and main pane scroll inside it instead of the document. `.bf-app__body`
is a 260px sidebar plus main; at `SIDEBAR_COLLAPSE_MAX` (860) the sidebar becomes
a `<details>` disclosure and the page returns to normal scrolling. That collapse is
one body, `collapsedShell(maxWidth, own?)`: the shell ships it at 860, and a page whose
outline needs the room earlier asks for it at its own width — the plan review does, at
`1180` — passing its rules for that width as `own`, which land after the shell's inside
the same query. The narrow header is a second body, `narrowShell(maxWidth)`: the subject
takes a row of its own and a filter spans the control row. Keeping them apart is what lets
a page take the collapse early without turning a wide header into three rows — the body
has a pane, and the header has the window, so the two widths are different questions. A
page's other breakpoints (`820`) stay in its own stylesheet, since a media query cannot
read a custom property.

The collapse is a media query on purpose, and the reason is worth a paragraph because the
temptation recurs. `.bf-app` is a full-width flex column and `.bf-app__body` is its child, so the
body's inline size is the viewport's on every page — the pane and the window are one rectangle. A
container query also styles a container's descendants and never the box it queries, so the body's
own grid could not sit inside an `@container` keyed on the body; moving only the sidebar would
leave the grid on a media query, two mechanisms for one behaviour. The frame is the shape that
pays for itself: `.bf-md .md-table-frame{container-type:inline-size}` in
[`components/prose.ts`](./components/prose.ts) with `@container (width <= 600px)` in the same
sheet — a
box that really can be narrower than the window, because that page's sidebar takes the rest, with
a browse case pinning both strings. Neither number is derived, and saying so beats arithmetic:
`--measure-prose` is `36rem`, so 860 is a judgement written once in `SIDEBAR_COLLAPSE_MAX`, and
1180 is a product judgement written once in `PLAN_COLLAPSE_MAX` — the review needs the measure
more than it needs its outline beside it.

**The warning is the collapse's own sentence.** `narrowWarning` shows `.bf-app__width-warning` at
`SIDEBAR_COLLAPSE_MAX - 0.02` — `max-width` is inclusive, so a window exactly at the collapse is not
told it is narrow — and the sentence every served page prints (`WIDTH_WARNING_TEXT`, in
[`../page/atoms.ts`](../page/atoms.ts)) is built from that same constant. It used to name 720, a
number 140px under the rule it described; what 720 does is
[`CODE_WRAP_MAX_PX`](./components/code.ts), and that is a code panel's question, not the page's.

A `<details>` lays its content out in a wrapper with no definite height, so the rail is
positioned in the sidebar rather than laid out as a flex child: `.bf-app__sidebar` is
`position:relative;overflow:hidden` and `.bf-rail` fills it. The rail is three parts —
`__head` (filters and counts, the only chrome above the fold), `__list` (the page's rows,
the box that scrolls) and an optional `__foot` — and the fold releases the pinning in its
own query, so a band scrolls as one page and still keeps the head's chrome. The pane is
`.bf-app__main.bf-pane`: one optional `__head` row over `.bf-pane__content`, which is also
the document's one column.

**The document has one column, the pane's width.** The kit states no measure: a page that wants
one caps its own content box, and `codebase` caps none: its pages take the pane.
The column is centred in the pane and every block inside starts on its left edge, prose capped on
its right. That is what keeps a paragraph and the table under it on one vertical: the prose family
centres each block on its own width, which is right for a document whose blocks are all one width
and wrong for one that mixes a paragraph with a 1012px table.

**A page supplies rows and content only.** `pageFrame()`
([`../page/frame.ts`](../page/frame.ts)) writes the body: the skip link, the page's `h1`, the
markup that must precede the shell, `appHead`, the rail and the pane, the footer, and the
page's own tail. The rule that decides what goes where: a filter or a count that scopes the
list lives in the rail's head, an action or a mode that changes what the pane *is* lives in
the control row.

## The `bf-*` kit

`bf-` marks the kit: brand and mark, toolbar and `bf-spacer`, title, context, buttons
(`--primary`, `--ghost`, `--icon`, `--danger`, `--sm` for one inside a line of text) and the
theme toggle, tags and their tones, tabs, field and input (`--button` is the prompt line a control
wears when it opens one), textarea, panel, menu (its trigger, list, item and meta, anchored `--up`,
`--left` or `--right`), gauge, status, note, notice, badge and its four tones, thinking,
empty state, dialog (head, body, actions, status, input, list, option), shortcut sheet and `bf-kbd`,
tree, crumbs, table and sort, record, row, lane, section, outline, live state and reload, the turn's
spin, code, diff (its hunk head and changed line), media, Markdown body, comment, composer, and
quote chip.

A `bf-notice` callout is the one toned box: a paper wash in its tone (`warn`, `danger`, `accent`),
a bold caption closed by a 2px tone rule, a muted sentence and an optional action at the row's
end — no `border-left` and no `border-top`, because the edge is the paper tone and the rule under
the caption. A page places it and adds only its own content.

The kit is eleven families, one file each under [`components/`](./components/): identity (the lockup
and its states), turn (the mark a round wears while it runs), control (what a reader acts with), panel
(what a thing sits in), outline (how a document's sections are listed beside it), listing (how a list
is drawn), code (how code is read), diff (how a comparison is read), prose (how a document reads),
comment (how a comment is written) and thinking (the reasoning scale's seven levels as pills).
[`components.ts`](./components.ts) composes them in the sheet's order; a rule that needs
another family's selector is the drift the split exists to make visible.

### The document has no width of its own

A Markdown block is as wide as the box that holds it, and the box is the page's: a page's column, a
card's dialog, a print sheet. The prose family states no width on a block at all, and that is card
#1522, which superseded the pair of caps this section used to describe — a reading measure for text
(`--measure-prose`, 36rem) and a wider one for data (`--measure-wide`, 1012px) — landed by #1510
three hours earlier.

Two things bound a document now, and neither is a width on a block. A fence's row folds at its
spaces (`white-space:pre-wrap` with `overflow-wrap:normal`) and scrolls only the row that has no
break opportunity in it; and the table's frame is a `container-type:inline-size`, so a box under
600px floors every cell at 14em and the wrapper scrolls horizontally instead of stacking one word
per line.

`--measure-prose` and `--measure-wide` stay in [`tokens.ts`](./tokens.ts) as a **page's** levers:
`codebase`'s column is 1012px because its page says so, and a page that wants its own column to
read at a measure takes the 36rem number instead of hard-coding one. A document obeys neither, which
is why the two rules that used to read them are gone rather than adjusted. Print still un-constrains
the document, and #1511's gutter rules were retired with the centring they belonged to.

### The document is flat

The shared `.bf-md` prose is flat (card #1786): no border or background on a block — inline code,
fences, tables, blockquotes and `kbd` carry ink alone — and the hierarchy comes from ink, weight,
space and rules under captions and items. A section heading, a fence caption, a table head and an
unlabelled fence close with an inset 2px rule in `--border`; table rows close with a 1px hairline
and no trailing rule; the task checkbox is a control and keeps a visible outline, `<mark>` keeps
its semantic highlight and `<hr>` its brand rule. The shared sheet means the plan review inherits
the typography change; page-specific box and padding stay in each page.

On the browse file page a Markdown view — rendered and raw alike — is cardless: no `.bf-record`
frame, no raised plane and no duplicate head row. Its path row is the page's one `h1` on the pane
head, separated from the document by space alone, and its actions (`#browse-view`, `#wrap-toggle`,
`.browse-head-actions`, `#file-menu`) ride the control row's right end. Every other file view keeps
its card.

### One table of names, two hosts

Both pages that render a document write the same class names, and they read them from
[`markdown.ts`](./markdown.ts)'s `MARKDOWN_SHAPE` instead of typing them twice: the browse page
imports the table, and the review page's spliced body imports the served copy (`kit/shape.js`),
because a browser cannot load a TypeScript module. The walk itself is
[`../page/markdown-view.ts`](../page/markdown-view.ts): one body drawn into DOM, and the browse page's
string emitter that the corpus in [`packages/pi-bytefly-code/extensions/codebase/view/browse/host-shape.test.ts`](../../../../pi-bytefly-code/extensions/codebase/view/browse/host-shape.test.ts) holds to it — block
sequence, each block's primitive and its text, never the markup, which differs on the ids and wrappers
each page owns. A page that serves the walk's vocabulary serves `MARKDOWN_WALK_SHAPE` and not the whole
table: `block.wrapper` is the review's box, and a page that does not wear it must not be made to serve
its rule.

**A width is the container's.** The kit gives a document's column the pane's width and states no
measure; a page that wants one caps its own content box, and the `--measure-*` pair is that lever
(`#1522`). No API carries a width. The walk writes no width, nothing in the
kit measures a box, and no page's client queries a document's box; `no-measure` is that law, and it
holds the kit, every page's client and the walk at once. The table is a vocabulary and never a
measurement — `host-shape.test.ts` proves each name has a rule in the sheet that serves it, and that
neither host types a name again.

### A fence folds at its spaces

A fence's line leaves the renderer whole and the prose family folds it: `white-space:pre-wrap` on
`.bf-md pre`, with `overflow:auto` on the same box for the row that has no space in it at all — a
five-thousand-character token has nowhere to fold, so the box scrolls it rather than cutting it.
`overflow-wrap:normal` on that box is what keeps the promise, because the document's own
`overflow-wrap:anywhere` is inherited into the fence and would otherwise break a token mid-way,
which is the prose box's rule and not a fence's.

A folded row still reads: the box breaks at a space, which is where a command's arguments already
end, and a fence drawn as a table reflows instead of scrolling the whole document sideways. The one
query that folds on a *width* is the file body's, `CODE_WRAP_MAX_PX` at 720, and it is scoped to
`.bf-code` (`components/code.ts`), so a code panel keeps the answer `page/file.ts` states.

wrapper and forced colours drop the layers: on paper there is nothing out of view, and in High
Contrast the covers would paint Canvas over the cells.

Four of those are renames: what the kit called a chip is a tag, a segmented control is a
tab, progress is a gauge, and a card is a record.

States are attributes, not classes, wherever a control has them:
`aria-pressed`, `aria-current`, `aria-sort`, `aria-expanded`, `hidden`. The unlayered
`[hidden]{display:none!important}` above is what lets a `display:flex` component disappear — do not
add a page rule to hide it again.

A state a component paints from is one **hook**, not a descendant selector: `.bf-tabs__item` reads
`--ink` and `--weight`, and one zero-specificity `:where()` rule sets both from
`aria-current="page"`, `aria-selected="true"` and `aria-pressed="true"` alike, so no component can
paint one of the three and forget the others. `--lane-role` is the same mechanism for a lane. A
component that needs to know what it sits in reads a property the container set, never the
container's class.

### The strip has three meanings and one paint

A strip of places is asked for by a **door**, not by a class: `tabStrip` in
[`../page/atoms.ts`](../page/atoms.ts) emits it, and the mode decides both what the markup means and
which paint it wears. A `panel` strip is a tablist — `role="tablist"`, one tab in the Tab order,
each tab naming the panel it controls - and it inks the accent. A `filter` **fills** the accent,
because it answers a question the pane below it asks; its items are pressed buttons with no panel
behind one, so it never carries a `role="tab"`. A `links` strip is a named `nav` of anchors and its
current route is `aria-current="page"`. The one thing the three share is the count: `bf-tabs__count`
rides the item's own ink, because a cell with two colours in it reads as two things — and a cell
says what its place lists, never what a filter left.

No edge is drawn between two items of a strip: the space of each item's own padding separates
them, and a page that wants a line draws it **under** the thing rather than beside it — the rule
the team page settled (no `border-left`, no `border-top`), which the strip now keeps at every
width.

A filled strip is the one component that must survive forced colours: High Contrast replaces its
background, so `media.ts` names the system's own selection pair there, and the ink hook's weight is
the non-colour mark it keeps either way. No strip is dropped by the kit's print block: on paper a
strip is the only record of what the page was filtered to, so a page that wants it gone says so in
its own sheet.

## Print and forced colours

`media.ts` owns both medias, and the queries a page asks for by name: print un-constrains the
shell and drops the toolbar, sidebar, footer, gauge, skip link, and dialogs, and a page adds what
its own box clips (a record, a code pane, a sticky hunk header). Under `forced-colors:active` the
hand-drawn task checkbox names system colours and the focus ring stays `CanvasText`, because
Windows High Contrast replaces colour but not a drawn control.

A page that answers the reader's own device asks `media.ts` for it — `reducedMotion`,
`motionAllowed`, `coarsePointer`, `hoverless` — and passes its rules, never the query: a
preference that two pages spell two ways is two behaviours for one reader. The kit asks for its
own: an icon button is a mouse's 30px box and a thumb's 44, and both rules sit beside each other in
`components/control.ts`, because a cascade layer outranks specificity — a page that restated a kit
target would be a second answer laid over the first (#1691, which is how the 44 reached browse and
the team page instead of the plan page alone). A page asks only for a target of its own.

## Tests

[`web.test.ts`](./web.test.ts) pins the token anchors, each emitted block, and the layer order;
[`palette.test.ts`](./palette.test.ts) reads the pair table in
[`test/helpers/palette-contrast.ts`](../../../../../test/helpers/palette-contrast.ts) against both
appearances; [`media.test.ts`](./media.test.ts), [`shell.test.ts`](./shell.test.ts),
[`sheet.test.ts`](./sheet.test.ts),
[`vocabulary.test.ts`](./vocabulary.test.ts) and [`app-head.test.ts`](./app-head.test.ts) hold the
rest; the tone cascade is measured in the browser at `web-e2e/tests/codebase/tone.e2e.ts` (#1838). A page's suite adds its own: the stylesheet is shipped once, and the ids its client greps for
exist in the markup.
