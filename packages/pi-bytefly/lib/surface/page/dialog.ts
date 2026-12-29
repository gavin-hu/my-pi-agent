/**
 * The one modal kit: the `<dialog>` markup a page emits and the script that opens it natively.
 *
 * Every modal uses the browser's own top layer through `showModal()`, so the page behind it is
 * inert and sequential focus stays inside without a hand-rolled trap. The markup keeps the
 * `hidden` attribute in sync with the script, so a page without JavaScript shows it closed and
 * existing hidden-state readers stay truthful.
 */

import { escapeHtml, jsIdentifier, jsString } from "../../base/escape.ts";
import { type Html, raw } from "../../base/html.ts";

/** Options for {@link dialog}: the dialog's own ids and the body inside its panel. */
export interface DialogOptions {
	/** Id of the dialog root. */
	id: string;
	/** Id of the heading that names it, through `aria-labelledby`. */
	labelId: string;
	/** A page's own class on the inner panel, code-authored. */
	panelClass?: string;
	/** The trusted markup inside the panel. */
	body: Html;
}

/**
 * A native modal dialog: the root is the top-layer element, and its panel is the pointer-click
 * target and the no-autofocus fallback, never a tab stop.
 */
export function dialog(options: DialogOptions): Html {
	const panel = options.panelClass === undefined ? "" : ` ${escapeHtml(options.panelClass)}`;
	return raw(
		`<dialog class="bf-dialog" id="${escapeHtml(options.id)}" hidden aria-labelledby="${escapeHtml(options.labelId)}"><div class="bf-dialog__panel${panel}" tabindex="-1">${options.body}</div></dialog>`,
	);
}

/** Options for {@link dialogScript}. */
export interface DialogScriptOptions {
	/** Id of the dialog root: the element carrying `.bf-dialog` and `hidden`. */
	dialogId: string;
	/** Id of the dialog's own close button, when the markup has one. */
	closeId?: string;
	/** Id of the page's trigger button, when the dialog opens from one. */
	triggerId?: string;
	/**
	 * Whether the page opens this sheet from its own handler, so the trigger reports the state but
	 * takes no click from this script. The board's palette is the one: its trigger sets the query,
	 * focuses the field and paints the list, which is the page's work and not a toggle.
	 */
	pageOpens?: boolean;
	/** Property to expose on `window`, so the page can open and close it. */
	globalName?: string;
}

/** Everything inside a dialog that can take a tab stop, in DOM order. `tabindex="-1"` is excluded. */
const TABBABLE =
	'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';

/**
 * The wiring every modal in the kit shares: native open and close, explicit initial focus, the
 * backdrop, Escape, return focus, and a focus guard while it is open.
 *
 * The dialog is modal before this script runs too: the markup carries `hidden`, so a page without
 * JavaScript shows it closed rather than half-open.
 *
 * Value-only: the open state is the dialog's own `hidden` attribute (synced with `open`), and the
 * element that opened it lives in this script's closure.
 */
export function dialogScript(options: DialogScriptOptions): string {
	const trigger = options.triggerId ? `document.getElementById(${jsString(options.triggerId)})` : "null";
	const closer = options.closeId ? `document.getElementById(${jsString(options.closeId)})` : "null";
	const click = options.pageOpens
		? `// The page's own handler opens this sheet: the trigger reports the state, and takes no click here.`
		: `trigger.addEventListener("click", function () { toggle(); });`;
	const expose = options.globalName
		? `window.${jsIdentifier(options.globalName)} = {
    open: function (returnToId) { toggle(true, returnToId); },
    toggle: toggle,
    close: function () { toggle(false); },
    isOpen: isOpen
  };`
		: "";
	return `(function () {
  "use strict";
  var dialog = document.getElementById(${jsString(options.dialogId)});
  if (!dialog) return;
  var opener = null;
  /** The id the opener carried, which outlives the node a frame may replace. */
  var openerId = "";
  /** An explicit return target passed to open(), preferred over the trigger when the opener is gone. */
  var returnId = "";
  /**
   * The element the state is written on, which is the trigger that opened the sheet.
   *
   * It is not the opener: focus goes back to the row the reader opened from, while the state follows
   * the card on screen — a walk from card to card moves one and not the other, and merging them
   * would send focus to the last card read rather than the first.
   */
  var stamped = null;
  var panel = dialog.querySelector(".bf-dialog__panel");

  function isOpen() {
    return dialog.open && !dialog.hidden;
  }
  /** Every tab stop inside the dialog, in DOM order: the panel's tabindex="-1" is not one. */
  function tabbables() {
    return Array.prototype.filter.call(dialog.querySelectorAll('${TABBABLE}'), function (node) {
      return node.getClientRects && node.getClientRects().length > 0;
    });
  }
  /** Whether a node can take focus now: connected, visible, and not the page's body. */
  function canFocus(node) {
    return !!(
      node &&
      node.focus &&
      node.isConnected !== false &&
      node !== document.body &&
      node !== document.documentElement &&
      node.getClientRects &&
      node.getClientRects().length > 0
    );
  }
  function focusInto(node) {
    if (node && node.focus) node.focus();
  }
  /** An explicit autofocus target, else the panel, else the first tabbable control. */
  function initialFocus() {
    var auto = dialog.querySelector("[autofocus]");
    if (canFocus(auto)) return auto;
    if (panel && panel.getClientRects && panel.getClientRects().length > 0) return panel;
    var nodes = tabbables();
    return nodes.length ? nodes[0] : null;
  }
  /**
   * Where focus goes on close: the opener when it still exists, the opener id it was looked up by,
   * an explicit return-to id, the trigger, then the page's focusable main region — never body, a
   * hidden node, or a detached one.
   */
  function returnTarget() {
    var candidates = [
      opener,
      openerId !== "" ? document.getElementById(openerId) : null,
      returnId !== "" ? document.getElementById(returnId) : null,
      trigger,
      document.querySelector("main[tabindex]"),
      document.querySelector("main")
    ];
    for (var i = 0; i < candidates.length; i++) {
      if (canFocus(candidates[i])) return candidates[i];
    }
    return null;
  }
  /** The state, written on the element that opened the sheet — when it says it opens one. */
  function stateOn(element, open) {
    if (element && element.setAttribute && element.hasAttribute("aria-haspopup"))
      element.setAttribute("aria-expanded", String(open));
  }
  function toggle(force, returnTo) {
    var open = force === undefined ? !isOpen() : force;
    // A walk from card to card opens a sheet that is already open, so the state moves with the
    // reader here, above the early return that second open would otherwise take: the row on
    // screen is the expanded one, and the row left behind is collapsed.
    if (open && isOpen()) {
      if (document.activeElement !== stamped) {
        stateOn(stamped, false);
        stamped = document.activeElement;
        stateOn(stamped, true);
      }
      return;
    }
    if (open === isOpen()) return;
    if (trigger) trigger.setAttribute("aria-expanded", String(open));
    if (open) {
      opener = document.activeElement;
      openerId = opener && opener.id ? opener.id : "";
      returnId = returnTo || "";
      stamped = opener;
      stateOn(stamped, true);
      dialog.hidden = false;
      if (typeof dialog.showModal === "function") dialog.showModal();
      else dialog.setAttribute("open", "");
      focusInto(initialFocus());
    } else {
      stateOn(stamped, false);
      stamped = null;
      if (dialog.open) dialog.close();
      dialog.hidden = true;
      var target = returnTarget();
      if (target) target.focus();
      opener = null;
      openerId = "";
      returnId = "";
    }
  }

  // The state the sheet is read through is the script's, not the page's: a trigger that declared
  // "false" in the markup said so while the sheet was open, and one that declared nothing said
  // nothing at all. It is written here for the same reason tablistScript writes aria-selected —
  // the element that opens a thing is the element that reports whether it is open.
  var trigger = ${trigger};
  if (trigger) {
    trigger.setAttribute("aria-expanded", String(isOpen()));
    ${click}
  }
  var closer = ${closer};
  if (closer) closer.addEventListener("click", function () { toggle(false); });
  dialog.addEventListener("click", function (event) {
    if (event.target === dialog) toggle(false);
  });
  // The native cancel event is the browser's Escape; prevent its own close so the state stays ours.
  dialog.addEventListener("cancel", function (event) {
    event.preventDefault();
    toggle(false);
  });

  // Capture, so Esc closes the dialog before a page handler peels another layer. The Tab
  // guard only catches the two edges and a panel focus: the browser walks the middle itself,
  // and the guard keeps a first-or-last step from landing on the body or the browser chrome.
  document.addEventListener("keydown", function (event) {
    if (!isOpen()) return;
    if (event.key === "Tab") {
      var nodes = tabbables();
      if (nodes.length === 0) { event.preventDefault(); return; }
      var at = nodes.indexOf(document.activeElement);
      var step = event.shiftKey ? -1 : 1;
      if (at === -1) {
        event.preventDefault();
        nodes[event.shiftKey ? nodes.length - 1 : 0].focus();
        return;
      }
      var next = (at + step + nodes.length) % nodes.length;
      if (next === at || (at === 0 && step < 0) || (at === nodes.length - 1 && step > 0)) {
        event.preventDefault();
        nodes[next].focus();
      }
      return;
    }
    if (event.key !== "Escape") return;
    toggle(false);
    event.preventDefault();
    event.stopPropagation();
  }, true);

  // While open, anything that tries to move focus out of the dialog is pulled back inside it:
  // the native top layer makes the rest inert, and a script focusing behind the scrim does not.
  document.addEventListener("focusin", function (event) {
    if (!isOpen()) return;
    var target = event.target;
    if (target === dialog || (target && dialog.contains && dialog.contains(target))) return;
    var into = panel && canFocus(panel) ? panel : initialFocus();
    if (into) into.focus();
  }, true);

  ${expose}
})();`;
}

/**
 * The `?` keyboard sheet's wiring, shared by both clients.
 *
 * `triggerId` is the page's own shortcut button; both served pages open the sheet from
 * `keysButton`'s `#keys-open`, so the id is one the kit owns rather than a page's choice.
 * The sheet's ids are the fixed contract in `keysSheet` (`lib/surface/page/controls.ts`), and the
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
