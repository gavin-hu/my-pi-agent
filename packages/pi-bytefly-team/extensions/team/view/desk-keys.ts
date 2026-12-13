/**
 * The desk's keyboard: one column of threads to walk, and two columns to cross.
 *
 * Two columns made the old rule simpler than it was: j and k walk the threads, and the pane follows the
 * selection, so a step never has to ask which column the reader is in — the desk has one list. h and l
 * still move between the two columns, and each column is entered at its own tab stop, so a keyboard
 * reader crosses the desk without tabbing through every row in between. Escape is the way back to the row
 * a reader came from, and it lives with the desk's own state (`desk.ts`), not with the keys.
 *
 * The desk's state is published by `desk.ts` (`showThread`, `deskShown`, `deskThread`); this module
 * decides only which key moves what.
 */

/** The desk's keyboard client, spliced into the page's bundle beside the desk's. */
export function deskKeysJs(): string {
	return deskKeysTemplate;
}

const deskKeysTemplate = String.raw`(function () {
  "use strict";
  var board = window.bfBoard || (window.bfBoard = {});

  /** The focused row after a repaint, or the row the frame left selected. */
  function focusRow(key) {
    var row = key === undefined ? null : document.querySelector('[data-thread="' + key + '"]');
    if (row === null || row === undefined) row = document.querySelector('#board-desk-list [aria-selected="true"]');
    if (row !== null && row !== undefined && row.focus && row.getClientRects().length > 0) {
      row.focus();
      return;
    }
    var read = document.getElementById("board-desk-read");
    if (read !== null) read.focus();
  }

  /**
   * Walk the threads: the selection moves one row in the drawn order and the pane follows it.
   *
   * The drawn order is the list's own — the sections top to bottom, and inside a section the order the
   * grid lays the cards out, which is row-major once the list is two columns. A step lands on a row that
   * then takes the focus back, so the second press starts where the first ended.
   */
  board.deskWalk = function (delta) {
    if (board.viewName() !== "mails") return false;
    var items = board.deskShown === undefined ? [] : board.deskShown;
    if (items.length === 0) return false;
    var at = -1;
    for (var i = 0; i < items.length; i++) if (items[i] === board.deskThread) at = i;
    var next = at < 0 ? (delta > 0 ? 0 : items.length - 1) : (at + delta + items.length) % items.length;
    board.showThread(items[next]);
    focusRow(items[next]);
    return true;
  };

  /**
   * Move between the desk's two columns: h left, l right.
   *
   * The focus is the position here: the list is entered at its selected row, and the pane at itself — it
   * is a reading surface, and the first thing a reader can do in it is read. A refusal leaves the key to
   * the page.
   */
  board.deskLens = function (delta) {
    if (board.viewName() !== "mails") return false;
    var columns = ["board-desk-list", "board-desk-read"];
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
})();`;
