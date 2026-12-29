/**
 * The Mails desk: two columns, and the reading one is always the wider.
 *
 * - **The list** (`desk-cards.ts`) is the column a reader scans: one row a thread, drawn as the board
 *   draws the card it is about. It is `22rem`, and `44rem` at 1620 where it answers the width with a
 *   second column of cards — never a third, because the pane beside it must stay the wider one.
 * - **The thread** (`desk-read.ts`) is the column a reader reads: the head that names it, then every
 *   message whole, each with its own files, reaches and reply underneath, and the commands at its end.
 *
 * The desk was three columns — the cards, the mail, the message — and drew the same card twice and a
 * thread three times. Two columns and one unit, the thread, is the whole of the change: what the card is
 * lives in its row, what was said lives in the pane, and nothing is printed on both.
 *
 * Nothing here writes. The page reads the bus; marking mail read is a write, and the attention mark is
 * what a message still owes, which is a fact the ledger already decided.
 *
 * Same rule as the rest of the client: every value arrives as `textContent`.
 */

import { browserSource } from "./browser-source.ts";
import { CARDS_CSS } from "./desk-cards.ts";

/** The desk's client, spliced into the page's one body beside the other fragments. */
export function deskJs(): string {
	return deskTemplate;
}

const deskTemplate = browserSource("desk.js");

/**
 * The desk's rules, beside its client.
 *
 * Two columns and one width each: `--desk-list` is the index's, and everything the window adds past it
 * goes to the reading column — the measure is not a cap here, so the message takes what it is given. The
 * list doubles at 1620, not earlier, because the pane must still be the wider of the two after it does.
 *
 * The heads are the page's caption wherever they sit — the two in the list are the section's own and the
 * pane's is this sheet's, at the same box, the same 2px rule and the same sticky top, so a tab switch and
 * a scroll move none of them by a pixel.
 *
 * No `border-left` and no `border-top` anywhere: an edge in this page is a rule under the thing it heads,
 * ink, a paper tone, or space.
 */
export const DESK_CSS = `${CARDS_CSS}${String.raw`
/* THE DESK — two columns, and the reading one always the wider. */
.board-desk{--desk-list:22rem;display:grid;grid-template-columns:var(--desk-list) minmax(0,1fr);grid-template-rows:minmax(0,1fr);gap:var(--space-4);min-height:0;height:100%;padding:0 0 var(--space-4)}
/* The panel is where the desk's height comes from. A pane scrolls only when the box that holds it has a
   definite one: with the panel at auto the desk is as tall as its content and no pane can scroll. */
.board-desk__panel{flex:1 1 auto;min-height:0}
/* The reading column: the pane scrolls, and the head inside it pins to the pane's top. */
.board-desk__read{min-width:0;min-height:0;overflow:auto;padding:var(--space-1) var(--space-2) 0 var(--space-1)}
/* The pane's head is the caption's box: the same 30px, the same rule, the same stickiness as the list's. */
.board-desk__head{position:sticky;top:0;z-index:1;display:flex;align-items:baseline;gap:var(--space-2);min-height:calc(var(--space-6) + var(--space-1) + 2px);padding:0 var(--space-3) var(--space-1);border-bottom:2px solid var(--lane-role,var(--border));background:var(--canvas);color:var(--muted);font:var(--fs-xs) var(--font-ui)}
.board-desk__head > .bf-lane__dot{font-size:var(--fs-xs);line-height:1}
/* The ref is three characters and ties the pane to the row beside it; the count is the caption's. */
.board-desk__head-ref{color:var(--text);font-family:var(--font-mono)}
.board-desk__head > .bf-section__count{margin-left:auto;color:var(--muted)}
/* ONE MESSAGE, ONE ROW — the text and then its own register under it. */
.board-desk__said{display:flex;flex-direction:column;gap:var(--space-2);padding:var(--space-3) 0}
/* The rule under a message, never above or between two: the record's own pattern. */
.board-desk__said:not(:last-of-type){border-bottom:1px solid var(--border)}
.board-desk__who{display:flex;flex-wrap:wrap;align-items:baseline;gap:var(--space-2);padding-inline:var(--space-3);color:var(--muted);font:var(--fs-xs) var(--font-ui)}
.board-desk__who > .board-stamp{margin-left:auto}
/* A message's two ends: the sender keeps the ink and the dot, a recipient is a quiet name. */
.board-mail__from,.board-mail__to{display:inline-flex;align-items:center;gap:var(--space-1);min-width:0}
.board-mail__from{color:var(--text)}
.board-mail__to{color:var(--muted)}
.board-mail__arrow{color:var(--dim)}
/* A name is the box that gives way, so a row's cap lands an ellipsis on a box rather than cutting a
   flex container's text mid-word. */
.board-mail__name{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
/* The kind is the byline's first word: an ask and an event are read differently and a thread holds both. */
.board-mail__kind{flex:0 0 auto;color:var(--muted)}
/* What the message still owes, stated between its byline and its text: it is the one fact that decides
   whether a reader acts, and it is the ledger's own word, never this pane's. */
.board-mail__debt{margin:0;padding:0 var(--space-3);color:var(--warn);font:var(--fs-xs) var(--font-ui)}
/* The body is the one thing on this tab a reader reads rather than scans: the text's own size and the
   relaxed leading. It takes the pane: the person ruled the line has no cap, and it is stated where it
   is decided. A message keeps its own newlines. */
.board-mail__whole{margin:0;padding:0 var(--space-3) var(--space-2);color:var(--text);font:var(--fs-sm)/var(--lh-relaxed) var(--font-ui);white-space:pre-wrap;overflow-wrap:anywhere}
/* The subject is the text's first line: a message has no subject field, and the line that leads it is
   the one every surface reads as its name. */
.board-mail__subject{display:block;font-weight:var(--fw-normal)}
/* The text is the message: the subject's line leads it, and the pane gives it every pixel it has. */
.board-desk__said > .board-mail__whole{margin:0;padding:0 var(--space-3);border-bottom:0}
.board-desk__said > .board-mail__subject{font-weight:var(--fw-normal)}
.board-desk__said[data-on="true"] > .board-mail__subject{font-weight:var(--fw-semibold)}
/* THE REGISTER — one fact a line, its label in a column narrow enough to read as one word. */
.board-desk__facts{display:grid;grid-template-columns:minmax(4rem,max-content) minmax(0,1fr);gap:var(--space-1) var(--space-4);align-items:baseline;margin:0;padding:0 var(--space-3);min-width:0}
.board-desk__facts > div{display:contents}
.board-desk__facts dt{margin:0;color:var(--muted);font:var(--fs-xs) var(--font-ui)}
.board-desk__facts dd{margin:0;min-width:0;color:var(--text);font:var(--fs-xs)/var(--lh-normal) var(--font-ui);overflow-wrap:anywhere}
.board-desk__facts code{font-family:var(--font-mono);font-size:var(--fs-xs)}
/* A path a line: the files are listed whole — the room is there, and a +N is a fact hidden. */
.board-desk__paths{margin:0;padding:0;list-style:none;font-family:var(--font-mono);font-size:var(--fs-xs);overflow-wrap:anywhere}
/* The commands a reader types: the page reads, so the moves it cannot make are named in its own footnote. */
.board-desk__doors{display:flex;flex-direction:column;gap:2px;margin:var(--space-3) 0 0;padding:0 var(--space-3);list-style:none;color:var(--muted);font:var(--fs-xs)/var(--lh-normal) var(--font-ui)}
/* The list is one column of cards until the window pays for two, and it never pays for three: the pane
   beside it must stay the wider one. */
@media (min-width:1620px){
  .board-desk{--desk-list:44rem}
}
/* Below 900 the desk is one column: the list, then the thread it opened, on the page's own scroll. The
   pane's head stops pinning, because a band pinned inside a page scroll is a lid over the rows. */
@media (max-width:900px){
  .board-desk{display:block;height:auto}
  .board-desk__list,.board-desk__read{overflow:visible}
  .board-desk__read{margin-top:var(--space-4);padding-inline:0}
  .board-desk__head{position:static}
}
@media print{
  .board-desk{grid-template-columns:minmax(0,1fr)}
}
`}`;
