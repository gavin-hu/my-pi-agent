/** Options for {@link dialogScript}. */
export interface DialogOptions {
	/** Id of the dialog root: the element carrying `.bf-dialog` and `hidden`. */
	dialogId: string;
	/** Id of the dialog's own close button, when the markup has one. */
	closeId?: string;
	/** Id of the page's trigger button, when the dialog opens from one. */
	triggerId?: string;
	/** Property to expose on `window`, so the page can open and close it. */
	globalName?: string;
}

/** Everything inside a dialog that can take focus, in DOM order. */
const FOCUSABLE =
	'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';

/**
 * The wiring every modal in the kit shares: open and close, the backdrop, the
 * `Tab` trap, `Esc`, and focus returning to whatever opened it.
 *
 * A dialog is modal before this script runs too — `aria-modal` and `hidden` are
 * in the markup — so a page without JavaScript still shows it closed rather
 * than half-open.
 *
 * Value-only: the open state is the dialog's own `hidden` attribute, and the
 * element that opened it lives in this script's closure.
 */
export function dialogScript(options: DialogOptions): string {
	const trigger = options.triggerId ? `document.getElementById("${options.triggerId}")` : "null";
	const closer = options.closeId ? `document.getElementById("${options.closeId}")` : "null";
	const expose = options.globalName
		? `window.${options.globalName} = {
    open: function () { toggle(true); },
    toggle: toggle,
    close: function () { toggle(false); },
    isOpen: isOpen
  };`
		: "";
	return `(function () {
  "use strict";
  var dialog = document.getElementById("${options.dialogId}");
  if (!dialog) return;
  var opener = null;
  /** The id the opener carried, which outlives the node a frame may replace. */
  var openerId = "";

  function isOpen() {
    return !dialog.hidden;
  }
  // A button inside a closed dialog has no boxes, so the rects are the test that
  // survives a hidden attribute, a collapsed panel, and a stylesheet swap alike.
  function focusables() {
    var nodes = Array.prototype.filter.call(dialog.querySelectorAll('${FOCUSABLE}'), function (node) {
      return node.getClientRects && node.getClientRects().length > 0;
    });
    // A panel that names itself focusable is where focus lands on open, so the close
    // button is not the first thing a dialog says with its ring. It stays first in the
    // list, which is what keeps Shift+Tab wrapping inside instead of escaping the scrim.
    var panel = dialog.querySelector('[role="dialog"][tabindex]');
    if (panel && panel.getClientRects && panel.getClientRects().length > 0) nodes.unshift(panel);
    return nodes;
  }
  function toggle(force) {
    var open = force === undefined ? dialog.hidden : force;
    if (open === isOpen()) return;
    dialog.hidden = !open;
    if (open) {
      opener = document.activeElement;
      openerId = opener && opener.id ? opener.id : "";
      var first = focusables()[0];
      if (first) first.focus();
    } else if (opener) {
      // A frame can replace the node that opened this — the board rebuilds a lane when a card in
      // it moves — so a detached opener is looked up again by id, and focus returns to the card
      // rather than to the document.
      var target = opener.isConnected === false && openerId !== "" ? document.getElementById(openerId) : opener;
      if (target && target.focus) target.focus();
      opener = null;
      openerId = "";
    }
  }

  var trigger = ${trigger};
  if (trigger) trigger.addEventListener("click", function () { toggle(); });
  var closer = ${closer};
  if (closer) closer.addEventListener("click", function () { toggle(false); });
  dialog.addEventListener("click", function (event) {
    if (event.target === dialog) toggle(false);
  });

  // Tab cycles inside the dialog: leaving it would put focus behind the scrim,
  // where the page looks inert but is not. Every Tab is redirected rather than only
  // the two that wrap, because the panel is the first node and the *container* of the
  // others: a browser's own backwards step from the last node has no sibling to land
  // on and walks out of the dialog instead.
  dialog.addEventListener("keydown", function (event) {
    if (event.key !== "Tab") return;
    var nodes = focusables();
    if (nodes.length === 0) { event.preventDefault(); return; }
    var at = nodes.indexOf(document.activeElement);
    var step = event.shiftKey ? -1 : 1;
    var next = at === -1 ? (event.shiftKey ? nodes.length - 1 : 0) : (at + step + nodes.length) % nodes.length;
    event.preventDefault();
    nodes[next].focus();
  });

  // Capture, so Esc closes the dialog before a page handler peels another layer.
  document.addEventListener("keydown", function (event) {
    if (event.key !== "Escape" || !isOpen()) return;
    toggle(false);
    event.preventDefault();
    event.stopPropagation();
  }, true);

  ${expose}
})();`;
}

/**
 * The `?` keyboard sheet's wiring, shared by both clients.
 *
 * `triggerId` is the page's own shortcut button; both served pages open the sheet from
 * `keysButton`'s `#keys-open`, so the id is one the kit owns rather than a page's choice.
 * The sheet's ids are the fixed contract in `keysSheet` (`lib/surface/page/atoms.ts`), and the
 * page's keydown handler calls in through `window.bfKeys`.
 */
export function keysDialogScript(triggerId: string): string {
	return dialogScript({
		dialogId: "keys-dialog",
		closeId: "keys-close",
		triggerId,
		globalName: "bfKeys",
	});
}
