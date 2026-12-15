/**
 * The browse pages' stylesheet: the shared Bytefly shell and components, then
 * the page-only `browse-*` rules layered on top.
 *
 * Kept apart from `html.ts` so the renderers stay a renderer and the CSS stays
 * findable as one block; the `bf-*` kit itself lives in `lib/web`.
 */

import { pageSheet } from "@gavin-hu/pi-bytefly/lib/surface/web/sheet.ts";
import { collapsedShell } from "@gavin-hu/pi-bytefly/lib/surface/web/shell.ts";
import { RAIL_CSS } from "../../shell/rail.ts";
import { CODEBASE_NARROW_PX } from "../../shell/views.ts";

/** The page's own rules, apart from the sheet they are placed in, so a reader can hold them alone. */
export const BROWSE_RULES = `${RAIL_CSS}
.browse-git{font-family:var(--font-mono)}
/* The quick-open wears the kit's prompt line and rides the header's control row, as the board's
   filter does: it is the page's one control, and the tree below it is only rows. */
#quick-open{gap:var(--space-2)}
.browse-bar{gap:var(--space-3)}
.browse-bar .bf-field{width:15rem}
/* The tree's fold control sits in the rail's foot, above the list's own scroll box: the foot is the
   one box that never scrolls away, and a control over the whole list belongs there. */
.bf-tree__fold{width:100%}
/* The twisty sits beside the row rather than inside it, because the row is one link now: the item is
   a two-column grid, the row takes what is left, and the children span both columns under them. */
.bf-tree li{display:grid;grid-template-columns:12px minmax(0,1fr);align-items:center;column-gap:6px}
.bf-tree li>ul{grid-column:1/-1}
.bf-tree li[data-error]>.cb-rail-row{color:var(--danger)}
/* The tree's rows are the shell's, and they sit on the listing's own type rather than the card's. */
.bf-tree .cb-rail-row{padding:3px 6px;background:none;border:0;border-radius:var(--radius-sm);font:inherit}
.bf-tree .cb-rail-row:hover,.bf-tree .cb-rail-row:focus-within{background:var(--accent-soft)}
.bf-tree .cb-rail-row[aria-current]{background:var(--accent-soft);color:var(--text);font-weight:var(--fw-semibold)}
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
/* The page's own gutter on the pane. The pane zeroes its padding for the pages that bring a card and
   a listing brings none, so without this the title and the table sit flush on the rail's rule. Same
   gutter as the shell's rows, so a card and a table share one inset. There is no head row above the
   pane any more, so the shell's chrome row is gone from both sides and the air the document needs
   sits on the content it heads.
   No column is declared: the kit states no measure and this page states none either, so a listing,
   a document and a code panel all read across the pane. The 2k step that capped a listing at 1200px
   went with the cap — a measurement a reader could only meet by scrolling less. */
.browse-page{padding:0 var(--space-6) var(--space-5)}
.browse-page .bf-pane__content{padding-top:var(--space-5)}
/* A document fills the card the pane gives it, and a fence or a table fills the same line — the two
   widths this page used to declare (a reading measure and a wide one) are the kit's levers for a page
   that wants them, and this page asks for neither. */
/* A file's header: where it is, then what it is, on the shell's row above the card. It spans the
   content box's two edges because the card below does: the gutter is the main element's, so the row
   states no inset of its own — and no hairline either, because the card below already draws the
   frame's edge. The kit sizes this row as a chrome band; a file names itself in one line, so the row
   takes its own height and the card follows it closely instead of after a band and a gap. */
.browse-file .bf-pane__head{min-height:0;padding:var(--space-3) 0 var(--space-2);border-bottom:0}
.browse-file .bf-pane__content{padding-top:var(--space-3)}
/* A Markdown page is flat: no card frame, no raised plane, no duplicate head row. Its content sits
   straight on the canvas under the pane head's path row (the page's one h1), closed by a 2px rule,
   and the document carries no inline padding of its own so its text aligns with the path above.
   Non-Markdown file pages keep their card, its head row and its plane. */
.browse-markdown .bf-pane__head{box-shadow:inset 0 -2px 0 var(--border)}
.browse-markdown .bf-pane__content{padding-top:0}
.browse-markdown .bf-md{padding-inline:0;padding-block:var(--space-4) var(--space-6)}
.browse-content-head__title{margin:0;font:inherit}
.browse-content-head{display:flex;align-items:baseline;flex-wrap:wrap;gap:var(--space-3);margin:0;min-width:0;font-family:var(--font-mono);font-size:var(--fs-sm);color:var(--muted)}
.browse-content-head__path{min-width:0;overflow-wrap:anywhere}
/* Every folder in the path is a page, so every crumb is a link and wears the reset's link colour; the
   leaf is the file, and it wears the ink the card's title wears. */
.browse-content-head__dir{color:var(--muted)}
.browse-content-head__dir a:hover,.browse-content-head__dir a:focus-visible{text-decoration:underline}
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
/* A Markdown page's actions ride the control row, so the menu's absolute panel hangs off the
action group's own right edge rather than off the card that is no longer there. */
.browse-bar .browse-head-actions{position:relative}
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
}`;

/**
 * The kit's four layers, then the page-only `browse-*` rules.
 *
 * The collapse is re-stated at the page's own width: the shell ships it at 860, and the page folds at
 * 900 because the diff does — one page, one fold, whichever drawing a reader is in. It is emitted in
 * the page layer, which is the only layer that can beat the shell's.
 */
export const BROWSE_CSS = pageSheet(`${BROWSE_RULES}
${collapsedShell(CODEBASE_NARROW_PX)}`);
