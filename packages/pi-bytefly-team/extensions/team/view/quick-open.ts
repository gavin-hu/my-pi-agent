/**
 * The quick open: the board's filter, opened as a palette over the cards a frame already carries.
 *
 * It is the filter, not a second one. Typing writes board.query, and the lanes behind the
 * palette narrow through the same spliced `matchRank` that `board read`'s `query` answers with, so
 * the list and the board cannot come to find two different sets. What the palette adds is what a
 * filter box could not: an order (the rank), a way to walk it (↑/↓), and a card to open (Enter).
 *
 * The shell is the kit's dialog and `dialogScript` owns it — modal in the markup, Tab trapped,
 * closed by Esc, the backdrop or a click away, focus returned to the bar's trigger. The board's own
 * half is here: the ranked rows, what an arrow moves, and what Enter does.
 *
 * Two rules the page depends on:
 *
 * - Closing the palette keeps the query. The board behind is already narrowed and the trigger says
 *   so, which is why a close is not an undo; Esc again on the page clears it, as it always has.
 * - Enter opens a card the narrow layout may not be showing. `reveal` makes it drawn before the
 *   dialog opens, because the dialog counts its position over the cards on screen and a card in a
 *   hidden lane or a folded one would otherwise announce "card 0 of N".
 *
 * Every value a frame carries is written as text (never parsed): a title is model-written, and the
 * one node built from it here is a a mark node around the letters the reader typed.
 */

export const BOARD_QUICK_OPEN_JS = String.raw`(function () {
  "use strict";
  var board = window.bfBoard || (window.bfBoard = {});
  var el = board.el;

  /**
   * How many matches the list draws.
   *
   * A jump is the first few, and the heads of a long list are the ones a reader reads: the status
   * line names the rest instead of drawing a column the reader scrolls for a card the query
   * already ranked worse.
   */
  var MATCH_LIMIT = 20;

  /** The id prefix a drawn match wears, split so the class scan does not read it as a class literal. */
  var MATCH_ID = "board-" + "match-";

  /** One element of the shell, by the id the document gives it. */
  function node(id) {
    return document.getElementById(id);
  }

  /** The query while the palette is open: the input holds it, and board.query is its copy. */
  function query() {
    return board.query || "";
  }

  /**
   * The cards a query names, best first, and how many there are.
   *
   * One body answers both what matches and how strongly, and it is the lanes' own: a list built
   * from a second rule here would offer a card the board behind it is not drawing. Equal ranks
   * keep the frame's order — sort is stable — so a frame that changes nothing moves no row.
   */
  function ranking(view, needle) {
    var found = [];
    for (var i = 0; i < view.lanes.length; i++) {
      var cards = view.lanes[i].cards;
      for (var j = 0; j < cards.length; j++) {
        var rank = board.rank(cards[j], needle);
        if (rank !== undefined) found.push({ card: cards[j], rank: rank });
      }
    }
    found.sort(function (a, b) { return a.rank - b.rank; });
    return found;
  }

  /** A title with the letters the reader typed marked, as text nodes and mark nodes. */
  function markedTitle(text, needle) {
    var fragment = document.createDocumentFragment();
    if (needle === "") {
      fragment.appendChild(document.createTextNode(text));
      return fragment;
    }
    var lower = text.toLowerCase();
    var at = lower.indexOf(needle);
    if (at < 0) {
      fragment.appendChild(document.createTextNode(text));
      return fragment;
    }
    var cursor = 0;
    while (at >= 0) {
      if (at > cursor) fragment.appendChild(document.createTextNode(text.slice(cursor, at)));
      var mark = document.createElement("mark");
      mark.textContent = text.slice(at, at + needle.length);
      fragment.appendChild(mark);
      cursor = at + needle.length;
      at = lower.indexOf(needle, cursor);
    }
    if (cursor < text.length) fragment.appendChild(document.createTextNode(text.slice(cursor)));
    return fragment;
  }

  /** One match: the number a transcript prints, its lane, what it says, and whose it is. */
  function matchRow(card, needle) {
    var option = el("li", "bf-option");
    option.setAttribute("data-lane", card.lane);
    option.setAttribute("role", "option");
    option.appendChild(el("span", "bf-option__ref", "#" + card.id));
    option.appendChild(el("span", "bf-option__lane", card.lane));
    var title = el("span", "bf-option__text");
    title.appendChild(markedTitle(card.title, needle));
    option.appendChild(title);
    option.appendChild(
      el("span", "bf-option__meta", card.owner === undefined ? "unassigned" : board.nameOf(board.view, card.owner)),
    );
    option.addEventListener("click", function () {
      board.reveal(card.id);
    });
    return option;
  }

  /**
   * What the list says under itself: why it is empty, or how much of the board it is showing.
   *
   * All of it is the reader's own state, so a palette that found nothing says so in its own words
   * rather than leaving an empty box that reads as a page still loading.
   */
  function statusOf(view, needle, total) {
    if (view.total === 0) return "no cards yet";
    if (needle === "") return board.plural(view.total, "card") + " — type to filter";
    if (total === 0) return "nothing matches \u201c" + needle + "\u201d";
    if (total > MATCH_LIMIT) return MATCH_LIMIT + " of " + total + " matches — narrow the filter";
    // "match" takes its plural the way English does, which the one-suffix helper cannot:
    // a reader would read "2 matchs" as a bug in the page.
    return total === 1 ? "1 match" : total + " matches";
  }

  /** Mark the row the arrow keys are on, and keep it in view. */
  function paintActive() {
    var box = node("board-filter-list");
    var field = node("board-filter");
    if (!box || !field) return;
    var rows = box.children;
    if (rows.length === 0) {
      field.removeAttribute("aria-activedescendant");
      return;
    }
    if (typeof board.matchAt !== "number" || board.matchAt < 0 || board.matchAt >= rows.length) board.matchAt = 0;
    for (var i = 0; i < rows.length; i++) rows[i].setAttribute("aria-selected", i === board.matchAt ? "true" : "false");
    field.setAttribute("aria-activedescendant", MATCH_ID + board.matchAt);
    var active = rows[board.matchAt];
    if (active && active.scrollIntoView) active.scrollIntoView({ block: "nearest" });
  }

  /**
   * The trigger, and the × beside it, as the closed page reads them.
   *
   * The query outlives the palette, so this is the only place a narrowed board says why it is
   * narrowed: the label carries the words the reader typed, and the × is the way back for a mouse.
   */
  function paintTrigger() {
    var needle = query();
    var label = node("board-filter-label");
    var clear = node("board-filter-clear");
    var trigger = node("board-quick-open");
    var text = needle === "" ? "filter cards" : "filter: " + needle;
    if (label && label.textContent !== text) label.textContent = text;
    if (clear) clear.hidden = needle === "";
    if (trigger) {
      var title = needle === "" ? "Filter the cards, or jump to one — / or Ctrl/Cmd+K" : "Filtering: " + needle + " — Esc clears";
      if (trigger.getAttribute("title") !== title) trigger.setAttribute("title", title);
    }
  }

  /**
   * Paint the palette from the frame: the trigger always, the list only while it is open.
   *
   * A frame lands for a peer's write, so the list a reader is reading has to follow it — but only
   * when what it draws moved: the rows are keyed on the query and the ids it found, which is the
   * same shape a lane's signature takes, and a frame that changes neither costs no rebuild.
   */
  board.renderQuickOpen = function (view) {
    paintTrigger();
    if (!board.paletteOpen()) return;
    var needle = query().trim().toLowerCase();
    var found = ranking(view, needle);
    var box = node("board-filter-list");
    var status = node("board-filter-status");
    var shown = found.slice(0, MATCH_LIMIT);
    board.matchIds = [];
    for (var i = 0; i < shown.length; i++) board.matchIds.push(shown[i].card.id);
    if (status) status.textContent = statusOf(view, needle, found.length);
    if (!box) return;
    var sig = needle + "|" + board.matchIds.join(",");
    if (box.getAttribute("data-sig") !== sig) {
      box.setAttribute("data-sig", sig);
      box.textContent = "";
      for (var j = 0; j < shown.length; j++) {
        var option = matchRow(shown[j].card, needle);
        option.id = MATCH_ID + j;
        box.appendChild(option);
      }
    }
    paintActive();
  };

  /** Open the palette on the query the board already carries, with the whole of it selected. */
  board.openFilter = function () {
    var field = node("board-filter");
    if (field) field.value = query();
    if (window.bfPalette) window.bfPalette.open();
    board.matchAt = 0;
    if (board.view) board.renderQuickOpen(board.view);
    if (!field) return;
    field.focus();
    field.select();
  };

  board.closeFilter = function () {
    if (window.bfPalette) window.bfPalette.close();
  };

  board.paletteOpen = function () {
    return window.bfPalette ? window.bfPalette.isOpen() : false;
  };

  /**
   * Make a card one the page is drawing, then open it.
   *
   * Three facts the dialog reads are the page's own: the lane it is in (the narrow layout shows
   * one), whether that lane is folded, and the order the drawn cards come in. A card opened from
   * another lane without this is drawn nowhere, and the dialog's position counts it as none.
   */
  board.reveal = function (id) {
    var view = board.view;
    if (!view) return;
    var card = board.findCard(view, id);
    if (!card) return;
    board.showLane(card.lane);
    if (board.collapsed && board.collapsed[card.lane] === true) {
      board.collapsed[card.lane] = false;
      board.render(view);
    }
    board.closeFilter();
    board.openCard(id);
  };

  /** Open the match the arrow keys are on; nothing when the list is empty. */
  board.openMatch = function () {
    var id = (board.matchIds || [])[board.matchAt];
    if (id !== undefined) board.reveal(id);
  };

  /** Move along the list, wrapping at both ends like the board's own j/k. */
  function move(delta) {
    var ids = board.matchIds || [];
    if (ids.length === 0) return;
    board.matchAt = (board.matchAt + delta + ids.length) % ids.length;
    paintActive();
  }

  var field = node("board-filter");
  if (field) {
    field.addEventListener("keydown", function (event) {
      if (event.key === "ArrowDown" || (event.ctrlKey && event.key === "n")) {
        event.preventDefault();
        move(1);
      } else if (event.key === "ArrowUp" || (event.ctrlKey && event.key === "p")) {
        event.preventDefault();
        move(-1);
      } else if (event.key === "Enter") {
        event.preventDefault();
        board.openMatch();
      }
    });
  }
  // The bar's prompt line opens it — never toggles: a click on a trigger while the palette is
  // open is a reader reaching for the field they are already in, and Esc or the backdrop closes.
  var trigger = node("board-quick-open");
  if (trigger) {
    trigger.addEventListener("click", function () {
      board.openFilter();
    });
  }
})();`;
