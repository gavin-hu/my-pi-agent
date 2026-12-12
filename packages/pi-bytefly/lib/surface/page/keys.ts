/** Options for {@link dialogScript}. */
export interface DialogOptions {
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
	const click = options.pageOpens
		? `// The page's own handler opens this sheet: the trigger reports the state, and takes no click here.`
		: `trigger.addEventListener("click", function () { toggle(); });`;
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
  /**
   * The element the state is written on, which is the trigger that opened the sheet.
   *
   * It is not the opener: focus goes back to the row the reader opened from, while the state follows
   * the card on screen — a walk from card to card moves one and not the other, and merging them
   * would send focus to the last card read rather than the first.
   */
  var stamped = null;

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
  /** The state, written on the element that opened the sheet — when it says it opens one. */
  function stateOn(element, open) {
    if (element && element.setAttribute && element.hasAttribute("aria-haspopup"))
      element.setAttribute("aria-expanded", String(open));
  }
  function toggle(force) {
    var open = force === undefined ? dialog.hidden : force;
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
    dialog.hidden = !open;
    if (trigger) trigger.setAttribute("aria-expanded", String(open));
    if (open) {
      opener = document.activeElement;
      openerId = opener && opener.id ? opener.id : "";
      stamped = opener;
      stateOn(stamped, true);
      var first = focusables()[0];
      if (first) first.focus();
    } else {
      stateOn(stamped, false);
      stamped = null;
      if (opener) {
        // A frame can replace the node that opened this — the board rebuilds a lane when a card in
        // it moves — so a detached opener is looked up again by id, and focus returns to the card
        // rather than to the document.
        var target = opener.isConnected === false && openerId !== "" ? document.getElementById(openerId) : opener;
        if (target && target.focus) target.focus();
        opener = null;
        openerId = "";
      }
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

/** Options for {@link tablistScript}. */
export interface TablistOptions {
	/** Id of the strip's root: the element `tabStrip` drew with `role="tablist"`. */
	rootId: string;
	/** Property to expose on `window`, so the page can select a tab from its own truth. */
	globalName?: string;
}

/**
 * The keyboard and the state a tablist owes, wired from the markup `tabStrip` emits.
 *
 * A tablist is four things a page must not restate: the selection read through `aria-selected`, a
 * roving `tabindex` so one Tab lands on the strip rather than on every tab, the panel each tab
 * names through `aria-controls`, and the arrows in the order the tabs are drawn. The markup is the
 * state — this script keeps nothing of its own beyond the value it last painted — and the page is
 * told through one `bf:tab` event, because what a view *is* (its address, its frame, what a panel
 * holds) belongs to the page. It answers from the other side through `window[globalName].select`,
 * so a frame or an address that moves the view moves the strip, and neither direction is a second
 * copy of which tab is showing.
 */
export function tablistScript(options: TablistOptions): string {
	const expose = options.globalName
		? `window.${options.globalName} = {
    select: function (value) { select(value, false); },
    current: function () { return current; }
  };`
		: "";
	return `(function () {
  "use strict";
  var root = document.getElementById("${options.rootId}");
  // A page that serves no strip, and one whose strip a frame replaced, both land here: the wiring
  // is additive, so no strip means nothing to wire rather than a client that throws on first paint.
  if (!root) return;
  var current = "";

  function items() {
    return Array.prototype.slice.call(root.querySelectorAll('[role="tab"]'));
  }
  function valueOf(tab) {
    return tab.getAttribute("data-value") || tab.id;
  }
  function panelOf(tab) {
    var id = tab.getAttribute("aria-controls");
    return id ? document.getElementById(id) : null;
  }

  /** Show one value: the two states a tablist is read through, and the panel each tab controls. */
  function select(value, focus) {
    var tabs = items();
    var chosen = null;
    for (var i = 0; i < tabs.length; i++) {
      var on = valueOf(tabs[i]) === value;
      tabs[i].setAttribute("aria-selected", on ? "true" : "false");
      tabs[i].setAttribute("tabindex", on ? "0" : "-1");
      var panel = panelOf(tabs[i]);
      if (panel) panel.hidden = !on;
      if (on) chosen = tabs[i];
    }
    // A value no tab names is the page's state and the markup having parted: leaving the strip
    // whole says so, where hiding every panel would read as a page that lost its content.
    if (chosen === null) return;
    var changed = value !== current;
    current = value;
    if (focus) chosen.focus();
    if (changed)
      root.dispatchEvent(new CustomEvent("bf:tab", { bubbles: true, detail: { id: chosen.id, value: value } }));
  }

  // The markup is where the selection starts: a served page names its tab, and a client that
  // selected before the first frame would undo the address the reader opened.
  var served = items();
  for (var at = 0; at < served.length; at++) {
    if (served[at].getAttribute("aria-selected") === "true") current = valueOf(served[at]);
  }

  // Automatic activation, because every panel is already in the document: arrowing across the
  // strip shows each place a reader lands on, which is what the strip it replaces did.
  root.addEventListener("keydown", function (event) {
    var tabs = items();
    if (tabs.length === 0) return;
    var back = event.key === "ArrowLeft" || event.key === "ArrowUp";
    var on = event.key === "ArrowRight" || event.key === "ArrowDown";
    var from = tabs.indexOf(document.activeElement);
    var next = event.key === "Home" ? 0 : event.key === "End" ? tabs.length - 1 : from === -1 ? -1 : (from + (back ? -1 : 1) + tabs.length) % tabs.length;
    if (!(back || on || event.key === "Home" || event.key === "End") || next === -1) return;
    event.preventDefault();
    select(valueOf(tabs[next]), true);
  });

  // A click anywhere in an item selects it: the count is a child of the item, so the node a
  // reader hits is rarely the tab itself, and a strip whose number is dead is a strip with a hole.
  root.addEventListener("click", function (event) {
    var tab = event.target && event.target.closest ? event.target.closest('[role="tab"]') : null;
    if (tab && tab !== root) select(valueOf(tab), false);
  });

  ${expose}
})();`;
}
