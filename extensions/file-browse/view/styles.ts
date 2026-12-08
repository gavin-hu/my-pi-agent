/**
 * The browse pages' stylesheet: the shared Bytefly shell and components, then
 * the page-only `browse-*` rules layered on top.
 *
 * Kept apart from `html.ts` so the renderers stay a renderer and the CSS stays
 * findable as one block; the `bf-*` kit itself lives in `lib/web`.
 */

import { pageSheet } from "../../../lib/surface/web/sheet.ts";

/** The kit's four layers, then the page-only `browse-*` rules. */
export const BROWSE_CSS = pageSheet(`.browse-git{font-family:var(--font-mono)}
/* The quick-open wears the kit's prompt line and rides the header's control row, as the board's
   filter does: it is the page's one control, and the tree below it is only rows. */
#quick-open{gap:var(--space-2)}
.browse-bar{gap:var(--space-3)}
.browse-bar .bf-field{width:15rem}
/* The tree's fold control rides the root's row and takes its far end: the row is the tree's own
   header, so the rail needs no row above it. */
.bf-tree__fold{margin-left:auto}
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
/* The page's own gutter on the pane, and the one column every page is read in. The pane zeroes its
   padding for the pages that bring a card and a listing brings none, so without this the title and
   the table sit flush on the rail's rule. The column is the page's, not the document's: a folder's
   table wants a line a reader can follow as much as a paragraph does, and at 2k an uncapped one ran
   1692px. Same gutter as the shell's rows, so a card and a table share one inset. There is no head
   row above the pane any more, so the shell's chrome row is gone from both sides and the air the
   document needs sits on the content it heads. */
.browse-page{--column:var(--measure-wide);padding:0 var(--space-6) var(--space-5)}
/* The measure is the page's own box, now that the kit states none: the content box the frame draws
   takes this page's column. The code page takes the pane instead — width is what a long line is read
   across, and the cap was width the wrap rule spent before it drew anything. */
.browse-page .bf-pane__content{padding-top:var(--space-5);max-width:var(--column);margin-inline:auto}
.browse-doc--code .bf-pane__content{max-width:none}
/* A document reads at the kit's prose measure and its data takes the page's column: the paragraph
   stops where a sentence is read, while a fence or a table runs to the column the pane gives it —
   the same two widths the review page's document draws, because both read one document. The
   listing keeps the wide column throughout: a table of names wants the room the prose does not. */
.browse-doc{--column:var(--measure-wide)}
/* A file's own header: where it is, then what it is, on the shell's row above the card. It wears the
   content box's column and its two edges, so the path starts on the card's left vertical and the facts
   end on its right. The gutter is the main element's, so the row states no inset of its own — and no
   hairline either, because the card below already draws the frame's edge. */
.browse-page .bf-pane__head{padding-inline:0;border-bottom:0}
.browse-page .bf-pane__head>*{max-width:var(--column,none);margin-inline:auto}
.browse-doc--code .bf-pane__head>*{max-width:none}
.browse-content-head{display:flex;align-items:baseline;flex-wrap:wrap;gap:var(--space-3);margin:0;min-width:0;font-family:var(--font-mono);font-size:var(--fs-sm);color:var(--muted)}
.browse-content-head__path{min-width:0;overflow-wrap:anywhere}
.browse-content-head__name{color:var(--text)}
.browse-content-head .bf-record__meta{margin-left:auto}
/* The card is the kit's record and its head is the record's row, so this page owns
   only the action group: a gap the kit cannot know, and the one line a phone keeps
   instead of a wrapped stack of buttons. */
.browse-head-actions{display:flex;align-items:center;gap:6px;flex-wrap:wrap;min-width:0}
/* The head's one menu. The panel hangs off the head's right edge rather than off the trigger's:
   the row wraps on a phone, so a trigger that lands at a line's left end would put a panel anchored
   to it off the window's left edge. Below a bar it is six pixels of air, and it floats because it
   is drawn over a card that is still being read. */
.browse-page .bf-record__head{position:relative}
.browse-menu{display:inline-flex}
.browse-menu__trigger{list-style:none;font-size:var(--fs-md)}
.browse-menu__trigger::-webkit-details-marker{display:none}
.browse-menu[open] .browse-menu__trigger{border-color:var(--accent);background:var(--accent-soft)}
.browse-menu__list{position:absolute;top:100%;right:0;z-index:5;display:flex;flex-direction:column;gap:2px;min-width:11rem;max-width:calc(100vw - 2*var(--space-4));margin-top:6px;padding:var(--space-1);border:1px solid var(--border);border-radius:var(--radius-md);background:var(--raised);box-shadow:var(--shadow-2)}
/* Explicit: a display on the panel out-ranks the way a closed disclosure hides its own contents
   wherever the browser does not clip them through ::details-content. */
.browse-menu:not([open]) .browse-menu__list{display:none}
.browse-menu__list>.bf-btn{width:100%;text-align:left}
.browse-page .bf-record__meta{font-variant-numeric:tabular-nums}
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
.bf-record,.bf-code,.bf-md,.browse-listing{height:auto!important;max-height:none!important;overflow:visible!important}
}
/* The document's column, and the one edge its text starts on. Two widths, because a code review
   wants the code wide and a paragraph wants a line a reader can follow: the column is the page's to
   give, the prose is capped inside it, and nothing is centred on its own axis — a fence's code and
   the paragraph above it share one vertical, which is the line a reviewer scans. */
/* The fence's ink is that vertical because the kit makes it so: the fence's frame hangs into the
   card's gutter by its own 2px rule and 16px of padding, so the plane bleeds and the code does not
   (components/prose.ts owns the arithmetic; this page only has to leave the gutter wide enough). */
/* The facts ride the record's own head, beside the title: the pane's row above the document went with
   the breadcrumbs, so a file states what it is once and in one place. */
@media (min-width:2000px){
/* 148 columns of 13px mono: a listing reads without a horizontal scroll, and past this it looks
   sparse more than it looks roomy. A document keeps its prose measure: a wider card is the ribbon
   again, and a reader's line does not grow with the screen. */
.browse-page:not(.browse-doc){--column:1200px}
}`);
