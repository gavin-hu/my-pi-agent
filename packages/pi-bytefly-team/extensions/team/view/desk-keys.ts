/**
 * The desk's keyboard: which column a key walks, how a reader crosses between them, and the way back.
 *
 * Three columns made the old rule ("j and k walk the mails on this tab") false: `h` and `l` move focus
 * into the cards column, and a `j` that ignored the focus would walk a list the reader is not looking at.
 * So a key's column is the focus's column — the cards walk the cards, the mails walk the mails — and the
 * row a step lands on takes the focus back after the repaint it caused.
 *
 * The desk's own state is published by `desk.ts` (`showMail`, `showCard`, `deskShown`, `deskMail`) and the
 * cards column's by `desk-cards.ts`; this module decides only which key moves what.
 */

/** The desk's keyboard client, spliced into the page's bundle beside the desk's. */
export function deskKeysJs(): string {
	return deskKeysTemplate;
}

const deskKeysTemplate = String.raw`(function () {
  "use strict";
  var board = window.bfBoard || (window.bfBoard = {});

  /** The message the desk is on, and the list it is in: the two facts the keys move between. */
  function stepMail(delta) {
    var items = board.deskShown === undefined ? [] : board.deskShown;
    if (items.length === 0) return true;
    var at = -1;
    for (var i = 0; i < items.length; i++) if (items[i] === board.deskMail) at = i;
    var next = at < 0 ? (delta > 0 ? 0 : items.length - 1) : (at + delta + items.length) % items.length;
    board.showMail(items[next]);
    // A selection repaints the list, so the row the step landed on takes the focus back: without it the
    // second press starts from the body, and h and l cannot tell which column the reader is in.
    focusMail();
    return true;
  }

  /** The focused row after a repaint, or the message pane when the narrow layout hid the list. */
  function focusMail() {
    var row = document.querySelector('#board-desk-list [aria-selected="true"]');
    if (row !== null && row.focus && row.getClientRects().length > 0) {
      row.focus();
      return;
    }
    var read = document.getElementById("board-desk-read");
    if (read !== null) read.focus();
  }

  /**
   * The desk's half of j and k: true when the key was the desk's.
   *
   * The column the reader is in is the column these keys walk: h and l move focus, and j and k must follow
   * it, or the pair promises a column model the page does not have. A reader in the cards column walks the
   * cards; one in the mails or the message walks the mails.
   */
  board.deskWalk = function (delta) {
    if (board.viewName() !== "mails") return false;
    var cards = document.getElementById("board-desk-cards");
    var active = document.activeElement;
    if (cards !== null && active !== null && cards.contains(active)) return stepCard(delta);
    return stepMail(delta);
  };

  /**
   * Walk the cards column: the pressed row moves, and the mails column follows it.
   *
   * The aggregate row leads, so a reader who pressed a card can walk back to every card without the
   * filter or the address: a selection the keyboard cannot leave is a trap.
   */
  function stepCard(delta) {
    var rows = document.querySelectorAll("#board-desk-cards .board-desk__card-row");
    if (rows.length === 0) return true;
    var at = -1;
    for (var i = 0; i < rows.length; i++) if (rows[i].getAttribute("aria-pressed") === "true") at = i;
    var next = at < 0 ? (delta > 0 ? 0 : rows.length - 1) : (at + delta + rows.length) % rows.length;
    rows[next].click();
    var pressed = document.querySelector('#board-desk-cards .board-desk__card-row[aria-pressed="true"]');
    if (pressed !== null) pressed.focus();
    return true;
  }

  /**
   * Move between the desk's three columns: h left, l right.
   *
   * The focus is the position here: a column is entered at its own tab stop — the filter's button, the
   * message the list is on, or the message pane — so a keyboard reader crosses the desk without tabbing
   * through every row between two columns. A refusal leaves the key to the page.
   */
  board.deskLens = function (delta) {
    if (board.viewName() !== "mails") return false;
    var columns = ["board-desk-cards", "board-desk-list", "board-desk-read"];
    var active = document.activeElement;
    var at = 0;
    for (var i = 0; i < columns.length; i++) {
      var here = document.getElementById(columns[i]);
      if (here !== null && active !== null && here.contains(active)) at = i;
    }
    var next = at + delta;
    if (next < 0 || next >= columns.length) return false;
    var host = document.getElementById(columns[next]);
    if (host === null) return false;
    var target = host.querySelector('[tabindex="0"]');
    if (target === null) {
      var buttons = host.querySelectorAll("button");
      for (var b = 0; b < buttons.length; b++) {
        if (buttons[b].getClientRects().length > 0) {
          target = buttons[b];
          break;
        }
      }
    }
    (target === null ? host : target).focus();
    return true;
  };

  /**
   * Escape on the desk: back to the list, which is the one place the narrow layout can go.
   *
   * Focus goes back to the row the reader came from: at the width that shows one pane at a time the list
   * was display:none, so the node that had the keyboard lost it along with its box.
   */
  board.deskBack = function () {
    if (board.viewName() !== "mails" || board.deskMail === undefined) return false;
    var back = board.deskMail;
    board.showMail(undefined);
    var row = document.querySelector('[data-mail="' + back + '"]');
    if (row !== null && row.getClientRects().length > 0) row.focus();
    return true;
  };
})();`;
