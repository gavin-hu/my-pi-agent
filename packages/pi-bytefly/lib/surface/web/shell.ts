/**
 * The shared app shell for Bytefly browser pages.
 *
 * `.bf-app` is a definite-height column: a two-row header, a body, and a footer.
 * `.bf-app__head` holds `.bf-app__id` (the mark, the subject, the state and the
 * app's chrome) over `.bf-app__ctl` (the page's own controls), with one plain
 * hairline between them and the header's own border under both. `.bf-app__body`
 * is a 260px sidebar plus main; `.bf-app__main` is the shell's scroll box, so the
 * document itself never scrolls and the header and footer never leave the
 * screen.
 *
 * Page breakpoints for the body grid are literal media queries (CSS variables
 * cannot drive a query):
 *
 * - `860px`  the sidebar collapses to a `<details>` disclosure above main
 * - `1180px` plan review takes the same collapse, at its own width
 *
 * The collapse is one body, `collapsedShell`, and this module ships it at 860. A page with its
 * own width asks for it instead of restating the rules — the plan review does, at 1180 — and a
 * page's rules for the same width ride the same query as its second argument. The header's own
 * narrow answer is a second body, `narrowShell`: a page takes the collapse at its width without
 * making its identity row three rows deep, because the body has a pane and the header has the
 * window.
 *
 * Every row of the shell sits on one gutter — `--space-6`, and `--space-7` from
 * 1440 up — at the viewport's width, because the lane heads, the prompt's right
 * edge and the footer are meant to land on the same two verticals.
 *
 * The sidebar scrolls on its own box rather than on the `.bf-panel` it holds:
 * a `<details>` lays its content out in a block wrapper with no definite
 * height that takes no part in the element's flex layout, so a flex child there
 * keeps its content height and the sidebar would only clip it. A page that
 * needs pinned chrome above its own scroll pane (file-browse) fills that
 * wrapper absolutely and scrolls an inner region instead.
 */

/** Viewport width, in px, at and below which the sidebar becomes a disclosure. */
export const SIDEBAR_COLLAPSE_MAX = 860;

/**
 * Viewport width, in px, at and below which the plan review's rail folds to a band.
 *
 * The review names the same number as its own collapse; the notes drawer has to know where the
 * band's row ends, because a drawer from the body's top covered it (card 1631).
 */
export const NOTES_DRAWER_MAX = 1180;

/**
 * The sidebar's collapse, at the width the page asks for: the body stacks, the sidebar becomes a
 * bounded band, and its disclosure gets the chrome that makes it one.
 *
 * The sidebar becomes a band above main rather than the page becoming a document: its own box is
 * bounded, so a deep tree still releases the pane below it. `own` is the page's rules for the same
 * width, laid down after the shell's so a page still overrides at equal specificity — a rule
 * written there takes the collapse as its own condition.
 *
 * A page may take this at its own width without taking `narrowShell`: the body has a pane, and a
 * page whose outline needs the room earlier than the window runs out asks for this and nothing
 * else.
 */
export function collapsedShell(maxWidth: number, own = ""): string {
	const page = own === "" ? "" : `\n${own}`;
	return `@media (max-width:${maxWidth}px){
/* The sidebar becomes a band above main rather than the page becoming a document: its own box
   is bounded, so a deep tree still releases the pane below it. */
.bf-app__body{grid-template-columns:1fr;grid-template-rows:auto minmax(0,1fr)}
/* A body with no rail takes no band: the single column and the whole height are the page, so the
   auto row the railed body puts its band in is not stated here. Beside the railed rule because
   this query is the only place the body's tracks change width, and a page's own collapse (the
   review's, plan's) is emitted in a later layer where a shell rule could not reach it. */
.bf-app__body--single{grid-template-columns:minmax(0,1fr);grid-template-rows:minmax(0,1fr)}
.bf-app__sidebar{display:block;position:static;max-height:50vh;overflow-y:auto;border-right:0;border-bottom:1px solid var(--border)}
/* A band is the page scrolling, so the rail returns to the flow and its list stops scrolling on its
   own box; the summary above it is the band's chrome, which this collapse owns for every width. */
.bf-app__sidebar .bf-rail{position:static;inset:auto;overflow:visible;background:transparent;border:0}
.bf-rail__list,.bf-rail__foot{overflow:visible;max-height:none}
.bf-app__sidebar .bf-panel__summary{display:flex;align-items:center;gap:var(--space-2);min-height:44px;padding:0 var(--space-4);cursor:pointer;list-style:none;font-family:var(--font-ui);font-size:var(--fs-sm);color:var(--muted);position:sticky;top:0;z-index:1;background:var(--raised)}
.bf-panel__summary::-webkit-details-marker{display:none}
.bf-panel__summary::before{content:"\\25B8";color:var(--muted)}
.bf-app__sidebar[open] .bf-panel__summary::before{content:"\\25BE"}${page}
}`;
}

/**
 * The notes column: a third track for the one page that has one, and the two answers a narrower
 * window owes it.
 *
 * The rules land after the collapses rather than beside the grid, because the collapses own
 * `.bf-app__body` at their widths and a rule in an earlier layer loses at equal specificity. The
 * document gives up the column's width instead of being covered by it: a drawer over the text a
 * reader is commenting on is worse than narrower text.
 *
 * Beside the pane the column does not scroll for the reader: a note's y is its block's y, so the
 * page drives this box's position from the plan's own scroll (`measurePads` / `syncColumn` in the
 * review's client) and the track carries no second scrollbar. Stacked below the pane there is one
 * box and the reader scrolls it, which is the exception stated in the collapse at the bottom.
 */
function notesColumn(): string {
	return `/* The notes column: the page's own head and foot around the box the plan's scroll drives. */
.bf-app__body--notes{grid-template-columns:232px minmax(0,1fr) 320px}
.bf-app__aside{display:flex;flex-direction:column;min-width:0;min-height:0;overflow:hidden;background:var(--raised)}
.bf-aside__head{flex:0 0 auto;border-bottom:1px solid var(--border)}
/* Beside the pane this box is driven, not read: the page writes its scrollTop from the plan's, so a
   scrollbar here would be a second answer to a question the plan already answers. A wheel over the
   box is the plan's too (the review's boot forwards it), so the two cannot desync. Overflow stays
   hidden rather than visible because the box is still programmatically scrollable — a focus move
   into a card below the fold uses that. */
.bf-aside__list{flex:1 1 auto;min-height:0;overflow:hidden}
.bf-aside__list:has(+.bf-aside__foot){border-bottom:1px solid var(--border)}
/* A thread is a row of this column, not a part of the document: the measure and the gutter it
   borrowed to line up under a block belong to the pane, so the column's own padding takes over. */
.bf-app__aside .bf-comments{max-width:none;margin:0;padding:0 var(--space-4) var(--space-3)}
.bf-app__aside .bf-comments--orphans{margin-top:0;padding-top:var(--space-3)}
.bf-aside__foot{flex:0 0 auto;max-height:40vh;overflow:auto}
/* A window too narrow for three tracks keeps the column and gives the pane its width up: the
   notes stay readable and the plan narrows, which is what a drawer over the text cannot promise. */
@media (min-width:${SIDEBAR_COLLAPSE_MAX + 1}px) and (max-width:1359px){
.bf-app__body--notes{position:relative;grid-template-columns:232px minmax(0,1fr)}
.bf-app__body--notes>.bf-pane{padding-right:330px}
.bf-app__body--notes>.bf-app__aside{position:absolute;top:0;right:0;bottom:0;width:330px;z-index:2;box-shadow:var(--shadow-2)}
}
/* The band's 44px row is the review's, and the drawer starts under it: from the body's top it covered
   the rail's summary and, with the fold open, all but 34px of the switch's third segment (card 1631).
   While the fold is open the band owns the width, so the drawer steps aside. */
@media (min-width:${SIDEBAR_COLLAPSE_MAX + 1}px) and (max-width:${NOTES_DRAWER_MAX}px){
.bf-app__body--notes>.bf-app__aside{top:44px}
.bf-app__body:has(> .bf-app__sidebar[open])>.bf-app__aside{display:none}
}
/* A thread beside its block, not under it: the spacer the page measures in content space once per
   paint, the tail that gives the column the room to scroll to its deepest card, and the arm that says
   which block the cards belong to. The arm reaches the column's own edge, so a reader meets the
   leader before the card rather than after it. */
.bf-notes__pad{flex:0 0 auto;min-height:0}
.bf-notes__tail{flex:0 0 auto;min-height:0}
.bf-note__tether{display:block;height:0;margin:2px 0 8px calc(-1 * var(--space-4));border-bottom:1px dashed var(--border)}
/* A shut fold contributes its summary row and nothing else, at every width: the rail it holds is
   hidden here rather than left to the browser's own details rule, which the shell's display:block
   outranks, so the important flag is the one place the sheet matches the UA's strength. The cap goes
   with it — a shut fold is one row, and the 50vh belongs to the open one. */
.bf-app__body--notes .bf-app__sidebar:not([open]) .bf-rail{display:none!important}
/* 44px is the summary's own touch target: a shut fold is exactly that row. */
.bf-app__body--notes .bf-app__sidebar:not([open]){max-height:44px;overflow:hidden}
/* A window below the shell's collapse puts the notes under the plan: one column, a row each, the
   head sticky so the count never scrolls away from the cards it counts. The shares are
   WEB_NOTES_ROWS_CSS, laid down after the page's collapse. */
@media (max-width:${SIDEBAR_COLLAPSE_MAX}px){
/* The notes are the third row, after the band. */
.bf-app__body--notes>.bf-pane{padding-right:0}
.bf-app__body--notes>.bf-pane:has(+.bf-app__aside){border-bottom:1px solid var(--border)}
.bf-app__body--notes>.bf-app__aside{position:static;width:auto;box-shadow:none}
.bf-app__body--notes>.bf-app__aside .bf-aside__head{position:sticky;top:0;z-index:1;background:var(--raised)}
/* Stacked, the column is a row of its own and there is nothing to drive: the reader scrolls it, so it
   takes back the scrollbar the desk gives up. Its pads are cleared by the same layout predicate. */
.bf-app__body--notes>.bf-app__aside .bf-aside__list{overflow:auto}
}
/* On paper the notes are the blocks they belong to, not a column beside them. */
@media print{.bf-app__aside{display:none}}`;
}

/**
 * The narrow header: at this width the identity row gives up its single line.
 *
 * The subject takes a row of its own rather than squeezing the facts beside it — a served root is
 * deeper than the identity row is wide — and a filter spans the control row. This is the header's
 * answer and not the sidebar's: it keys off the window, which is the width the header has, so it
 * stays at the shell's own breakpoint while the collapse travels to a page's width.
 */
export function narrowShell(maxWidth: number): string {
	return `@media (max-width:${maxWidth}px){
/* A long subject takes a row of its own rather than squeezing the facts beside it: the
   browser's root can be deeper than the identity row is wide. */
.bf-app__id .bf-context--subject{flex:1 1 100%}
.bf-app__ctl .bf-field--filter{width:100%;margin-left:0}
}`;
}

/**
 * The warning a page shows when the window is narrower than the shell's own collapse.
 *
 * The rule fires at `maxWidth` minus two hundredths, so a window exactly at the collapse is not
 * told it is too narrow: `max-width` is inclusive, and the sentence names a number a reader is
 * meant to reach. Derived from the shell's constant rather than spelled again, so the warning and
 * the collapse it speaks for cannot drift apart.
 */
export function narrowWarning(maxWidth: number): string {
	return `.bf-app__width-warning{display:none;padding:var(--space-2) var(--space-6);background:var(--search-soft);color:var(--text);border-bottom:1px solid var(--border)}
@media (max-width:${maxWidth - 0.02}px){.bf-app__width-warning{display:block}}`;
}

export const WEB_SHELL_CSS = `.bf-app{display:flex;flex-direction:column;height:100vh;min-height:0;overflow:hidden;background:var(--canvas);color:var(--text);font:var(--fs-base)/var(--lh-normal) var(--font-ui)}
.bf-app{height:100dvh}
/* The header is two rows and one hairline, on the page's own canvas: a bar that shares the
   page's plane needs no elevation to sit above it, and a shadow here was a second edge under a
   rule the reader already has. The rule between the rows stays, at the same weight, so the two
   rows read as one bar rather than as a stripe. */
/* The header is above the body's own overlays: a page's menu can open past the head's edge — the
   review's More on a phone — and the band's sticky row is a later sibling at z-index 1, a tie the
   band would otherwise win. The header and the band never overlap in the flow. */
.bf-app__head{flex:0 0 auto;background:var(--canvas);border-bottom:1px solid var(--border);position:relative;z-index:2}
/* The identity row is 52px rather than the 44 the chrome alone measures: the bar is where a
   reader's eye lands, and the icon's target wants air above and below it. */
.bf-app__id{display:flex;align-items:center;gap:var(--space-3);flex-wrap:wrap;min-height:52px;padding:var(--space-2) var(--space-6)}
.bf-app__rule{height:1px;background:var(--border)}
.bf-app__ctl{display:flex;align-items:baseline;gap:var(--space-3);flex-wrap:wrap;padding:5px var(--space-6)}
/* The row's arrangement at the row's selector: a filter in the control row sits at its right end,
   and the same field anywhere else is not pushed. narrowShell's narrow rule below is the same
   variant at full width — it assumes the filter lives here, and now says so by naming the row. */
.bf-app__ctl .bf-field--filter{margin-left:auto}
/* The control row's rhythm: 12 inside a role, 24 between roles — the switch, the meter and the
   prompt line are three groups, and the row's height comes from its equal padding. */
.bf-app__group{display:flex;align-items:baseline;gap:var(--space-3);flex-wrap:wrap;min-width:0}
.bf-app__group+.bf-app__group{margin-left:var(--space-3)}
/* A row's actions: the page's own controls, at the row's right end. Not a bf-app__group — the
   sibling margin above would win at equal specificity — and the push is the row's arrangement, not
   the group's, so a page that keeps two groups still reads as one rhythm. */
.bf-app__actions{display:flex;align-items:center;gap:var(--space-2);flex-wrap:wrap;justify-content:flex-end;min-width:0;margin-left:auto}
.bf-app__facts{display:flex;align-items:center;gap:var(--space-2);flex-wrap:wrap}
.bf-app__chrome{display:flex;align-items:center;gap:var(--space-2);margin-left:auto}
/* Chrome is quieter than a control: a borderless icon here keeps the key-sheet button from
   reading as one of the page's own, and the box comes back on hover, where it is the target.
   One width on all four edges, because the hover rule brings back a colour and a colour on an
   edge with no width draws nothing. */
.bf-app__chrome .bf-btn{border-width:1px;border-color:transparent;color:var(--muted)}
.bf-app__chrome .bf-btn:hover{border-color:var(--border);color:var(--text);background:none}
.bf-app__body{flex:1 1 auto;min-height:0;display:grid;grid-template-columns:260px minmax(0,1fr)}
/* A page with no rail is one column and no sidebar to sit beside: the body has a single child, so
   the railed rule above would put the pane in the 260px track and 1020px of canvas beside it at a
   1280 window. Same minmax(0,1fr) floor as the railed body's second track, so a long fence shrinks
   instead of widening the grid. The collapsed width's answer is the collapse's own, because a page
   layer may take the collapse again later. */
.bf-app__body--single{grid-template-columns:minmax(0,1fr)}
/* The rail is pinned inside this box, so the sidebar itself never scrolls: the rail's list does. A
   <details> lays its content out in a wrapper with no definite height, which is why the rail is
   positioned rather than laid out as a flex child (see the header comment). */
.bf-app__sidebar{position:relative;display:flex;flex-direction:column;min-width:0;min-height:0;overflow:hidden;background:var(--raised);border-right:1px solid var(--border)}
/* The panel's summary is hidden until a collapse turns it into the band's row, and that default is
   stated here rather than in the components layer: the collapse below is a shell rule, and a rule in
   a later layer beats it whatever the specificity — which is how the band shipped with no handle to
   open its tree (card 1494). The page layer can still take the collapse again, as the review page does. */
.bf-panel__summary{display:none}
.bf-app__main{flex:1 1 auto;min-width:0;min-height:0;display:flex;flex-direction:column;overflow-x:hidden;overflow-y:auto;padding:var(--space-5) var(--space-6)}
/* The rail: head, list, optional foot. The head is the only chrome above the fold, so a filter that
   lives there survives the sidebar becoming a band; the list is the box that scrolls; the foot sits
   under it and never scrolls away. It is the kit's panel, pinned in the sidebar. */
.bf-rail{--rail-inset:var(--space-2);position:absolute;inset:0;display:flex;flex-direction:column;min-height:0;overflow:hidden;padding:0;border:0;border-radius:0;background:var(--raised)}
/* The list's inset is the rail's own variable (8 by default, the review's 12), so a page can put its
   rows on the same edge as the head and the foot without a rule for the shell's list. */
.bf-rail__head{flex:0 0 auto;display:flex;flex-direction:column;gap:var(--space-2);padding:var(--space-2) var(--space-3);min-height:var(--chrome-row);justify-content:center;border-bottom:1px solid var(--border)}
.bf-rail__list{flex:1 1 auto;min-height:0;overflow:auto;padding:var(--space-2) var(--rail-inset)}
.bf-rail__list:has(+.bf-rail__foot){border-bottom:1px solid var(--border)}
.bf-rail__foot{flex:0 0 auto;max-height:40vh;overflow:auto;padding:var(--space-2) var(--space-3)}
/* The pane: one optional row above the document, then the document's box. The scroller stays the
   app main, as it was: a page's client reads its own id for the scroll, so this changes no client. */
.bf-pane{display:flex;flex-direction:column;min-height:0;padding:0;gap:0}
/* The row above the document sits on the document's own verticals: it is the column's full width, so
   a breadcrumb starts where the paragraph under it starts and the file's facts end where the table
   ends. It states no cap of its own — the kit states no measure (see .bf-pane__column), and a page that
   wants one caps its content box, which this row tracks because it is inside it. */
.bf-pane__head{flex:0 0 auto;display:flex;justify-content:center;align-items:center;min-height:var(--chrome-row);border-bottom:1px solid var(--border);padding:var(--space-2) var(--space-4)}
.bf-pane__head>*{width:100%}
.bf-pane__content{flex:1 1 auto;min-height:0}
/* The document's one column: the pane's full width, centred. The blocks inside it align on its left
   edge, which is the prose family's rule: it lives beside the per-block centring it overrides, because
   the components layer wins over the shell's whatever a selector's specificity.
   No measure is stated here. The width a document reads at is its page's (card 1522), so the kit hands
   the column the pane and a page that wants a measure caps its own content box: file-browse's sheet
   does, and its code page asks for the whole pane instead. */
.bf-pane__column{width:100%;margin-inline:auto}
/* The footer is one line: where the content came from, and — on a page that keeps a control there —
   the control itself. It is a row rather than a block because a page's own chip stands beside its
   path (the review's rev chip): a control below the line would read as a second footer, and the
   facts wrap inside their own item so a long path still keeps both facts on screen. */
.bf-app__body:has(+.bf-app__foot){border-bottom:1px solid var(--border)}
.bf-app__foot{flex:0 0 auto;display:flex;flex-wrap:wrap;align-items:baseline;gap:var(--space-2);background:var(--canvas);color:var(--dim);font-size:var(--fs-xs);padding:var(--space-3) var(--space-6)}
/* One gutter, two verticals: the identity row, the control row, the content and the footer all
   start and end on the same pair, and the separator rules are full-bleed by definition. */
@media (min-width:1440px){
.bf-app__id,.bf-app__ctl,.bf-app__main,.bf-app__foot{padding-left:var(--space-7);padding-right:var(--space-7)}
}
${collapsedShell(SIDEBAR_COLLAPSE_MAX)}
${narrowShell(SIDEBAR_COLLAPSE_MAX)}
${narrowWarning(SIDEBAR_COLLAPSE_MAX)}
`;

/** The notes column's rules, in the layer that beats the collapses. */
export const WEB_NOTES_CSS = notesColumn();

/**
 * The notes column's rows on a small window.
 *
 * The page's collapse states two rows at its own width, and it is laid down after this sheet, so the
 * shares are a later word rather than a rule the collapse would overwrite. The body is a column
 * here, not a grid of shares: the notes take the height they need — a head row and its cards — up to
 * 45%, and the pane keeps everything else, with 45% as the floor the six-note case needs so a full
 * column cannot collapse the plan. Both numbers are the body's, so the worst case is the band plus
 * 90%. A flat share gave one card a column of air under it while the plan — the thing being read —
 * kept 45% of a phone and cut a line in half.
 *
 * The pane is the column's only flexible row. A flex basis is a content height, and the pane's is the
 * document's — thousands of pixels on a long plan — while the band and the column carry a row and a
 * head. Shrink is weighted by basis, so with all three flexible the document took ~99% of the deficit
 * and 44px rows came out 7 and 8 on a phone (#1673): `flex:0 0 auto` on both is what makes their
 * height their content and the pane's floor the only thing a long document can move.
 */
export const WEB_NOTES_ROWS_CSS = `@media (max-width:${SIDEBAR_COLLAPSE_MAX}px){
.bf-app__body--notes{display:flex;flex-direction:column}
.bf-app__body--notes>.bf-app__main{flex:1 1 auto;min-height:45%}
/* The band is its summary row, shut or open: without this line it inherits the base sidebar's flex and
   a long document shrinks it to a sliver, which is the row a reader opens the outline with. */
.bf-app__body--notes>.bf-app__sidebar{flex:0 0 auto}
.bf-app__body--notes>.bf-app__aside{flex:0 0 auto;min-height:0;max-height:45%}
/* An opened outline is what the reader asked for, so the band takes a real share of the body while it
   is open and the notes step aside — they are the one part nobody is navigating. The plan keeps its
   floor either way, because a fold that left no document to look at would be a page, not a fold. */
.bf-app__body--notes:has(> .bf-app__sidebar[open])>.bf-app__sidebar{flex:0 0 auto;max-height:40vh}
.bf-app__body--notes:has(> .bf-app__sidebar[open])>.bf-app__aside{max-height:25%}
}`;

/**
 * The layer a page floats over its pane.
 *
 * One positioned box, transparent to the pointer, whose own children take it back — so a card that
 * hangs over the document does not steal the clicks aimed at the words under it. A page that anchors
 * a card to a reader's selection draws it here rather than in the document: a repaint of the pane
 * rebuilds the document's children, and a card that lived among them would go with them.
 *
 * The card is placed by its wrapper and moved by `transform`, so a frame re-places it without
 * reflowing the document it points at. Print hides the layer: paper has no reader to hover.
 */
export const WEB_LAYER_CSS = `.bf-pane{position:relative}
.bf-layer{position:absolute;inset:0;pointer-events:none;z-index:3}
.bf-layer>*{pointer-events:auto}
.bf-anchor-card{position:absolute;width:min(420px,100%);max-width:var(--measure-wide);margin:0;box-shadow:var(--shadow-2)}
.bf-anchor-card[data-flip="above"]{transform:translateY(-100%)}
/* The words the open card is about, painted through the Highlight API rather than wrapped in a mark:
   the page stays inert, and a frame repaints the range from the offsets the card kept. */
::highlight(review-anchor){background:var(--search-soft);color:var(--text)}
@media print{.bf-layer{display:none}}`;
