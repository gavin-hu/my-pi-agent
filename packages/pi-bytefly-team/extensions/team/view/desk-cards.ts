/**
 * The thread list: the desk's left column, one row a card.
 *
 * The desk is two columns, so this module draws the one a reader scans: every card the bus holds mail
 * for, drawn as the board draws that card — its number and kind, its title, the sentence it owes, and
 * its lane, holder, count and age — because a thread is named by the card it is about and the two tabs
 * must not teach a reader two shapes for one thing. The uncarded mail is a thread of its own, with no
 * record behind it.
 *
 * Three rules the column keeps:
 *
 * - **One filter, and it is the chrome's.** Rows are the desk's threads matching `board.query` through
 *   `matchRank` — the same body the Works board and the palette read — so the desk narrows from the one
 *   control the page already has. A query can drop a card and can never add one: mail is what earns a row.
 * - **A row's count is the messages the pane will print.** The threads are built once here and the pane
 *   reads the same list, so a count cannot promise messages the column beside it does not hold.
 * - **Two sections, one order.** What still owes somebody comes first — an ask or a start is why the tab
 *   is opened — and the round's other traffic sits under it. Both are newest first.
 *
 * The head is the page's caption, like every other head on the page: a dot, a word, a count in its own
 * unit, and the 2px rule under it in the section's role.
 *
 * Same rule as the rest of the client: every value arrives as `textContent`.
 */

/** The list's client, spliced into the page's bundle beside the desk's. */
import { browserSource } from "./browser-source.ts";

export function cardsJs(): string {
	return cardsTemplate;
}

const cardsTemplate = browserSource("desk-cards.js");

/**
 * The list's rules, beside its client.
 *
 * The column is the width the desk gave it (`--desk-list`), and its rows are the board's cards: the lane's
 * paper, the card's radius and padding, and the four blocks a lane card draws. Nothing here states a head:
 * the section's caption is the page's, in `styles.ts`, so the desk's heads and a lane's head are one box.
 */
export const CARDS_CSS = String.raw`
/* THE LIST — the threads, one row a card. The width is the desk's token: 22rem, or 44rem when the list
   answers a wide window with a second column of cards, never a third. */
.board-desk__list{display:flex;flex-direction:column;min-width:0;min-height:0;overflow:auto;padding:var(--space-1) var(--space-1) 0}
.board-desk__list > .bf-section + .bf-section{margin-top:var(--space-2)}
.board-desk__threads{display:grid;grid-template-columns:minmax(0,1fr);gap:var(--space-2);margin:var(--space-2) 0 0;padding:0;list-style:none;align-items:start}
/* A thread is a card: it wears the lane's paper rather than drawing an edge — the paper comes from the
   kit's --note-paper table, one row per lane, so this sheet states no lane twice. */
.board-desk__thread{display:grid;grid-template-columns:minmax(0,1fr);gap:var(--space-1);min-width:0;padding:var(--space-2) var(--space-3);border:0;border-radius:var(--radius-md);background:var(--note-paper,var(--raised));color:var(--muted);font:var(--fs-xs) var(--font-ui);cursor:pointer}
/* The reader's place is a frame one pixel off the paper, so two card tones never touch as one mark. */
.board-desk__thread[aria-selected="true"]{outline:2px solid var(--accent);outline-offset:1px}
.board-desk__thread:focus-visible{outline:2px solid var(--accent);outline-offset:1px}
/* The identity line: the number is never dropped; the kind and the order give way in a narrow column. */
.board-desk__thread-top{display:flex;align-items:baseline;gap:var(--space-2);min-width:0;white-space:nowrap;overflow:hidden}
.board-desk__thread-title{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;min-width:0;color:var(--text);font-size:var(--fs-base);font-weight:var(--fw-medium);line-height:var(--lh-snug);overflow-wrap:anywhere}
/* What the card owes, in the words the rows and the pane use: the count in the card's ink, the sentence
   it opens in the muted one, so a card that owes nothing never reads as a warning. */
.board-desk__thread-reason{display:-webkit-box;-webkit-line-clamp:1;-webkit-box-orient:vertical;overflow:hidden;min-width:0;color:var(--muted);font:var(--fs-xs)/var(--lh-normal) var(--font-ui);overflow-wrap:anywhere}
.board-desk__thread-owed{color:var(--text);font-weight:var(--fw-normal)}
/* The footer: the lane in its own colour, whose it is, how much mail it holds, and when it last moved. */
.board-desk__thread-meta{display:flex;flex-wrap:nowrap;align-items:baseline;gap:var(--space-2);min-width:0;overflow:hidden;white-space:nowrap;color:var(--muted);font:var(--fs-xs) var(--font-ui)}
.board-desk__thread-meta > .board-row__owner{color:var(--text)}
.board-desk__thread-meta > .board-stamp{margin-left:auto}
.board-desk__thread-mail{font-variant-numeric:tabular-nums}
/* Mail outlives the card it names: the row keeps the number and says the record is gone, so a reader
   is not sent to a card the board no longer holds. */
.board-desk__thread-record{color:var(--muted)}
/* Below 1620 the list is one column of cards; at 1620 the desk gives it 44rem and the cards share it. */
@media (min-width:1620px){
  .board-desk__threads{grid-template-columns:repeat(2,minmax(0,1fr))}
}
`;
