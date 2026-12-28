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

import type { KeyHint } from "@gavin-hu/pi-bytefly/lib/surface/page/controls.ts";
import { escapeHtml } from "@gavin-hu/pi-bytefly/lib/base/escape.ts";
import { raw, type Html } from "@gavin-hu/pi-bytefly/lib/base/html.ts";
import { dialog } from "@gavin-hu/pi-bytefly/lib/surface/page/dialog.ts";

/** One group of bindings: the surface its keys act on, the head it wears, and the rows under it. */
export interface KeyGroup {
	id: string;
	label: string;
	rows: readonly KeyHint[];
}

/**
 * The bindings, grouped by where they act.
 *
 * The page had one flat list, which read as one scope; it has three — the works, the mails, and the keys
 * that work anywhere — and a reader scanning for a key needs to know where it acts before what it does.
 * The order inside a group is the order a reader moves: walk, cross, open, then the door out.
 *
 * `/` sits in the last group because it is the page's one filter and both surfaces wear it: the works'
 * lanes and the desk's card column narrow from the same query (#1716).
 */
export const BOARD_KEY_GROUPS: readonly KeyGroup[] = [
	{
		id: "works",
		label: "works",
		rows: [
			{ keys: ["j", "k"], label: "Walk the focused lane, or the record's rows" },
			{ keys: "Enter", label: "Open the focused card, or pick a match" },
		],
	},
	{
		id: "mails",
		label: "mails",
		rows: [
			{ keys: ["h", "l"], label: "Move between the cards, the mails and the message" },
			{ keys: ["j", "k"], label: "Walk the focused column, or the message's chain" },
			{ keys: "Enter", label: "Open the focused card or mail" },
		],
	},
	{
		id: "any",
		label: "anywhere",
		rows: [
			{ keys: ["/", "Ctrl/Cmd+K"], label: "Filter the cards by title, note, owner, or #id" },
			{ keys: "w", label: "Who is here: the roster sheet" },
			{ keys: "t", label: "Next tab: Works, Mails" },
			{ keys: "Esc", label: "Close the sheet or record, leave a message, clear the filter" },
			{ keys: "?", label: "This sheet" },
		],
	},
];

/** Every binding, flat and in the groups' order: one list for a caller that does not group. */
export const BOARD_KEYS: readonly KeyHint[] = BOARD_KEY_GROUPS.flatMap((group) => group.rows);

/**
 * The one-line key hints the page's footer carries, one per view.
 *
 * The footer is the page's one permanent line and `?` is where the whole table lives, so this is the
 * short form a reader meets without opening anything. It sits beside {@link BOARD_KEY_GROUPS} so the
 * keys a hint names and the bindings that implement them are edited in one place; the page suite
 * holds every key named here to a row in that table.
 */
export const BOARD_KEY_HINTS: Record<"works" | "mails", string> = {
	works: "j/k walk · Enter open · / filter · t next tab · ? keys",
	mails: "h/l panes · j/k walk · Enter open · / filter · ? keys",
};

/**
 * The sheet `?` opens: the page's keys, grouped by the surface they act on.
 *
 * The kit's `keysSheet` draws one flat list, and this page's three scopes are the fact a reader scans
 * for first. The markup is the kit's own — `<dialog>`, `bf-keys`, `bf-kbd`, the ids
 * `keysDialogScript` looks for — with a page-owned group head above each `<dl>`, so the sheet still
 * opens and closes through the one dialog script and a page that does not group keeps the atom.
 */
export function boardKeysSheet(note: string): Html {
	const kbd = (key: string): string => `<kbd class="bf-kbd">${escapeHtml(key)}</kbd>`;
	const groups = BOARD_KEY_GROUPS.map((group) => {
		const rows = group.rows
			.map((row) => {
				const keys =
					typeof row.keys === "string"
						? kbd(row.keys)
						: row.keys.map(kbd).join(` <span class="board-keys__or">/</span> `);
				return `<div><dt>${keys}</dt><dd>${escapeHtml(row.label)}</dd></div>`;
			})
			.join("\n");
		return `<h3 class="board-keys__group">${escapeHtml(group.label)}</h3>\n<dl class="bf-keys">${rows}</dl>`;
	}).join("\n");
	return dialog({
		id: "keys-dialog",
		labelId: "keys-title",
		body: raw(`<div class="bf-dialog__head"><h2 id="keys-title">Keyboard shortcuts</h2><span class="bf-spacer"></span><button type="button" class="bf-btn" id="keys-close" autofocus>Close</button></div>
${groups}
<p class="bf-keys__note">${escapeHtml(note)}</p>`),
	});
}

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
})();`;
