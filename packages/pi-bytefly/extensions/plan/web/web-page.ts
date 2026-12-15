/**
 * HTML shell for the browser plan review (pure string building).
 *
 * The page is intentionally inert: it carries no plan text in its markup and
 * no inline script. Everything the review needs travels in one JSON data
 * island (`<script type="application/json">`), and `/client.js` renders it
 * with DOM text nodes, so plan- and comment-authored text is never parsed as
 * HTML. The client is a module: it imports the kit it needs from `/kit/`, so
 * the page's script and the bodies it calls are fetched separately and both
 * under this page's base. `<` is escaped in the island so a plan containing
 * `</script>` cannot close the tag.
 *
 * It shares the Bytefly shell, components, and syntax colours with
 * `file-browse` through `lib/web`; the server sets the CSP header, and the
 * page loads only same-origin scripts.
 */

import { raw } from "@gavin-hu/pi-bytefly/lib/base/html.ts";
import { keysSheet, liveChip, reloadChip, tabTitle } from "@gavin-hu/pi-bytefly/lib/surface/page/atoms.ts";
import { tabStrip } from "@gavin-hu/pi-bytefly/lib/surface/page/tabs.ts";
import { pageFrame } from "@gavin-hu/pi-bytefly/lib/surface/page/frame.ts";
import { coarsePointer, hoverless, motionAllowed } from "@gavin-hu/pi-bytefly/lib/surface/web/media.ts";
import { pageSheet } from "@gavin-hu/pi-bytefly/lib/surface/web/sheet.ts";
import {
	collapsedShell,
	SIDEBAR_COLLAPSE_MAX,
	WEB_LAYER_CSS,
	WEB_NOTES_CSS,
	WEB_NOTES_ROWS_CSS,
} from "@gavin-hu/pi-bytefly/lib/surface/web/shell.ts";
import { approveDialog, confirmDialog, refineDialog } from "./web-confirm.ts";
import { reviewKeys } from "./web-keys.ts";
import { finishBlock, reviewFacts } from "./web-outline.ts";
import { pageWords, type ReviewPageData } from "./web-payload.ts";

// The island's two types live with the code that builds it (`web-payload.ts`); they are
// re-exported here because a page's data and the page's markup are read from the same
// imports in every caller, and two declarations of one island is how its halves drift.
export type { ReviewOutlineItem, ReviewPageData } from "./web-payload.ts";

/**
 * Viewport width, at and below which the review's outline collapses above the review.
 *
 * The review keeps the shell's collapse at its own width: its outline is long and its document
 * needs the height, so the band arrives earlier than the shell's sidebar does on browse.
 */
export const PLAN_COLLAPSE_MAX = 1180;

/**
 * Viewport width, at and below which the control row folds sharing and closing behind one
 * control.
 *
 * The row holds four actions and a phone holds none of them comfortably: two are what a reader
 * came to do, and the other two can wait behind a menu that opens over the document rather than
 * growing a header that already owns 174px of the screen.
 */
export const MORE_ACTIONS_MAX = 640;

/** Page styles: the kit's four layers, then the review's own rules. */
export const REVIEW_CSS = pageSheet(
	`${WEB_NOTES_CSS}
${WEB_LAYER_CSS}
/* The document is the kit's Markdown body: text reads at the kit's measure, data may take the wide
   column, and this page adds the rail's gutter to the one box that carries it. --review-measure is
   this page's name for the kit's wide width, so the promise and the comment threads line up with
   the document without a second number. */
.bf-review{--review-measure:var(--measure-wide);--review-rail:26px;--review-gutter:34px;flex:1 1 auto;padding:var(--space-5) var(--space-6) 120px}
/* The document is the kit's Markdown body: one prose vocabulary for every page that renders a
   file. Only its box is this page's — the measure comes from the blocks, which keep the comment
   rail in their gutter, and the scroll box stays the shell's main pane. */
.bf-review.bf-md{overflow-x:hidden;overflow-y:auto}
/* Sticky header: the kit's toolbar says who the page is of and how it is doing, and the
   control row under it holds the page's own actions (the kit's shape; see lib/surface/web/README.md). */
/* The subject is the plan's title, so it is read from its head — the kit cuts a path's head, and a
   title ends in nothing. The kit's ink is a path's (13px mono, --dim); here the line is the page's
   name, the loudest thing in the row after the mark, and the path ink stays in the footer (#1676). */
.review-bar .bf-context--subject{direction:ltr;text-align:left;font:var(--fw-semibold) var(--fs-base)/20px var(--font-ui);color:var(--text)}
/* The review's state sentence is longer than a stream's, so the pill may shrink inside the
   toolbar instead of overflowing it. */
.review-bar .bf-live{max-width:100%}
/* A status sentence shares the facts zone with the chips: it holds one line, keeps the head,
   and disappears when there is nothing to say. paintStatus replaces the class, so the page
   styles it through the toolbar rather than wearing a class of its own. */
.review-bar .bf-status{max-width:42ch;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.review-bar .bf-status:empty{display:none}
/* The control row gives the kit's new target its air back: #1702 raised a plain button's floor to
   24px for a finger, which grew this row by 2px and the document start with it (#1708). The button
   keeps its 24 — the page takes the pixels out of the row's own padding, 5 to 4, so the phone's
   document begins at 224 again and the fold's 44 target and the band's one row are untouched.
   The row reaches this page through the head's controlsClass hook, because a page may not state a
   rule for a shell zone (page-shell) and the row's height is the page's to spend. */
.review-ctl{padding-top:4px;padding-bottom:4px}
/* A tab's unsent notes are marked on the door that would file them: the mark takes the button's own
   ink, so it reads on the surface plane and on the primary one alike, and it is a shape rather than a
   statement — the sentence behind it is the button's description (#save-unsaved), which is what a
   reader who cannot see a dot hears (#1739). */
.review-save__dot{margin-right:4px}
/* The finish block: what this page's own decisions do, in the reader's role. No frame — it sat in the
   rail's head as the only boxed thing on the page, above the outline it exists to show (#1680). */
.review-finish{margin:0 0 var(--space-2);padding:0;color:var(--muted);font-size:var(--fs-xs);line-height:var(--lh-snug)}
.review-finish strong{color:var(--text);font-weight:var(--fw-semibold)}
/* Review panel: the facts that role is owed, the view switch with its caption and count, the
   reader's finish block, the section outline, then the keys. */
.review-panel{display:flex;flex-direction:column;gap:var(--space-3);padding:var(--space-4) 0 var(--space-2)}
/* The rail is two parts: what a reader can still reach with the outline shut — the facts, the
   switch and its count, the finish block — and then the sections list they fold away. The shell
   collapses the sidebar into a band at 1180, so while the list owned the switch a folded list
   took the filter with it: the count then read as a shorter plan rather than a filtered one.
   The parts are parted by air and nothing else: the head closes on its own padding, because a
   rule under the finish block read as a box drawn around it rather than as a seam. */
.review-panel--head{padding-bottom:var(--space-3)}
/* The shell closes a rail's head with a rule; here the finish block is a card of its own, and a rule
   under it read as that card's second edge. The air parts the rail's two parts instead (card 1515). */
.bf-rail__head:has(.review-panel--head){border-bottom:0}
/* One 12px inset for the rail's three parts: the page sets it on its own rail, and the shell's
   head, list, foot and band summary read it. */
#review-sections{--rail-inset:var(--space-3)}
/* The kit's open glyph reads the sidebar's own open attribute; here the disclosure is the nested
   list, and above the collapse the summary is hidden either way. */
/* The facts are the rail's state, so they lead it: the progress a reader is here to read is the
   first thing in the column, not a muted line under three lines of help. Both rows share one
   geometry — a whole label, a value flush right, and never a second line: the step group used
   to wrap alone at 260px, which drew a 51px row beside the comment's 20px one. */
.review-facts{display:flex;flex-direction:column;gap:var(--space-2)}
.review-fact{display:flex;flex-wrap:nowrap;align-items:center;justify-content:space-between;gap:var(--space-2);min-width:0;font-size:var(--fs-sm);color:var(--muted)}
/* The label is one word or two, never a column: squeezed by the value beside it, it broke
   "Plan steps" over two lines. It holds its line, and the value stays beside it. */
.review-fact>span:first-child{flex:0 0 auto;white-space:nowrap}
.review-fact__value{color:var(--text);font-family:var(--font-ui);font-variant-numeric:tabular-nums}
/* The count of what the view hid, beside the switch that hid it: a filtered plan that reads
   as a short one is the defect, and this is the fact that undoes it. */
.review-note{margin:0;color:var(--muted);font-size:var(--fs-xs);line-height:var(--lh-relaxed)}
/* The reason a view is off is a sentence of its own, not a suffix: the line under the switch says what
   the view hid, and this says why a segment cannot be pressed. They sat in one paragraph separated by
   a space and read "33 hidden No earlier review of this plan to compare against". */
#review-view-why{display:block;margin-top:2px}
.review-note[hidden]{display:none}
/* The rail leaves the switch 208px, and three segments at 12px a side need 260: one row instead of a
   second line for "Comments", at 8px a side. */
#review-view{flex-wrap:nowrap}
#review-view .bf-tabs__item{padding-left:8px;padding-right:8px}
.review-nav{min-width:0}
/* The caption is the list's first row: the same 32px rhythm, a token line height. */
.review-nav__title{display:flex;align-items:center;min-height:32px;margin:0;font:var(--fw-semibold) var(--fs-sm)/var(--lh-snug) var(--font-ui);color:var(--muted)}
.review-nav ul{list-style:none;margin:0;padding:0}
.review-nav a{display:flex;align-items:center;gap:var(--space-2);min-height:32px;padding:0 8px;border-radius:var(--radius-sm);color:var(--muted);font-size:var(--fs-sm);line-height:var(--lh-snug)}
/* A hover is a wash beside the current row, not the current row's own paper: the accent wash marks
   what is selected, and the accent on it was the same 4.27:1 the pressed segment wore. */
.review-nav a:hover{background:var(--surface);color:var(--text);text-decoration:none}
.review-nav a[aria-current="true"]{background:var(--accent-soft);color:var(--text);font-weight:var(--fw-semibold)}
.review-nav__link{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
/* One row height, not a spine (card 1631 reverses 1515): the outline is a list to navigate and the
   size is the number beside the name, so every row keeps one rhythm instead of drawing each
   section's length as its height. */
.review-nav__size{flex:0 0 auto;margin-left:auto;font:var(--fs-xs) var(--font-ui);color:var(--muted);font-variant-numeric:tabular-nums}
.review-nav a[aria-current="true"] .review-nav__size{color:var(--text)}
.review-nav__count{flex:0 0 auto;min-width:18px;padding:0 5px;border-radius:var(--radius-pill);background:var(--accent-soft);color:var(--text);font:var(--fs-xs)/18px var(--font-ui);text-align:center}
/* A section that shrank since the last review: how many blocks it no longer holds. A quiet fact
   like the size number — no plane of its own, --muted on the row and --text when the row is
   current — because "--muted on --accent-soft" measured 4.20:1 on the rail in dark. */
.review-nav__removed{flex:0 0 auto;min-width:18px;padding:0 5px;color:var(--muted);font:var(--fs-xs)/18px var(--font-ui);text-align:center}
.review-nav a[aria-current="true"] .review-nav__removed{color:var(--text)}
.review-changed{flex:0 0 auto;width:6px;height:6px;border-radius:50%;background:var(--accent)}
.review-nav .lvl-2 a{padding-left:18px}
.review-nav .lvl-3 a{padding-left:30px}
.review-nav .lvl-4 a,.review-nav .lvl-5 a,.review-nav .lvl-6 a{padding-left:42px}
/* The revision chip and its list: one control beside the plan's path, a panel over the document, and
   nothing that moves the row it is in. Drawn hidden; the client shows it only when the plan keeps a
   revision. The panel opens upward and to the right of the chip, because the chip sits at the
   footer's left end — a right-aligned panel would run off the window (#1740). */
.review-rev{position:relative;flex:0 0 auto}
.review-rev__open{cursor:pointer;list-style:none;white-space:nowrap}
.review-rev__open::-webkit-details-marker{display:none}
.review-rev__list{position:absolute;left:0;bottom:calc(100% + var(--space-2));z-index:20;min-width:180px;max-height:min(320px,40vh);overflow-y:auto;margin:0;padding:var(--space-2);list-style:none;display:flex;flex-direction:column;gap:var(--space-1);background:var(--surface);border-radius:var(--radius-card);box-shadow:var(--shadow-2)}
.review-rev__list .bf-btn{width:100%;justify-content:flex-start}
/* The notes column's head is a row, not a paragraph: the band's 44px, the cards' 12px edge, a label
   like the rail's caption, the live count in the accent badge, and the door at its end. The row is
   the page's own title: the shell's head has no padding, so this is the whole inset. */
.review-notes__title{display:flex;align-items:center;gap:var(--space-2);width:100%;min-height:44px;padding:0 var(--space-3);margin:0;font:var(--fw-semibold) var(--fs-sm)/var(--lh-snug) var(--font-ui);color:var(--muted)}
.review-notes__title #note-add{margin-left:auto}
/* The split beside the list's length, from the same tally the rail's fact reads; hidden when empty, because a flex gap would still part it (#1674). */
#notes-count{min-width:18px;padding:0 5px;border-radius:var(--radius-pill);background:var(--accent-soft);color:var(--text);font:var(--fs-xs)/18px var(--font-ui);text-align:center}#notes-open{margin-left:4px;color:var(--muted);font:var(--fs-xs) var(--font-ui);font-variant-numeric:tabular-nums}#notes-open:empty{display:none}
/* A thread's cards take the head's edge, not the shell's 16: one axis for the column. */
#review-notes .bf-comments{padding-left:var(--space-3);padding-right:var(--space-3)}
/* A comment field under 16px makes iOS zoom the whole page on focus. The kit's textarea inherits
   the document's body size, so this page names the one size a field on a phone needs. */
.bf-composer .bf-textarea,.bf-comment .bf-textarea{font-size:16px}
/* A card whose words scrolled out of the pane says which way they went: pinned to that edge it is
   still the reader's, and it does not read as a comment on the lines under it. */
.bf-composer__pin{margin:6px 0 0;font:var(--fs-xs) var(--font-ui);color:var(--muted)}
/* Sharing and closing are the two actions a narrow page can afford to put away — a comment in a
   served sheet is shipped text, so it names the role rather than a button's words. Above 640 the
   details is transparent, so the row is still every action it was; at and below it, the panel
   opens over the document rather than growing a header that already owns 174px of a phone. */
/* An open details is what makes its children laid out at all: a closed one hides them whatever
   their display, so the wide row keeps it open and the client shuts it on a phone. The pair inside
   it is a group of its own, so it carries the row's gap: as one display:contents child of the flex
   row the two buttons were a single anonymous item, and the gap landed beside the pair rather than
   between them. */
.review-more[open]{display:contents}
.review-more__summary{display:none}
.review-more__panel{display:flex;gap:var(--space-2)}
@media (max-width:${MORE_ACTIONS_MAX}px){
.review-more[open]{display:block;position:relative}
.review-more__summary{display:inline-flex;align-items:center;gap:var(--space-2)}
.review-more__summary::after{content:"\\25BE"}
.review-more>.review-more__panel{display:none}
.review-more[open]>.review-more__panel{display:flex;flex-direction:column;gap:var(--space-2);position:absolute;right:0;top:calc(100% + var(--space-2));z-index:2;min-width:190px;padding:var(--space-2);border:1px solid var(--border);border-radius:var(--radius-md);background:var(--raised);box-shadow:var(--shadow-2)}
.review-more[open]>.review-more__panel .bf-btn{justify-content:flex-start}
}
/* The reader's shortcut switch: the sheet documents the keys, so its off state is a row
   under them rather than a setting elsewhere. The list dims; the buttons still act. */
.bf-keys__toggle{display:flex;align-items:center;gap:var(--space-2);margin:var(--space-2) 0 0;padding:var(--space-2) 0 0;border-top:1px solid var(--border);color:var(--muted);font:var(--fs-sm) var(--font-ui);cursor:pointer}
.bf-keys__toggle input{accent-color:var(--accent);margin:0}
.bf-keys--off{opacity:.55}
/* The promise, above the body: the same measure as the document, one line per check, its command
   indented under the claim it proves, and the exclusions and rejected alternatives dimmed rather
   than hidden — they are part of what a reader is agreeing to. */
.bf-promise{width:100%;max-width:var(--review-measure);margin:0 auto var(--space-3);padding:0 8px 0 var(--review-gutter);display:flex;flex-direction:column;gap:2px}
.bf-promise__row{display:flex;gap:var(--space-2);align-items:baseline;font:var(--fs-md)/1.5 var(--font-ui);color:var(--text)}
.bf-promise__row[data-kind="outcome"]{font-weight:var(--fw-semibold)}
.bf-promise__row[data-kind="exclusion"],.bf-promise__row[data-kind="alternative"]{color:var(--muted);font-size:var(--fs-sm)}
.bf-promise__mark{min-width:1ch;color:var(--success)}
.bf-promise__label{margin-top:var(--space-2);color:var(--muted);font:var(--fs-sm)/1.4 var(--font-ui)}
.bf-promise__sub{margin-left:calc(1ch + var(--space-2));color:var(--muted);font:var(--fs-sm)/1.4 var(--font-ui)}
.bf-promise__row[data-kind="exclusion"] .bf-promise__mark,.bf-promise__row[data-kind="alternative"] .bf-promise__mark{color:var(--muted)}
.bf-promise__text{overflow-wrap:break-word}
.bf-promise__run{margin-left:calc(1ch + var(--space-2));color:var(--muted);font:var(--fs-sm)/1.4 var(--font-ui)}
/* The thread hangs under the row it is about, indented with the sub-lines it sits beside. */
/* The document: the page's measure centred, with a comment rail in its left margin. The block is the
   page's column up to --review-measure, the same number the band and the threads cap at, so above
   that width all three stop growing together (#1720); the kit's own pair of caps stays removed
   (#1522), and the gutter holds the thread. */
.bf-review>.bf-block{position:relative;width:100%;max-width:var(--review-measure);margin:0 auto;padding:3px 8px 3px var(--review-gutter);border-radius:var(--radius-md);overflow-wrap:break-word}
/* The kit gaps one list from the next, which would put a blank line between every two steps: a
   run is drawn item by block, so its items sit flush and the gap belongs to the item that ends
   the run. */
.bf-review>.bf-block[data-kind="list"]>ul,.bf-review>.bf-block[data-kind="list"]>ol{margin:0}
.bf-review>.bf-block[data-run-end]>ul,.bf-review>.bf-block[data-run-end]>ol{margin:0 0 1em}
/* A line the file already spells as two cells — a claim and the proof that shows it, a mark and the
   path it changes — is drawn as a row rather than as prose: the proof is a column at the measure's
   right, never a suffix on the claim. The proof's column is its own text's width up to a 42% cap, so a
   claim is not held at 414px by a two-word verdict; past the cap the proof wraps inside it, which is
   the same collapse the terminal's review makes, because both read the primitive's own narrow form. */
.bf-row{display:grid;grid-template-columns:minmax(0,1fr) fit-content(42%);column-gap:var(--space-3);align-items:baseline}
.bf-row__cell{min-width:0;overflow-wrap:break-word}
.bf-row__cell--proof{color:var(--muted)}
/* A mark is a column watch, not a field: it sits at the left edge with the path beside it, one fact
   per row, and its colour is the change's own rather than the page's. */
.bf-row[data-primitive="by-mark"]{grid-template-columns:1.2em minmax(0,1fr);column-gap:6px}
.bf-row[data-primitive="by-mark"] .bf-row__cell--lead{color:var(--muted);text-align:center}
.bf-row[data-mark="+"] .bf-row__cell--lead{color:var(--success)}
.bf-row[data-mark="−"] .bf-row__cell--lead{color:var(--warn)}
.bf-row[data-mark="~"] .bf-row__cell--lead{color:var(--accent)}
/* A file group's head: the mark's word and how many rows it holds, above the first row of the group.
   It repeats the row's own colour so a reader scanning the list can tell the head from the paths under
   it, and it is drawn inside that first row, which is what makes a filtered view hide both together. */
.bf-filegroup{display:flex;align-items:baseline;gap:var(--space-2);margin:var(--space-2) 0 2px;font:var(--fs-sm) var(--font-ui);color:var(--muted)}
.bf-filegroup__label{color:var(--text)}
.bf-filegroup__count{font-variant-numeric:tabular-nums}
.bf-filegroup[data-mark="+"] .bf-filegroup__label{color:var(--success)}
.bf-filegroup[data-mark="−"] .bf-filegroup__label{color:var(--warn)}
.bf-filegroup[data-mark="~"] .bf-filegroup__label{color:var(--accent)}
@media (max-width:${MORE_ACTIONS_MAX}px){
.bf-row{grid-template-columns:minmax(0,1fr);row-gap:2px}
.bf-row__cell--proof{padding-left:2ch}
}
.bf-block[id]{scroll-margin-top:88px}
.bf-block__rail{position:absolute;left:0;top:6px;display:flex;flex-direction:column;align-items:center;gap:6px;width:var(--review-rail)}
.bf-block__add{appearance:none;width:24px;height:24px;min-width:24px;padding:0;border:1px solid var(--border);border-radius:var(--radius-pill);background:var(--surface);color:var(--muted);font:var(--fs-md)/1 var(--font-ui);cursor:pointer;opacity:0;transition:opacity var(--motion-fast) var(--motion-ease)}
.bf-block__add:hover{border-color:var(--accent);color:var(--accent)}
.bf-block:hover .bf-block__add,.bf-block:focus-within .bf-block__add,.bf-block--active .bf-block__add,.bf-block--commented .bf-block__add{opacity:1}
/* The badge is a label on the accent wash, so it takes the wash's own pairing — --text rather than
   the accent, which read 4.48 on the plane a block hovers to and 4 in the low fours on a raised one. */
.bf-block__count{display:inline-flex;align-items:center;justify-content:center;min-width:20px;height:20px;padding:0 5px;border-radius:var(--radius-pill);background:var(--accent-soft);color:var(--text);font:var(--fw-semibold) var(--fs-xs)/1 var(--font-ui)}
/* A block the last review did not hold: the one mark that says "read this line again". The
   rule sits at the text edge, inside the gutter the rail already reserves, so it cannot
   reflow the measure or collide with a comment badge. */
.bf-block[data-changed]{box-shadow:inset 2px 0 0 var(--accent)}
/* The half a moved block replaced, drawn above it from the words the last review showed. The view
   decides whether it is hidden (applyView, one walk), so a repaint keeps both halves and the All view
   keeps its height. The ink is --muted struck through with --dim: the quietest pairing that still
   reads as text rather than as an empty box. */
.bf-diff{margin:0 0 var(--space-2);padding-left:var(--space-3)}
/* No plane of its own: --surface is what a block hovers to, so an old half painted on it would
   dissolve into the card the moment the reader pointed at the block — the same collision card 1510
   fixed for a fence. The gutter rule and the struck ink are the two things that say what this is,
   and neither is a background a neighbour can erase. */
.bf-diff--old{box-shadow:inset 2px 0 0 var(--dim)}
.bf-diff__label{display:block;margin:0 0 2px;font:var(--fs-xs) var(--font-ui);letter-spacing:.04em;color:var(--muted)}
.bf-diff__body{color:var(--muted)}
.bf-diff__body *{text-decoration:line-through;text-decoration-color:var(--dim);text-decoration-thickness:1px}
/* A fence is its own plane and its lines are already a column: striking it would be a second grid
   over the first, so the old code keeps its words and loses only its weight. */
.bf-diff__body pre,.bf-diff__body pre *{text-decoration:none}
.bf-block:hover,.bf-block--active{background:var(--surface)}
.bf-block--active{box-shadow:inset 0 0 0 1px var(--border)}
/* The thread's box, for the one that still sits in the document: the composer's, under the block it
   was opened on. A thread that belongs to the notes column takes the shell's row rule instead. */
.bf-comments{display:flex;flex-direction:column;gap:8px;width:100%;max-width:var(--review-measure);margin:0 auto 14px;padding-left:var(--review-gutter)}
.bf-comments:empty{display:none}
.bf-comments--orphans{margin-top:26px;padding:var(--space-3) 0 0 var(--review-gutter);border-top:1px dashed var(--border)}
.bf-comments--orphans>p{margin:0 0 8px;color:var(--muted);font-size:var(--fs-sm)}
/* The comment is the kit's record: its body, rail, label and quote are the kit's, and this page
   adds only what its own card carries — the head row its controls sit in, the badge a moved note
   wears, and the quiet plane a settled one takes. */
.bf-comment__head{display:flex;align-items:center;gap:var(--space-2);margin-bottom:6px}
/* A note a refinement carried off its own block: muted, because the complaint is the guess, not the text. */
.bf-comment__spacer{flex:1 1 auto}
/* A settled note keeps its ink: the success left border, the "settled" word and the muted body
   carry the state, and dimming the 12px label to 72% put it at 3.12:1 (2.81:1 in light). */
.bf-comment--resolved .bf-comment__body{color:var(--muted)}
.bf-comment__resolved{font:var(--fw-medium) var(--fs-xs) var(--font-ui);color:var(--success)}
/* A note's actions wait for the reader, as the block's plus button does: opacity keeps the row's box and its tab stop, and a hover or the keyboard inside the card is what draws it (#1723). */
.bf-comment__actions{display:flex;gap:4px;opacity:0;transition:opacity var(--motion-fast) var(--motion-ease)}.bf-comment:hover .bf-comment__actions,.bf-comment:focus-within .bf-comment__actions{opacity:1}
/* What the note is, and what became of it: the two facts a refinement adds to a card. The intent is
   the agent's instruction, so it sits before the author and reads at the same weight as a label. */
.bf-note__intent{font:var(--fw-medium) var(--fs-xs) var(--font-ui);color:var(--accent);letter-spacing:.02em}
/* A note the reader has written and not sent: muted, because it is not in a round yet and the mark is
   the one word that says so. */
.bf-note__draft{font:var(--fw-medium) var(--fs-xs) var(--font-ui);color:var(--muted);letter-spacing:.02em}
.bf-note__outcome{margin-top:6px;font:var(--fs-xs) var(--font-ui);color:var(--muted)}
.bf-note__outcome[data-state="applied"]{color:var(--success)}
.bf-note__outcome[data-state="declined"]{color:var(--warn)}
/* The intent row: three answers, and the scope chip a refine widens. The chip is pushed to the far
   end so the three answers keep one width whatever the scope says. */
/* The row and its words: the pills in one line with the reach at the far end, and the kind's own
   sentence under them — the one place a reader is told what "Refine" asks for, at the moment the
   choice is theirs. */
.bf-intents{display:flex;flex-direction:column;gap:4px;margin:0 0 6px}
.bf-intents__row{display:flex;align-items:center;gap:4px}
.bf-intents__kinds{display:inline-flex;gap:4px}
/* The reach chip is gone with the kind it belonged to: a direction is the page's own dialog now
   (#1685), so the row is the record's two answers and nothing else. */
.bf-intent[aria-checked="true"]{border-color:var(--accent);color:var(--accent)}
/* Quiet, because it explains a control rather than competing with one, and it takes the row's own
   measure so it cannot push a pill onto a second line. */
.bf-intents__gloss{margin:0;font:var(--fs-xs) var(--font-ui);color:var(--muted);line-height:var(--lh-snug)}
/* A quote is read at the record's own line height, not the document's: it is one line of context. */
.bf-comment__body{line-height:var(--lh-snug)}
.bf-composer{margin:0}
.bf-block--composing .bf-block__add{opacity:0}
${collapsedShell(
	PLAN_COLLAPSE_MAX,
	`/* The band is one row shut: the fold owns the whole rail now, so its summary carries the state
   the rail showed above it — the pressed view and both counts — and one tap brings the head panel
   and the outline back. Sticky, because a long outline would otherwise scroll the only way to shut
   it off the top of the band. 44px is the touch target; the desk keeps its own rhythm because
   this rule lives in the collapse. */
.review-sections__name{flex:1 1 auto;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--text);font-weight:var(--fw-medium)}
.review-band{display:flex;flex:0 0 auto;align-items:center;gap:var(--space-1)}
.review-band__chip{padding:0 6px;border:1px solid var(--border);border-radius:var(--radius-sm);background:var(--surface);color:var(--text);font:var(--fs-xs)/20px var(--font-ui);font-variant-numeric:tabular-nums}
.review-band__chip:empty{display:none}
/* The view is the one chip that is a state rather than a count, so it wears the selected row's
   own paper: --text on --accent-soft, the pairing #731 moved the rail's labels onto. */
.review-band__chip--view{background:var(--accent-soft);font-weight:var(--fw-semibold)}
.review-panel{padding:var(--space-2) var(--space-1) var(--space-3)}
/* The band's summary is the shell's 16, so the head's panel takes 4 inside the head's 12: the two
   parts of the band share one edge. */
/* The band's head is a picker, not a page: the switch keeps a rail's width instead of stretching. */
.review-panel--head #review-view{max-width:26rem}
.review-facts{flex-direction:row;flex-wrap:wrap;gap:var(--space-3) var(--space-5)}
/* The disclosure names the outline, so the panel's own title would be the same word twice. */
.review-nav__title{display:none}
/* One section per row, indented by level: the flat wrap it replaces was a cloud of eight equal
   words with no hierarchy, and the desk's indents are the hierarchy the band was throwing away.
   The fold's own order is #731's — state, then the outline — under one sticky row, so opening it
   shows the state block and as much list as the capped band leaves, and scrolling the band moves
   the list up under the row that shuts it. */
.review-nav ul{display:block;margin:0}
.review-nav a{min-height:44px;padding-top:0;padding-bottom:0;align-items:center}`,
)}
/* The notes' rows come after the collapse, which states two of them at its own width: a later word
   is what gives the pane its 45% and the notes their 55%. */
${WEB_NOTES_ROWS_CSS}
/* A tablet in landscape keeps the column at 1024 but not the mouse: the rows are the target a
   thumb needs whether the shell has collapsed or not. One rule, outside the desk's own rhythm —
   the base row is 32, so this only raises it to 44. */
${coarsePointer(".review-nav a{min-height:44px;padding-top:0;padding-bottom:0;align-items:center}")}
/* The rest of a finger's targets (#1678). The block's plus button keeps its 24px disc: it sits in a
   26px rail with a 34px gutter in front of the text, so a 44px disc would sit on the first 10px of
   the sentence it comments on. Its hit area grows instead — the ring reaches over the gutter, where
   nothing is written — and the ink, its radius and the text's margin are all unchanged. The four
   below are boxes with room to grow, so they grow. The chrome's two buttons are the kit's own now
   (#1691): .bf-btn--icon states the finger's 44 in the components layer, beside the 30 a mouse
   keeps, so a page restating it here would be a second answer to one question. */
${coarsePointer(
	`.bf-block__add{position:relative}
.bf-block__add::after{content:"";position:absolute;inset:-10px}
.bf-comment__actions .bf-btn,#note-add,.review-more__summary,.bf-tabs__item{min-height:44px}`,
)}
@media (max-width:${SIDEBAR_COLLAPSE_MAX}px){
.bf-review{padding:var(--space-4) 18px 80px}
}
/* The toolbar keeps the kit's row at every width: the subject takes a row of its own when
   the line cannot hold it, and the page's actions stay in their own bar. */
/* The row's left half says where the reader is: one line, mono and quiet — a fact, not a control, so
   it takes no tab stop and never competes with the verbs at the row's other end. It takes the row's
   free width: capped at 24ch it read "§ Cache the price tabl…" with ~600px empty beside it (#1679),
   and the full name is its title attribute, which the painter has always set. */
.review-where{flex:1 1 auto;min-width:0;flex-wrap:nowrap;align-items:center}
.review-where__role{font:var(--fw-semibold) var(--fs-xs) var(--font-ui);color:var(--muted)}
#reading-section{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font:var(--fs-xs) var(--font-mono);color:var(--muted)}
#reading-section:empty{display:none}
${motionAllowed(".bf-block{transition:background var(--motion-fast) var(--motion-ease)}")}

${hoverless(".bf-block__add{opacity:1}\n.bf-comment__actions{opacity:1}")}
/* On paper the document is the whole page: no comment rail to hover, no composer,
   no reading progress, and the comments stay with the blocks they belong to. */
@media print{
.bf-review{padding:0}
.bf-review>.bf-block{padding:0 0 6px}
.bf-block__rail,.bf-composer,.bf-block__add,.bf-tabs--fill,.review-note{display:none}
/* A printed review is the whole plan, never the view the reader had on screen: the
   base layer's hidden rule is !important, so the un-hide has to be too, and a thread
   the filter hid on screen goes back under its block. */
.bf-block[hidden]{display:block!important}
.bf-comments[hidden]{display:flex!important}
.bf-block:hover,.bf-block--active{background:none;box-shadow:none}
/* The refine dialog's field: the kit's own textarea, under a label the dialog's sentence introduces,
   so the direction a reader types is a field with a name rather than an anonymous box (#1685). */
.bf-dialog__label{display:block;margin:0 0 6px;color:var(--muted);font:var(--fs-sm) var(--font-ui)}
.bf-dialog__text{min-height:88px}
.bf-comments{padding-left:0}
/* The band keeps the screen's rail in its own rule, so paper owes it the same cut the blocks and the
   threads take above: without it a printed promise sits 34px right of the body it belongs to (#1720). */
.bf-promise{padding:0 0 var(--space-3)}
.bf-comment{break-inside:avoid}
}`.trim(),
);

/**
 * Render the review page for `data`. The markup is a fixed shell; the client
 * fills every dynamic field, so this function is the only place that needs the
 * JSON-island escaping.
 */
export function renderReviewPage(data: ReviewPageData): string {
	const island = JSON.stringify(data).replace(/</g, "\\u003c");
	// One table for the page's own words, chosen by the language the island was built with: a reader
	// meets each door and the sentence under it in one language, or in none of them.
	const words = data.words ?? pageWords("en");
	const hasOutline = data.outline.length > 0;
	// The panel is the reader's own: the comment count, and the plan's step progress, because
	// approval seeds it and a viewer is reading the same steps. The switch and the outline are
	// the plan's, so every role gets them.
	// The rail is one fold, not a head above a fold: a 1180-wide window used to spend 170px of its
	// band on chrome no reader could put away, so the head joined the outline inside the details.
	// The summary carries what the rail showed above it — the pressed view and both counts — which
	// is the row a shut band costs, and the chips are painted from `web-client.ts` beside the
	// rail's own facts. At the desk the summary is the kit's hidden element and the details is
	// open, so the rail is unchanged there.
	// The rail's three parts: the shell's head carries the facts and the switch (so the band keeps
	// them), the list is the outline, and the foot is the key row. The band's one row is the summary.
	const railHead = hasOutline
		? `<div class="bf-panel review-panel review-panel--head">
${reviewFacts(data)}
${tabStrip({
	mode: "filter",
	id: "review-view",
	label: "Show in the plan",
	caption: "Show in the plan",
	selected: "all",
	items: [
		{ label: "All", value: "all" },
		{ label: "Changed", value: "changed" },
		{ label: "Comments", value: "comments" },
	],
})}
<p class="review-note" id="review-note"><span id="review-note-view" aria-live="polite"></span> <span id="review-view-why" hidden></span></p>
</div>`
		: undefined;
	const railList = `<nav class="review-nav" aria-labelledby="outline-title"><p class="review-nav__title" id="outline-title">Sections</p><ul id="outline-list"></ul></nav>`;
	const band = `<span class="review-sections__name">Sections</span><span class="review-band"><span class="review-band__chip review-band__chip--view" id="band-view">All</span><span class="review-band__chip" id="band-steps"></span><span class="review-band__chip" id="band-comments">0</span></span>`;
	// The plan's own history, beside the plan's own name: a revision is a property of the file, and the
	// header carries the page's condition (#1740).
	const revChip = `<details class="review-rev" id="rev-menu" hidden><summary class="bf-btn review-rev__open" id="rev-open" aria-label="Compare with an earlier revision">rev \u25be</summary><ul class="review-rev__list" id="rev-list"></ul></details>`;
	const isOwner = data.role === "owner";
	const isViewer = data.role === "viewer";
	const approveButton = data.canApprove
		? `
<button type="button" class="bf-btn bf-btn--primary" id="approve" data-keyshortcut="a">${words.approve}</button>`
		: "";
	// A viewer's page writes nothing, so it gets no save control of either kind — and the bar
	// itself is left out below when every control in it is absent.
	// The row's verbs are one ladder, strongest disposition first: run it, change it, send these
	// notes. Refine sits between approve and save for that reason, and it is the one a reader who
	// may only comment still gets — a direction needs no approval (#1685).
	const refineControl = isViewer
		? ""
		: `<button type="button" class="bf-btn" id="refine" data-keyshortcut="r"><span class="review-door__word">${words.refine}</span></button>`;
	// A tab's unsent notes are marked on the control that would send them, not spelled out in the
	// header chip: the mark belongs beside the verb it is about, and the sentence behind it is the
	// button's own description rather than a second thing a reader has to read (#1739).
	const saveControl = isOwner
		? `<button type="button" class="${data.canApprove ? "bf-btn" : "bf-btn bf-btn--primary"}" id="save" data-keyshortcut="s" aria-describedby="save-unsaved"><span class="review-save__dot" aria-hidden="true" hidden>\u25cf</span><span class="review-door__word">${words.save}</span></button><span class="sr-only" id="save-unsaved">${words.unsaved}</span>`
		: "";
	const closeControl = isOwner
		? `<button type="button" class="bf-btn" id="cancel" data-keyshortcut="Escape">${words.back}</button>`
		: "";
	// Closing is the one action a phone puts behind a second control: the details is
	// transparent above 640 (see REVIEW_CSS), so the wide row keeps the button, and below it
	// the menu opens over the document instead of growing the header.
	const aside = closeControl;
	const moreControl =
		aside === ""
			? ""
			: `
<details class="review-more" id="review-more" open>
<summary class="bf-btn review-more__summary" aria-label="${words.more}">${words.more}</summary>
<div class="review-more__panel">${aside}</div>
</details>`;
	const controls = `${approveButton}${refineControl}${saveControl}${moreControl}`;
	// The row's left half: the section the reader is in, and — on a page a shared link opened, where
	// there are no verbs at all — whose it is. An owner above the first heading has nothing to say yet,
	// so the span fills on the client's first pass and the row keeps its actions alone until then.
	const where =
		hasOutline || isViewer
			? `<div class="bf-app__group review-where">${isViewer ? `<span class="review-where__role">${words.viewOnly}</span>` : ""}<span id="reading-section" aria-live="off"></span></div>`
			: "";
	// The kit owns the actions group, so the page writes the controls inside it rather than
	// styling its own row: `bf-app__actions` carries the right-end push that `controlsClass` used
	// to spell here.
	const actions = controls === "" ? "" : `<div class="bf-app__actions">${controls}</div>`;
	const row = `${where}${actions}`;
	// One name for the page, and one word: the tab and the lockup say `plan` for both roles. The role says
	// who is looking where it belongs — the row's left half, the finish block, the dialogs (#1738).
	const pageName = "plan";
	const tail = `${keysSheet(reviewKeys(data.role, data.canApprove))}
${isViewer ? "" : confirmDialog()}
${isViewer ? "" : refineDialog()}
${data.canApprove ? approveDialog(data.approval, data.notes.filter((placed) => placed.note.draft !== true).length) : ""}
<script type="application/json" id="review-data">${island}</script>
<script type="module" src="${data.base}/client.js"></script>`;
	return String(
		pageFrame({
			doc: { title: tabTitle(pageName, data.title), css: REVIEW_CSS, base: data.base },
			// The review's own widths are below the shell's 860: its band, its notes row and its More
			// menu are a phone's layout, so the shell's "needs a wider window" sentence would be false.
			widthWarning: false,
			head: {
				product: pageName,
				subject: { id: "plan-title", label: data.title, title: data.path },
				facts: raw(`${liveChip({ id: "review-state", label: "connecting\u2026" })}
${reloadChip({ title: isViewer ? "Reload to read the plan again" : "Reload to review the plan again" })}
<span class="bf-status" id="status"></span>
<p class="sr-only" id="review-announce" role="status" aria-live="polite"></p>`),
				controls: row === "" ? undefined : raw(row),
				identityClass: "review-bar",
				// The control row is the page's own row, and the page spends 2px of its padding here (#1708).
				controlsClass: "review-ctl",
			},
			body: {
				...(hasOutline
					? {
							rail: {
								id: "review-sections",
								label: "Plan sections",
								summary: raw(band),
								head: raw(railHead ?? ""),
								list: raw(railList),
								foot: raw(finishBlock(data.role, data.canApprove, words)),
							},
						}
					: {}),
				// The document's column is where the client writes; `bf-review` gives it the page's
				// measure and its gutter.
				pane: {
					mainId: "plan-main",
					label: "the plan",
					contentId: "plan",
					contentClass: "bf-review bf-md",
					body: raw(""),
				},
				aside: {
					id: "review-notes",
					label: "Notes",
					// A writer gets the column's own door: the reading line decides the block, so a note can be
					// written without hunting for the block's own control. A viewer's page has neither.
					head: raw(
						data.role === "viewer"
							? `<p class="review-notes__title">Notes <span id="notes-count">0</span><span id="notes-open"></span></p>`
							: `<p class="review-notes__title">Notes <span id="notes-count">0</span><span id="notes-open"></span> <button type="button" class="bf-btn" id="note-add">+ note</button></p>`,
					),
					list: raw(""),
					foot: raw(""),
				},
			},
			tail: { footer: { facts: `plan ${data.path}`, extra: raw(revChip) }, after: raw(tail) },
		}),
	);
}

/**
 * The review facts panel lives in `web-outline.ts`, beside the painter that fills it.
 */
