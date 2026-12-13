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

import { CARDS_CSS } from "./desk-cards.ts";

/** The desk's client, spliced into the page's one body beside the other fragments. */
export function deskJs(): string {
	return deskTemplate;
}

const deskTemplate = String.raw`(function () {
  "use strict";
  var board = window.bfBoard || (window.bfBoard = {});

  /** Every message the desk holds, capped by the ledger rather than by this pane. */
  function itemsOf(view) {
    return view === undefined || view.mail === undefined ? [] : view.mail.items;
  }
  board.itemsOf = itemsOf;

  /** The desk's two panes, once each: a frame paints them and moves nothing else. */
  function tracks() {
    if (board.deskPanes !== undefined) return board.deskPanes;
    var root = document.getElementById("board-desk");
    var list = document.getElementById("board-desk-list");
    var read = document.getElementById("board-desk-read");
    if (!root || !list || !read) return undefined;
    board.deskPanes = { root: root, list: list, read: read };
    return board.deskPanes;
  }

  /** Refill one pane, but only when what it draws has moved: a frame leaves a reader's scroll alone. */
  function fillTrack(slot, sig, build) {
    if (slot.getAttribute("data-sig") === sig) return;
    slot.setAttribute("data-sig", sig);
    slot.textContent = "";
    build(slot);
  }

  /**
   * One frame on the desk.
   *
   * The panes move on two clocks: a message landing must not rebuild the thread somebody is reading, and
   * a thread's new row must not rebuild the pane it is not about. The list keeps its own signature in its
   * own module; the pane's is this thread and every fact it prints.
   */
  board.renderDesk = function (view) {
    var shell = tracks();
    if (shell === undefined) return;
    var thread = board.shownThread(view);
    board.deskThread = thread === undefined ? undefined : thread.key;
    // The drawn order, so j and k walk the list as it reads: the sections top to bottom, and each
    // section's cards in the order the grid lays them out.
    var sections = board.sectionsOf(view);
    var drawn = [];
    for (var s = 0; s < sections.length; s++) {
      for (var t = 0; t < sections[s].threads.length; t++) drawn.push(sections[s].threads[t].key);
    }
    board.deskShown = drawn;
    board.renderIndex(view);
    // The pane's scroll is the reader's place: a frame that redraws the thread they are on — a settling
    // reply, a second message about the card — must not send them back to its first line. A different
    // thread starts at the top, which is where a reader who moved expects to land.
    var key = thread === undefined ? "-" : thread.key;
    var holding = board.deskRead === key;
    var keptScroll = holding ? shell.read.scrollTop : 0;
    board.deskRead = key;
    fillTrack(shell.read, thread === undefined ? "-" : key + ":" + board.readFacts(view, thread), function (slot) {
      if (thread === undefined) {
        slot.appendChild(
          document.createTextNode(""),
        );
        var empty = document.createElement("p");
        empty.className = N.teamEmpty;
        empty.textContent = "nothing to read \u2014 mail earns a row here, and a peer writes with team send";
        slot.appendChild(empty);
        return;
      }
      board.fillRead(slot, view, thread);
    });
    if (holding) shell.read.scrollTop = keptScroll;
    // A thread the reader moved to is a new place, and a new place starts at the top: emptying the pane
    // and filling it again leaves the old offset when the new thread is tall enough to keep it.
    else shell.read.scrollTop = 0;
  };

  /**
   * The address is the desk's whole state: which thread, and which message inside it, or none.
   *
   * The thread is addressed as card rather than by a third word because every link the round ever wrote names a card,
   * and a thread is named by the card it is about. The address's "who" is gone with the session scope
   * (#1716), and a link carrying it is not read — the next write deletes it.
   */
  function writeAddress() {
    var url = new URL(window.location.href);
    url.searchParams.delete("who");
    if (board.threadId === undefined) url.searchParams.delete("card");
    else url.searchParams.set("card", board.threadId);
    if (board.mailId === undefined) url.searchParams.delete("id");
    else url.searchParams.set("id", board.mailId);
    window.history.replaceState(null, "", url.toString());
  }

  /**
   * Read one thread, or put the desk back to the top of its list.
   *
   * The address is the selection: a reader copies the row they mean, and a reload lands on it. The id is
   * rewritten rather than pushed, because walking a list with j is one place in one page, not a history.
   * A message the thread no longer holds is dropped the way a filter change drops one: a link that says
   * "#1607, message m-3" must name a message in #1607.
   */
  board.showThread = function (key) {
    board.threadId = key;
    var view = board.view;
    var thread = view === undefined || key === undefined ? undefined : board.threadOf(view, key);
    var keep = false;
    if (thread !== undefined && board.mailId !== undefined) {
      for (var i = 0; i < thread.messages.length; i++) if (thread.messages[i].id === board.mailId) keep = true;
    }
    if (!keep) board.mailId = undefined;
    writeAddress();
    if (view !== undefined) board.renderDesk(view);
  };

  /**
   * The way back to the list, which is the one move the desk's keyboard owns.
   *
   * The row the reader came from takes the focus back: the list is what Esc is for, and a focus left on
   * the pane would make the next j read as a key the pane does not own.
   */
  board.deskBack = function () {
    if (board.viewName() !== "mails") return false;
    // A thread the address pinned is dropped by Escape, so a link cannot leave a reader on one thread with
    // no way back to the desk's own start; the list is where the desk begins, and the newest thread opens
    // from there. With nothing pinned the key is the page's, not the desk's.
    var pinned = board.threadId !== undefined;
    if (pinned) board.showThread(undefined);
    var row = document.querySelector('#board-desk-list [aria-selected="true"]');
    if (pinned && row !== null && row.focus) row.focus();
    return pinned;
  };

})();`;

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
.board-desk__head > .bf-lane__dot{font-size:9px;line-height:1}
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
