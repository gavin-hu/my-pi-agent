/**
 * The board page's keyboard: one table, and the two halves that read it.
 *
 * The sheet the user opens with `?` is server-rendered from {@link BOARD_KEYS}, and
 * the bindings that make those keys work are {@link BOARD_KEYS_JS}, so the key a row
 * advertises and the key the client listens for sit in one file — the drift this
 * module exists to prevent, since no type checker sees the bundle.
 *
 * The vocabulary is the TUI's where it means the same thing (`j`/`k`, `?`, `Esc`);
 * `/` and `t` are this page's own. There is no key that changes a card: the page reads.
 */

import type { KeyHint } from "@gavin-hu/pi-bytefly/lib/surface/page/atoms.ts";

/** One binding: the key or keys, and what pressing it does. */
export const BOARD_KEYS: readonly KeyHint[] = [
	{ keys: ["/", "Ctrl/Cmd+K"], label: "Filter the cards, or jump to one" },
	{ keys: ["j", "k"], label: "Next or previous card or message, or the next row in an open dialog" },
	{ keys: ["h", "l"], label: "Move between the cards, the mails and the message" },
	{ keys: "Enter", label: "Open the focused card or message, or the match you are filtering to" },
	{ keys: "t", label: "Next tab: Works, Mails" },
	{ keys: "Esc", label: "Close a dialog, leave a message, or clear the filter" },
	{ keys: "?", label: "This sheet" },
];

/**
 * The bindings, as the client sees them.
 *
 * Every branch reads `board.` state and calls `board.` handlers that `render.ts`,
 * `team.ts`, and `live.ts` already published, so this module decides only *which
 * key* does what. A field with focus keeps its keys: `n` inside the note input types
 * an `n`.
 */
export const BOARD_KEYS_JS = String.raw`(function () {
  "use strict";
  var board = window.bfBoard || (window.bfBoard = {});

  /** The render bundle's runtime: one typing test for the whole page. */
  var typing = board.typing;

  /** Move the open dialog to the next or previous card; false when no dialog is open. */
  function walk(delta) {
    if (!board.dialogOpen || !board.dialogOpen()) return false;
    var drawn = board.drawnCards();
    if (drawn.length === 0) return true;
    // The open card is the one marked open, not the focused node: focus sits on the
    // dialog's own panel, which is not one of the cards.
    var at = -1;
    for (var i = 0; i < drawn.length; i++) {
      if (drawn[i].getAttribute("data-card") === String(board.openId)) at = i;
    }
    var next = at < 0 ? (delta > 0 ? 0 : drawn.length - 1) : (at + delta + drawn.length) % drawn.length;
    board.openCard(drawn[next].getAttribute("data-card"));
    return true;
  }

  /** Move focus to the next or previous drawn card, and say so for a screen reader. */
  function step(delta) {
    // An open dialog walks instead of moving focus: the record stays whole, and Esc
    // still returns to the board where it was.
    if (walk(delta)) return;
    var drawn = board.drawnCards();
    if (drawn.length === 0) return;
    // Focus sits on a card's title button, not on the card, so the step reads the card that
    // holds it: an index of -1 for every card made j from one land on the first card in the
    // lane instead of the next — which is the place a reader lost when they came back.
    var here = document.activeElement;
    var card = here && here.closest ? here.closest(".board-row, .board-queue__row") : null;
    var at = card === null ? -1 : drawn.indexOf(card);
    var next = at < 0 ? (delta > 0 ? 0 : drawn.length - 1) : (at + delta + drawn.length) % drawn.length;
    // Every walkable node has one control that opens it, and it is the same control: a face's
    // title, a queue row's title, a mission card's title. One list, so a row that became
    // walkable cannot be walked to a node with nothing to focus.
    var button = drawn[next].querySelector(".bf-row__title");
    if (button) button.focus();
  }

  board.bindKeys = function (doc) {
    doc.addEventListener("keydown", function (event) {
      // A dialog is modal for the pointer and for the keyboard alike: "/", "t", and "?"
      // reach the page behind the scrim from nowhere else, so a modal keeps them. A card
      // dialog still takes j, k, Enter and Esc, which move inside it; the keys sheet is a
      // cheat sheet that nothing walks, so it keeps only Esc.
      var modal =
        (board.dialogOpen && board.dialogOpen()) ||
        (board.keysOpen && board.keysOpen()) ||
        (board.paletteOpen && board.paletteOpen());
      // Ctrl/Cmd+K is the quick open's chord, the one the browse page's palette wears: a page
      // whose filter is a palette hands a reader the same way in from anywhere on it. It is
      // read before the modifier guard, because it is the one chord this page claims.
      if ((event.metaKey || event.ctrlKey) && !event.altKey && event.key.toLowerCase() === "k") {
        if (modal) return;
        event.preventDefault();
        board.openFilter();
        return;
      }
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      var target = event.target;
      var sheet = board.keysOpen !== undefined && board.keysOpen();
      if (event.key === "?" && !typing(target) && !modal) {
        event.preventDefault();
        board.openKeys();
        return;
      }
      if (event.key === "Escape") {
        if (board.keysOpen && board.keysOpen()) {
          board.closeKeys();
          return;
        }
        if (board.dialogOpen && board.dialogOpen()) {
          board.closeCard();
          return;
        }
        // The desk is the next ring out: a selected message goes back to its list, which is the one
        // place the narrow layout can be, before the filter is asked about.
        if (board.deskBack !== undefined && board.deskBack()) return;
        // What is left for Escape is the filter: a field with text loses it, and the field
        // itself then gives the keyboard back to the page. The keys sheet and the card
        // dialog are above this, in the order a reader is likely to be inside them.
        if (board.hasFilter()) {
          board.clearFilter();
          if (typing(target)) target.blur();
          return;
        }
        if (typing(target)) {
          target.blur();
          return;
        }
        return;
      }
      if (typing(target)) {
        // A field keeps its keys: the palette's own fragment reads its arrows and Enter, and
        // typing in the filter is the filter, so there is nothing left to apply on Enter.
        return;
      }
      if (event.key === "/") {
        if (modal) return;
        event.preventDefault();
        board.focusFilter();
      } else if (event.key === "h") {
        if (sheet) return;
        if (board.deskLens !== undefined && board.deskLens(-1)) event.preventDefault();
      } else if (event.key === "l") {
        if (sheet) return;
        if (board.deskLens !== undefined && board.deskLens(1)) event.preventDefault();
      } else if (event.key === "j") {
        if (sheet) return;
        event.preventDefault();
        // On the mails tab the desk owns these two keys: it draws no cards, so walking them would move
        // focus onto a node the hidden panel is keeping.
        if (board.deskWalk !== undefined && board.deskWalk(1)) return;
        step(1);
      } else if (event.key === "k") {
        if (sheet) return;
        event.preventDefault();
        if (board.deskWalk !== undefined && board.deskWalk(-1)) return;
        step(-1);
      } else if (event.key === "t") {
        if (modal) return;
        event.preventDefault();
        // The window has two tabs: t walks them in the strip's order and comes back round (#1689).
        var order = ["works", "mails"];
        var at = order.indexOf(board.viewName());
        board.showView(order[(at + 1) % order.length]);
      }
    });
  };
})();`;
