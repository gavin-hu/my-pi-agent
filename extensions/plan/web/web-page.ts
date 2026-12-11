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

import { raw } from "../../../lib/base/html.ts";
import { type KeyHint, keysSheet, liveChip, reloadChip, tabStrip, tabTitle } from "../../../lib/surface/page/atoms.ts";
import { pageFrame } from "../../../lib/surface/page/frame.ts";
import { coarsePointer, hoverless, motionAllowed } from "../../../lib/surface/web/media.ts";
import { pageSheet } from "../../../lib/surface/web/sheet.ts";
import { collapsedShell, SIDEBAR_COLLAPSE_MAX, WEB_LAYER_CSS, WEB_NOTES_CSS } from "../../../lib/surface/web/shell.ts";
import type { ReviewRole } from "../types.ts";
import { type KeySurface, keyRows } from "./web-keys.ts";
import type { ReviewPageData } from "./web-payload.ts";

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
/* The subject is the plan's title, so it is read from its head — the kit cuts a path's head
   because a path ends in the folder being read, and a title ends in nothing. */
.review-bar .bf-context--subject{direction:ltr;text-align:left}
/* The review's state sentence is longer than a stream's, so the pill may shrink inside the
   toolbar instead of overflowing it. */
.review-bar .bf-live{max-width:100%}
/* A status sentence shares the facts zone with the chips: it holds one line, keeps the head,
   and disappears when there is nothing to say. paintStatus replaces the class, so the page
   styles it through the toolbar rather than wearing a class of its own. */
.review-bar .bf-status{max-width:42ch;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.review-bar .bf-status:empty{display:none}
/* The finish block: what this page's own decisions do, in the reader's role. One or two
   button names in the text colour, and the sentence around them quiet. */
.review-finish{margin:0;padding:var(--space-2) var(--space-3);border:1px solid var(--border);border-radius:var(--radius-md);background:var(--surface);color:var(--muted);font-size:var(--fs-xs);line-height:var(--lh-snug)}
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
.review-outline{display:flex;flex-direction:column;min-width:0}
.review-panel--head{padding-bottom:var(--space-3)}
/* The shell closes a rail's head with a rule; here the finish block is a card of its own, and a rule
   under it read as that card's second edge. The air parts the rail's two parts instead (card 1515). */
.bf-rail__head:has(.review-panel--head){border-bottom:0}
/* One inset for the rail's three parts: the shell's 12 is the whole inset, so the head panel carries
   no inline padding of its own (it would be a second 16 inside the head's 12), and the list joins the
   head and the foot on that same edge. */
#review-sections .bf-rail__list{padding:var(--space-2) var(--space-3)}
.review-outline .review-sections{display:flex;flex-direction:column;min-height:0}
.review-outline .review-sections>.review-panel+.review-panel{padding-top:var(--space-3)}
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
.review-steps{display:inline-flex;flex:0 0 auto;align-items:center;gap:var(--space-2);color:var(--text)}
/* Eight 6px pips, 2px apart (8 × 6 + 7 × 2 = 62px), instead of one 96px trough: the empty half is
   the part a reader could not see, so an unearned pip is drawn in --dim (4.69:1 on the rail) where
   the accent wash it replaced measured 1.08:1. The fill crosses a pip at the count's own width. */
.review-steps__track{display:inline-block;flex:0 0 auto;width:62px;height:6px;border-radius:var(--radius-badge);background-image:repeating-linear-gradient(90deg,var(--dim) 0 6px,transparent 6px 8px);overflow:hidden}
.review-steps__fill{display:block;height:100%;width:0;background-image:repeating-linear-gradient(90deg,var(--accent) 0 6px,transparent 6px 8px);transition:width var(--motion-fast) linear}
.review-fact__value{color:var(--text);font-family:var(--font-ui);font-variant-numeric:tabular-nums}
/* The count of what the view hid, beside the switch that hid it: a filtered plan that reads
   as a short one is the defect, and this is the fact that undoes it. */
.review-note{margin:0;color:var(--muted);font-size:var(--fs-xs);line-height:var(--lh-relaxed)}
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
.review-nav__count{flex:0 0 auto;min-width:18px;padding:0 5px;border-radius:var(--radius-badge);background:var(--accent-soft);color:var(--text);font:var(--fs-xs)/18px var(--font-ui);text-align:center}
/* A section that shrank since the last review: how many blocks it no longer holds. Same badge
   as the comment count, quieter, because it is a fact about the document rather than something
   to read. */
.review-nav__removed{flex:0 0 auto;min-width:18px;padding:0 5px;border-radius:var(--radius-badge);background:var(--accent-soft);color:var(--muted);font:var(--fs-xs)/18px var(--font-ui);text-align:center}
.review-changed{flex:0 0 auto;width:6px;height:6px;border-radius:50%;background:var(--accent)}
.review-nav .lvl-2 a{padding-left:18px}
.review-nav .lvl-3 a{padding-left:30px}
.review-nav .lvl-4 a,.review-nav .lvl-5 a,.review-nav .lvl-6 a{padding-left:42px}
.review-hints{margin:auto 0 0;padding-top:var(--space-3);color:var(--muted);font-size:var(--fs-xs);line-height:var(--lh-relaxed)}
.review-hints .bf-kbd{margin:0 1px}
/* The notes column's head is a row, not a paragraph: the band's 44px, the cards' 12px edge, a label
   like the rail's caption, the live count in the accent badge, and the door at its end. */
#review-notes .bf-aside__head{display:flex;align-items:center;min-height:44px;padding:0 var(--space-3)}
.review-notes__title{display:flex;align-items:center;gap:var(--space-2);width:100%;margin:0;font:var(--fw-semibold) var(--fs-sm)/var(--lh-snug) var(--font-ui);color:var(--muted)}
.review-notes__title #note-add{margin-left:auto}
#notes-count{min-width:18px;padding:0 5px;border-radius:var(--radius-badge);background:var(--accent-soft);color:var(--text);font:var(--fs-xs)/18px var(--font-ui);text-align:center}
/* A thread's cards take the head's edge, not the shell's 16: one axis for the column. */
#review-notes .bf-comments{padding-left:var(--space-3);padding-right:var(--space-3)}
/* A comment field under 16px makes iOS zoom the whole page on focus. The kit's textarea inherits
   the document's body size, so this page names the one size a field on a phone needs. */
.bf-composer .bf-textarea,.bf-comment .bf-textarea{font-size:16px}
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
/* A note about a promise row: the control on the row the reader is looking at, and the card the
   note draws under it. The control sits at the row's end, quiet until it is pointed at. */
.bf-promise__add{margin-left:auto;border:1px solid var(--border);border-radius:var(--radius-sm);background:transparent;color:var(--muted);font:var(--fs-sm)/1 var(--font-ui);padding:1px 6px;cursor:pointer}
.bf-promise__add:hover,.bf-promise__add:focus-visible{color:var(--text);border-color:var(--text)}
/* The thread hangs under the row it is about, indented with the sub-lines it sits beside. */
/* The document: the wide column centred, with a comment rail in its left margin, and the text
   inside it stopping at the kit's reading measure — a plan's sentences are read, its tables and
   rows are compared. */
.bf-review>.bf-block{position:relative;width:100%;padding:3px 8px 3px var(--review-gutter);border-radius:var(--radius-md);overflow-wrap:break-word}
/* The kit gaps one list from the next, which would put a blank line between every two steps: a
   run is drawn item by block, so its items sit flush and the gap belongs to the item that ends
   the run. */
.bf-review>.bf-block[data-kind="list"]>ul,.bf-review>.bf-block[data-kind="list"]>ol{margin:0}
.bf-review>.bf-block[data-run-end]>ul,.bf-review>.bf-block[data-run-end]>ol{margin:0 0 1em}
/* A line the file already spells as two cells — a claim and the proof that shows it, a mark and the
   path it changes — is drawn as a row rather than as prose: the proof is a column at the measure's
   right, never a suffix on the claim. A page too narrow for both stacks it under, which is the same
   collapse the terminal's review makes, because both read the primitive's own narrow form. */
.bf-row{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,42%);column-gap:var(--space-3);align-items:baseline}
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
.bf-block__add{appearance:none;width:24px;height:24px;min-width:24px;padding:0;border:1px solid var(--border);border-radius:var(--radius-badge);background:var(--surface);color:var(--muted);font:var(--fs-md)/1 var(--font-ui);cursor:pointer;opacity:0;transition:opacity var(--motion-fast) var(--motion-ease)}
.bf-block__add:hover{border-color:var(--accent);color:var(--accent)}
.bf-block:hover .bf-block__add,.bf-block:focus-within .bf-block__add,.bf-block--active .bf-block__add,.bf-block--commented .bf-block__add{opacity:1}
/* The badge is a label on the accent wash, so it takes the wash's own pairing — --text rather than
   the accent, which read 4.48 on the plane a block hovers to and 4 in the low fours on a raised one. */
.bf-block__count{display:inline-flex;align-items:center;justify-content:center;min-width:20px;height:20px;padding:0 5px;border-radius:var(--radius-badge);background:var(--accent-soft);color:var(--text);font:var(--fw-semibold) var(--fs-xs)/1 var(--font-ui)}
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
/* A settled note dims its head and quote but keeps its body: the text is the record, and a
   quote is not stored, so fading the whole card would leave a reloaded note unreadable. */
.bf-comment--resolved .bf-comment__label,
.bf-comment--resolved .bf-comment__quote{opacity:.72}
.bf-comment--resolved .bf-comment__body{color:var(--muted)}
.bf-comment__resolved{font:var(--fw-medium) var(--fs-xs) var(--font-ui);color:var(--success)}
.bf-comment__actions{display:flex;gap:4px}
/* What the note is, and what became of it: the two facts a refinement adds to a card. The intent is
   the agent's instruction, so it sits before the author and reads at the same weight as a label. */
.bf-note__intent{font:var(--fw-medium) var(--fs-xs) var(--font-ui);color:var(--accent);letter-spacing:.02em}
.bf-note__outcome{margin-top:6px;font:var(--fs-xs) var(--font-ui);color:var(--muted)}
.bf-note__outcome[data-state="applied"]{color:var(--success)}
.bf-note__outcome[data-state="declined"]{color:var(--warn)}
/* The intent row: three answers, and the scope chip a refine widens. The chip is pushed to the far
   end so the three answers keep one width whatever the scope says. */
.bf-intents{display:flex;align-items:center;gap:4px;margin:0 0 6px}
.bf-intent[aria-pressed="true"]{border-color:var(--accent);color:var(--accent)}
.bf-scope{margin-left:auto;color:var(--muted)}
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
.review-panel{padding:var(--space-2) 0 var(--space-3)}
/* The band's head sits on the summary's own 12px edge; the summary is the shell's 16 by default. */
#review-sections>.bf-panel__summary{padding-left:var(--space-3);padding-right:var(--space-3)}
/* The foot holds only the key line, and the fold hides it: an empty ruled strip is what is left. */
#review-sections .bf-rail__foot{display:none}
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
.review-nav a{min-height:44px;padding-top:0;padding-bottom:0;align-items:center}
.review-hints{display:none}`,
)}
/* The notes drawer begins under the band's row and steps aside while the fold is open: in the
   861–1180 band the summary, the switch and the outline are the only way into the rail, and a drawer
   over them hid the chips and cut the Comments segment to its last 34px (card 1631). */
@media (min-width:${SIDEBAR_COLLAPSE_MAX + 1}px) and (max-width:${PLAN_COLLAPSE_MAX}px){
.bf-app__body--notes>.bf-app__aside{top:44px}
.bf-app__body:has(> .bf-app__sidebar[open])>.bf-app__aside{display:none}
}
/* The notes are a row under the plan on a small window: the pane keeps 45% of the body, the notes at
   most 55% and scroll inside, and an empty column is only its head row. */
@media (max-width:${SIDEBAR_COLLAPSE_MAX}px){
.bf-app__body--notes{grid-template-rows:auto minmax(45%,1fr) minmax(0,55%)}
.bf-app__body--notes:has(> .bf-app__aside .bf-aside__list:empty){grid-template-rows:auto minmax(0,1fr) auto}
}
/* A tablet in landscape keeps the column at 1024 but not the mouse: the rows are the target a
   thumb needs whether the shell has collapsed or not. One rule, written where the desk's 26px
   rhythm is not — the base link row sets no min-height, so this only raises. */
${coarsePointer(".review-nav a{min-height:44px;padding-top:0;padding-bottom:0;align-items:center}")}
@media (max-width:${SIDEBAR_COLLAPSE_MAX}px){
.bf-review{padding:var(--space-4) 18px 80px}
}
/* The toolbar keeps the kit's row at every width: the subject takes a row of its own when
   the line cannot hold it, and the page's actions stay in their own bar. */
${motionAllowed(".bf-block{transition:background var(--motion-fast) var(--motion-ease)}")}

${hoverless(".bf-block__add{opacity:1}")}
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
.bf-comments{padding-left:0}
.bf-comment{break-inside:avoid}
}`.trim(),
);

/**
 * The sidebar's one-line keyboard reminder. It names the keys a reader reaches for
 * first and defers to the shortcut sheet (`?`) for the rest, so the line does not
 * have to grow every time a binding is added.
 */
function reviewHints(role: ReviewRole, canApprove: boolean): string {
	const surface: KeySurface = { role, canApprove, hasCommentWalk: true, hasViewCycle: true };
	const parts = keyRows(surface)
		.filter((row) => row.hint !== undefined)
		.map(
			(row) => `${row.keys.map((key) => `<kbd class="bf-kbd">${key}</kbd>`).join("/")} ${row.hint?.(surface) ?? ""}`,
		);
	return `<p class="review-hints">Press ${parts.join(", ")}.</p>`;
}

/** The shortcut sheet's rows: the same table the handler dispatches through. */
function reviewKeys(role: ReviewRole, canApprove: boolean): KeyHint[] {
	const surface: KeySurface = { role, canApprove, hasCommentWalk: true, hasViewCycle: true };
	return keyRows(surface).map((row) => ({ keys: [...row.keys], label: row.label(surface) }));
}

/**
 * The approval confirmation. Approving leaves plan mode and runs the plan, which
 * cannot be undone from the page, so it is one deliberate dialog rather than the
 * header button's single click. The shared `bf-dialog` styles and the shared
 * dialog runtime supply the backdrop, the Tab trap, and `Esc`.
 */
function approveDialog(): string {
	return `<div class="bf-dialog" id="approve-dialog" hidden>
<div class="bf-dialog__panel" role="dialog" aria-modal="true" aria-labelledby="approve-title">
<div class="bf-dialog__head"><h2 id="approve-title">Approve and run the plan?</h2></div>
<div class="bf-dialog__body"><p>Pi leaves plan mode and starts the work. The comments you added are saved with the plan.</p><p class="bf-dialog__hint">Choose <strong>Approve &amp; run</strong> to go ahead, or <strong>Cancel</strong> to keep reviewing.</p></div>
<div class="bf-dialog__actions"><button type="button" class="bf-btn" id="approve-cancel">Cancel</button><button type="button" class="bf-btn bf-btn--primary" id="approve-confirm">Approve &amp; run</button></div>
</div>
</div>`;
}

/**
 * The one confirmation the page's own actions share: Save and Back to Pi open it while
 * the review has comments the file does not have. The client sets the title, sentence and
 * accept label per action; the cancel button is also the dialog's close, so Keep reviewing is
 * the safe default the runtime focuses.
 */
function confirmDialog(): string {
	return `<div class="bf-dialog" id="confirm-dialog" hidden>
<div class="bf-dialog__panel" role="dialog" aria-modal="true" aria-labelledby="confirm-title">
<div class="bf-dialog__head"><h2 id="confirm-title">Save and send?</h2></div>
<div class="bf-dialog__body"><p id="confirm-body"></p></div>
<div class="bf-dialog__actions"><button type="button" class="bf-btn" id="confirm-cancel">Keep reviewing</button><button type="button" class="bf-btn bf-btn--primary" id="confirm-accept">Save and send</button></div>
</div>
</div>`;
}

/**
 * The finish block: one sentence naming the decisions this reader's role has, because the
 * buttons are the same weight and the difference was only ever in the docs. It sits in the
 * panel, not the sticky header: a taller header would hide the section an outline link just
 * jumped to.
 */
function finishBlock(role: ReviewRole, canApprove: boolean): string {
	// A viewer has no decision at all, so the sentence is about the page rather than about a
	// button: there is nothing to press, and saying what is absent is the only useful fact.
	if (role === "viewer")
		return `<p class="review-finish"><strong>View only</strong> — reading the plan in the browser. Open it again to keep up as the plan changes.</p>`;
	if (canApprove)
		return `<p class="review-finish"><strong>Approve &amp; run</strong> runs the plan and returns these comments; <strong>Save feedback</strong> keeps planning.</p>`;
	return `<p class="review-finish"><strong>Save feedback</strong> returns these comments to the plan and keeps planning.</p>`;
}

/**
 * Render the review page for `data`. The markup is a fixed shell; the client
 * fills every dynamic field, so this function is the only place that needs the
 * JSON-island escaping.
 */
export function renderReviewPage(data: ReviewPageData): string {
	const island = JSON.stringify(data).replace(/</g, "\\u003c");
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
${finishBlock(data.role, data.canApprove)}
</div>`
		: undefined;
	const railList = `<nav class="review-nav" aria-labelledby="outline-title"><p class="review-nav__title" id="outline-title">Sections</p><ul id="outline-list"></ul></nav>`;
	const band = `<span class="review-sections__name">Sections</span><span class="review-band"><span class="review-band__chip review-band__chip--view" id="band-view">All</span><span class="review-band__chip" id="band-steps"></span><span class="review-band__chip" id="band-comments">0</span></span>`;
	const isOwner = data.role === "owner";
	const isViewer = data.role === "viewer";
	const approveButton = data.canApprove
		? `
<button type="button" class="bf-btn bf-btn--primary" id="approve" data-keyshortcut="a">Approve &amp; run</button>`
		: "";
	// A viewer's page writes nothing, so it gets no save control of either kind — and the bar
	// itself is left out below when every control in it is absent.
	const saveControl = isOwner
		? `<button type="button" class="${data.canApprove ? "bf-btn" : "bf-btn bf-btn--primary"}" id="save" data-keyshortcut="s">Save feedback</button>`
		: "";
	const closeControl = isOwner
		? `<button type="button" class="bf-btn" id="cancel" data-keyshortcut="Escape">Back to Pi</button>`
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
<summary class="bf-btn review-more__summary" aria-label="More actions">More</summary>
<div class="review-more__panel">${aside}</div>
</details>`;
	const controls = `${approveButton}${saveControl}${moreControl}`;
	// The kit owns the actions group, so the page writes the controls inside it rather than
	// styling its own row: `bf-app__actions` carries the right-end push that `controlsClass` used
	// to spell here.
	const actions = controls === "" ? "" : `<div class="bf-app__actions">${controls}</div>`;
	// One name for the page, read from the role: a view is not a review, and the tab, the
	// toolbar lockup, and the section of the docs that explains it must not disagree.
	const pageName = isViewer ? "plan view" : "plan review";
	const tail = `${keysSheet(reviewKeys(data.role, data.canApprove))}
${isViewer ? "" : confirmDialog()}
${data.canApprove ? approveDialog() : ""}
<script type="application/json" id="review-data">${island}</script>
<script type="module" src="${data.base}/client.js"></script>`;
	return String(
		pageFrame({
			doc: { title: tabTitle(pageName, data.title), css: REVIEW_CSS, base: data.base },
			head: {
				product: pageName,
				subject: { id: "plan-title", label: data.title, title: data.path },
				facts: raw(`${liveChip({ id: "review-state", label: "connecting\u2026" })}
${reloadChip({ title: isViewer ? "Reload to read the plan again" : "Reload to review the plan again" })}
<span class="bf-status" id="status"></span>
<p class="sr-only" id="review-announce" role="status" aria-live="polite"></p>`),
				controls: actions === "" ? undefined : raw(actions),
				identityClass: "review-bar",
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
								foot: raw(reviewHints(data.role, data.canApprove)),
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
							? `<p class="review-notes__title">Notes <span id="notes-count">0</span></p>`
							: `<p class="review-notes__title">Notes <span id="notes-count">0</span> <button type="button" class="bf-btn" id="note-add">+ note</button></p>`,
					),
					list: raw(""),
					foot: raw(""),
				},
			},
			tail: { footer: { facts: `plan ${data.path}` }, after: raw(tail) },
		}),
	);
}

/**
 * The review facts panel: the step progress an owner or a viewer is owed — approval is what
 * an owner's list is seeded from, and a viewer is reading the same steps — and the comment
 * total. Static placeholders; the client fills them from the blocks it rendered and skips a
 * fact the markup does not carry.
 */
function reviewFacts(data: ReviewPageData): string {
	// A step has no done state before approval, so the row that said `0/5 ticked` was a meter that
	// could not move. These three can: how many checks a machine can prove, how long the review is,
	// and how much has been said. The client keeps them true as notes are added and a revision lands.
	const checks = data.promise.filter((line) => line.kind === "check").length;
	const run = new Set(data.promise.filter((line) => line.kind === "run").map((line) => line.index)).size;
	const judged = Math.max(0, checks - run);
	const proof = checks === 0 ? "none" : `${run} run \u00b7 ${judged} judged`;
	const size = `${data.outline.length} sections \u00b7 ${data.blocks.length} blocks`;
	const notes = data.notes.length;
	return `<div class="review-facts" id="review-facts">
<div class="review-fact"><span>Proof</span><span class="review-fact__value" id="fact-proof">${proof}</span></div>
<div class="review-fact"><span>Size</span><span class="review-fact__value" id="fact-size">${size}</span></div>
<div class="review-fact"><span>Notes</span><span class="review-fact__value" id="comment-total">${notes}</span></div>
</div>`;
}
