/**
 * The tab strip: the markup a page emits and the script that keeps its selection and focus.
 *
 * `tabStrip` is the one place a page asks for a strip of places, so the three meanings and the
 * one paint meet here. `tablistScript` wires a panel strip's roving tab stop, its panel and its
 * arrows, telling the page what the view became through one event.
 */

import { escapeHtml, jsIdentifier, jsString } from "../../base/escape.ts";
import { type Html, raw } from "../../base/html.ts";

/**
 * How a strip of places means what it shows: panels it swaps, a filter that narrows a pane, or a
 * set of route links.
 *
 * The mode is the whole decision a page makes. It carries the semantics — `role="tablist"` and its
 * roving tab stop, a group of pressed buttons, or a nav of anchors — and the paint: a filter fills
 * the accent because it is a mode a reader answers, while a place and a route ink it. One mode per
 * strip, so no page can paint a tablist's selection one way and a filter's another.
 */
export type TabMode = "panel" | "filter" | "links";

/** One place in a strip. */
export interface TabItem {
	/** Visible label, escaped. */
	label: string;
	/** What the item selects, and the tail of its id (`{strip}-{value}`). */
	value: string;
	/** What the place lists — `3/12` for a pulled lane — printed in the kit's count slot. */
	count?: string;
	/** The route a link item opens. A links-mode item without one is drawn as text. */
	href?: string;
	/** The panel a tab controls; the default is `{strip}-panel-{value}`. */
	controls?: string;
	/** Hover text, escaped. */
	title?: string;
	/** A place a reader cannot take yet: buttons only, because an anchor has no disabled state. */
	disabled?: boolean;
}

/** Options for {@link tabStrip}. */
export interface TabStripOptions {
	/** What the strip means, which decides its roles and its paint. */
	mode: TabMode;
	/** The strip's id; every item id derives from it. */
	id: string;
	/** The strip's name: its `aria-label`, or the caption's text when there is one. */
	label: string;
	/** A visible caption above the strip, which then names it through `aria-labelledby`. */
	caption?: string;
	/** The selected item's value. */
	selected?: string;
	/** The places, or `null` for a host a client fills after its first frame. */
	items: readonly TabItem[] | null;
	/** A page's own class, code-authored, appended after the kit's. */
	className?: string;
}

/** The item's id: the strip's own name, then the value it selects. */
function tabItemId(stripId: string, value: string): string {
	return `${stripId}-${value}`;
}

/** The item's content: the label, and the count in the kit's slot after a space, so it reads. */
function tabItemText(item: TabItem): string {
	const label = escapeHtml(item.label);
	return item.count === undefined ? label : `${label} <span class="bf-tabs__count">${escapeHtml(item.count)}</span>`;
}

/** The attributes every item shares: its id, the value it selects, a tooltip. */
function tabItemBase(stripId: string, item: TabItem): string {
	const title = item.title === undefined ? "" : ` title="${escapeHtml(item.title)}"`;
	return `id="${escapeHtml(tabItemId(stripId, item.value))}" data-value="${escapeHtml(item.value)}"${title}`;
}

/** One tab: a panel behind it, a roving tab stop, and the state a tablist is read through. */
function tabPanelItem(stripId: string, item: TabItem, selected: string | undefined): string {
	const on = item.value === selected;
	const controls = item.controls ?? `${stripId}-panel-${item.value}`;
	const disabled = item.disabled ? " disabled" : "";
	return `<button type="button" class="bf-tabs__item" ${tabItemBase(stripId, item)} role="tab" aria-controls="${escapeHtml(controls)}" aria-selected="${on}" tabindex="${on ? "0" : "-1"}"${disabled}>${tabItemText(item)}</button>`;
}

/** One filter: a pressed button, and no panel, because it narrows what the pane already shows. */
function tabFilterItem(stripId: string, item: TabItem, selected: string | undefined): string {
	const disabled = item.disabled ? " disabled" : "";
	return `<button type="button" class="bf-tabs__item" ${tabItemBase(stripId, item)} aria-pressed="${item.value === selected}"${disabled}>${tabItemText(item)}</button>`;
}

/** One route: an anchor, and `aria-current` where the page it names is the one being read. */
function tabLinkItem(stripId: string, item: TabItem, selected: string | undefined): string {
	const href = item.href === undefined ? "" : ` href="${escapeHtml(item.href)}"`;
	const current = item.value === selected ? ' aria-current="page"' : "";
	return `<a class="bf-tabs__item" ${tabItemBase(stripId, item)}${href}${current}>${tabItemText(item)}</a>`;
}

/**
 * A strip of places: the one door a page asks for its panels, its filter, or its route links.
 *
 * `mode` decides what the markup means and how the kit paints it, so the three semantics cannot be
 * spelled three ways and an orphan `role="tab"` cannot be written: a panel strip emits the tablist
 * its tabs belong to, a filter emits pressed buttons with no panel, and a route strip emits a named
 * nav of anchors. `items: null` is the host a client fills after its first frame — the board's lane
 * picker — so a page with no frame yet draws no empty cell.
 *
 * A count is the place's own total — what that place lists — and never what a filter left; a
 * result like "3 of 12 files" is a tag beside the strip, not a cell inside it.
 */
export function tabStrip(options: TabStripOptions): Html {
	const items = options.items ?? [];
	const render = options.mode === "panel" ? tabPanelItem : options.mode === "filter" ? tabFilterItem : tabLinkItem;
	const body = items.map((item) => render(options.id, item, options.selected)).join("\n");
	const inner = body === "" ? "" : `\n${body}\n`;
	const id = escapeHtml(options.id);
	const fill = options.mode === "filter" ? " bf-tabs--fill" : "";
	const page = options.className === undefined ? "" : ` ${options.className}`;
	const named =
		options.caption === undefined ? ` aria-label="${escapeHtml(options.label)}"` : ` aria-labelledby="${id}-label"`;
	const caption =
		options.caption === undefined
			? ""
			: `<p class="bf-tabs__label" id="${id}-label">${escapeHtml(options.caption)}</p>\n`;
	// A route strip is a nav and a named landmark; the other two name a group. No role is stated for
	// the nav, because `nav` already is one and a role attribute would be a second name for it.
	const root =
		options.mode === "links"
			? `<nav class="bf-tabs${page}" id="${id}"${named}>${inner}</nav>`
			: `<div class="bf-tabs${fill}${page}" id="${id}" role="${options.mode === "panel" ? "tablist" : "group"}"${named}>${inner}</div>`;
	return raw(`${caption}${root}`);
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
		? `window.${jsIdentifier(options.globalName)} = {
    select: function (value) { select(value, false); },
    current: function () { return current; }
  };`
		: "";
	return `(function () {
  "use strict";
  var root = document.getElementById(${jsString(options.rootId)});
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
