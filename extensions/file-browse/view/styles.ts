/**
 * The browse pages' stylesheet: the shared Bytefly shell and components, then
 * the page-only `browse-*` rules layered on top.
 *
 * Kept apart from `html.ts` so the renderers stay a renderer and the CSS stays
 * findable as one block; the `bf-*` kit itself lives in `lib/web`.
 */

import { pageSheet } from "../../../lib/surface/web/sheet.ts";
import { SIDEBAR_COLLAPSE_MAX, collapsedShell } from "../../../lib/surface/web/shell.ts";

/** The kit's four layers, then the page-only `browse-*` rules. */
export const BROWSE_CSS = pageSheet(`.browse-side{padding:var(--space-3)}
.browse-git{font-family:var(--font-mono)}
/* The quick-open wears the kit's prompt line; the panel owns only the gap under it. */
.browse-side .bf-field--button{gap:var(--space-2);margin-bottom:var(--space-2)}
.browse-side__filters{display:flex;align-items:center;gap:var(--space-2);margin-bottom:var(--space-2)}
.browse-side__filters .bf-field{flex:1 1 auto;min-width:0}
.browse-side__filters .bf-btn{flex:0 0 auto;white-space:nowrap}
.browse-cat{width:16px;height:16px;flex:0 0 16px;color:var(--accent)}
.browse-cat.doc{color:var(--muted)}.browse-cat.img{color:var(--success)}.browse-cat.cfg{color:var(--warn)}.browse-cat.arc{color:var(--warn)}
.browse-heading{margin:0 0 var(--space-3);font-size:var(--fs-lg)}
.browse-listing th.bf-table__size,.browse-listing th.bf-table__when{text-align:right}
.browse-listing th.bf-table__size{width:96px}
.browse-listing th.bf-table__when{width:140px}
.browse-dotfile .bf-table__name a{opacity:.72}
.browse-broken{color:var(--muted);text-decoration:line-through}
.browse-link-mark{color:var(--muted);font-size:var(--fs-xs)}
body.palette-open{overflow:hidden}
/* The changes tag: the dot marks it, the words are the UI's face, and the totals are figures a
   reader compares, so they keep the same width from one tick to the next. */
.browse-changes{gap:5px}
.browse-changes__dot{color:var(--warn);font-size:9px;line-height:1}
.browse-changes__totals{font-variant-numeric:tabular-nums}
.browse-change{color:var(--warn);font-size:9px;line-height:1;flex:0 0 auto}
.browse-diff-add{color:var(--success)}
.browse-diff-del{color:var(--danger)}
/* File pages: the card owns its plane and its padding. The reading measure, the wide column, the
   table's cell floor and its edge fade are the kit's now — the review needed every one of them, and
   a second copy is how two pages that render the same document stop matching. */
.browse-measure .bf-md{--md-plane:var(--surface);padding-inline:var(--space-5);padding-block:var(--space-4) var(--space-6)}
/* The card is the kit's record and its head is the record's row, so this page owns
   only the action group: a gap the kit cannot know, and the one line a phone keeps
   instead of a wrapped stack of buttons. */
.browse-head-actions{display:flex;align-items:center;gap:6px;flex-wrap:wrap;min-width:0}
.browse-page .bf-record__meta{font-variant-numeric:tabular-nums}
/* The record is the --surface plane, and the kit draws a code block and a code span
   in --surface too: on the card they would be the same colour as what holds them,
   so both step up to the raised plane and the nested span stays with its block. */
.browse-page .bf-md code{background:var(--raised)}
.browse-page .bf-md pre code{background:none}
/* Wide screens: pin quick open and the filter, and scroll the tree on its own
   box. The sidebar is a details element, whose content sits in an anonymous
   wrapper with no definite height, so the panel fills the sidebar by absolute
   positioning; below the sidebar breakpoint the disclosure keeps normal page
   scroll. */
@media not (max-width:${SIDEBAR_COLLAPSE_MAX}px){
.browse-sidebar{position:relative;overflow:hidden}
.browse-side{position:absolute;inset:0;display:flex;flex-direction:column;overflow:hidden}
.browse-side .bf-tree{flex:1 1 auto;min-height:0;overflow:auto}
}
@media (max-width:520px){
/* A phone has no width for four buttons beside the file name, so the actions take the head's
   own rows: one line scrolled instead, and the last control was clipped mid-label at the card's
   edge with nothing saying the row moved. A control keeps its own width — shrunk, a label wraps
   and the view tabs clip — so the wrap lands between controls. */
.browse-head-actions{max-width:100%;flex-wrap:wrap;overflow-x:visible}
.browse-head-actions>*{flex:0 0 auto}
/* A trailing date costs the column a reader is choosing between: at 390px the
   listing gave the name 106px and every entry truncated. */
.browse-listing .bf-table__when{display:none}
}
/* A printed page scrolls nothing: the card and its body open up, and the progress
   hairline belongs to the screen. */@media print{
.bf-record{border:0}
.bf-record,.bf-app__main,.bf-code,.bf-md,.browse-listing{height:auto!important;max-height:none!important;overflow:visible!important}
}
/* The document's column, and the one edge everything in it starts on. Two widths, because a code
   review wants the code wide and a paragraph wants a line a reader can follow: the column is the
   page's to give, the prose is capped inside it, and nothing is centred on its own axis — a fence
   and the paragraph above it begin on the same vertical, which is the line a reviewer scans. */
.browse-doc{--column:var(--measure-wide);--prose-cap:32rem}
.browse-doc .bf-md{--measure-prose:var(--prose-cap)}
/* One edge, and it is the fence's own text edge: a fence draws a 2px border and 16px of padding, so
   the prose starts exactly where its code does and the plane bleeds left of both. */
.browse-doc .bf-md>*{max-width:var(--prose-cap);margin-left:calc(2px + var(--space-4));margin-right:0}
.browse-doc .bf-md>.md-table-frame,.browse-doc .bf-md>.bf-row,.browse-doc .bf-md>pre{max-width:var(--column);margin-left:0}
/* The rail beside the document: the kit's panel for the box, this page for its plane. */
.browse-rail{min-height:0;border-left:1px solid var(--border);background:var(--raised)}
.browse-facts{margin:0;padding:var(--space-4) var(--space-5) var(--space-3);font:var(--fs-sm)/var(--lh-snug) var(--font-ui)}
.browse-facts p{margin:0}
/* The date and the state are the second line, quieter: a reader looks for them, not past them. */
.browse-facts__when{margin-top:2px!important;color:var(--muted);font-size:var(--fs-xs)}
.browse-facts__sep{color:var(--dim);padding:0 5px}
.browse-facts__state--dirty{color:var(--warn)}
/* The seam has to read: --border on the rail measures 1.05:1, which is the gap of nothing that lets
   a label read as part of the list under it. */
.browse-rail .bf-outline{padding:var(--space-3) var(--space-5) var(--space-4);border-top:1px solid var(--border-strong)}
${collapsedShell(
	SIDEBAR_COLLAPSE_MAX,
	`/* The band is one row and it is the fold, so it carries the chrome that makes it one: the kit's
   shell copy of this collapse lives in the shell layer, where the components layer's
   \`.bf-panel__summary{display:none}\` beats it at any specificity — which is why the tree was
   unreachable below 860 with every suite green. A page-layer copy wins, and this is the page that
   needs it. */
.bf-app__sidebar .bf-panel__summary{min-height:44px;padding:0 var(--space-4);position:sticky;top:0;z-index:1;background:var(--raised)}`,
)}
/* 1600 is where a 1012px column and a 260px rail still leave the tree its own 260: below it the rail
   is worth less than the width it costs. This is its own query, not the collapse's: the rail is gone
   long before the sidebar becomes a band. */
@media (max-width:1599px){
.browse-rail{display:none}
}
@media (min-width:1600px){
/* Three panes: the tree, the document, and the file's own facts. The record stops being a card
   inside a pane and becomes the pane — one frame for one sheet, with the sidebar's border-right and
   the rail's border-left as the only verticals. */
.bf-app__body{grid-template-columns:260px minmax(0,1fr) 260px}
.bf-record{max-width:none;border:0;border-radius:0}
/* The head is the document's ceiling rather than the pane's toolbar: it spans the column, so the
   file's name and the actions it offers sit over the thing they act on. */
.browse-doc .bf-record__head{width:100%;max-width:calc(var(--column) + 32px);margin-inline:auto}
/* The facts have a home now, and a head that repeats them word for word is the same fact twice. */
.browse-doc .bf-record__meta{display:none}
}
@media (min-width:2000px){
/* 148 columns of 13px mono: a diff reads without a horizontal scroll, and past this the code looks
   sparse more than it looks roomy. */
.browse-doc{--column:1200px}
}`);
