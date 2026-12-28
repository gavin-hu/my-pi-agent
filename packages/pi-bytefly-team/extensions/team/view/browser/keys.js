(function () {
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
        // One filter over one board: the palette narrows the works' lanes and the desk's cards, so the
        // chord is not the works' own and the mails tab answers it too (#1716).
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
        // The session filter was a disclosure inside the cards column, and it retired with the session
        // scope (#1716): what is left under here is the desk's own message, then the query.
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
        // The page's one filter, on both tabs: the desk's cards narrow from the same query the lanes do.
        if (modal) return;
        event.preventDefault();
        board.focusFilter();
      } else if (event.key === "w") {
        // The roster sheet is the chrome's own door, opened from the key the chrome advertises: the dialog
        // script owns its state, focus, and its aria-expanded on the here button.
        if (modal) return;
        if (board.toggleRoster !== undefined) {
          event.preventDefault();
          board.toggleRoster();
        }
      } else if (event.key === "h") {
        if (modal) return;
        if (board.deskLens !== undefined && board.deskLens(-1)) event.preventDefault();
      } else if (event.key === "l") {
        if (modal) return;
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
})();
