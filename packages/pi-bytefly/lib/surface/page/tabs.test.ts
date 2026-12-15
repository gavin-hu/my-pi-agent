/**
 * The strip's door, held to the sheet it draws with.
 *
 * `tabStrip` is the one place a page asks for a strip of places, so this is where the three
 * meanings and the one paint meet: a panel strip is a tablist whose tabs name their panels, a
 * filter is a group of pressed buttons with no panel behind it, a route strip is a named nav of
 * anchors whose current one is `aria-current`. The cases read the emitted markup rather than the
 * source, because a page writes this as a string that no type checker sees.
 *
 * The board's two strips are pinned here as fixtures. Its own suite pins the page that interpolates
 * them, so the pair is the diff the design asked for: the door reproduces what the page served
 * before it existed, class for class and attribute for attribute.
 */

import { describe, expect, test } from "bun:test";
import { tablistScript, tabStrip } from "./tabs.ts";
import { tabItemNode } from "./client/dom.ts";
import { WEB_COMPONENTS_CSS } from "../web/components.ts";
import { kitNamesIn, rulesClass } from "../../../../../test/helpers/web-classes.ts";

/** The board's View strip: the tablist the six strips were measured against. */
const BOARD_VIEW = `<div class="bf-tabs" id="board-view" role="tablist" aria-label="View">
<button type="button" class="bf-tabs__item" id="board-view-board" data-value="board" role="tab" aria-controls="board-view-panel-board" aria-selected="true" tabindex="0">Board</button>
<button type="button" class="bf-tabs__item" id="board-view-team" data-value="team" role="tab" aria-controls="board-view-panel-team" aria-selected="false" tabindex="-1">Team</button>
</div>`;

/** The board's lane picker: the host a frame fills, with nothing drawn before it arrives. */
const BOARD_PICKER = '<div class="bf-tabs bf-tabs--fill" id="board-picker" role="group" aria-label="Lane"></div>';

/** The board's wiring: the strip in its control row, exposed for the page to select from a URL. */
const SCRIPT = tablistScript({ rootId: "board-view", globalName: "bfTabs" });

describe("the tablist's script", () => {
	test("names the strip it wires, and leaves a page without one alone", () => {
		expect(SCRIPT).toContain('document.getElementById("board-view")');
		// A page serves no strip on some routes, and a frame can replace one: the body must answer
		// nothing rather than throw on its first paint.
		expect(SCRIPT).toContain("if (!root) return;");
	});

	test("keeps its state in the markup, which is what a screen reader reads", () => {
		// The two attributes a tablist is read through, and the roving tab stop that makes one Tab
		// land on the strip rather than on every tab.
		expect(SCRIPT).toContain('setAttribute("aria-selected", on ? "true" : "false")');
		expect(SCRIPT).toContain('setAttribute("tabindex", on ? "0" : "-1")');
		// The panel is the tab's own fact, declared in the markup the door emitted.
		expect(SCRIPT).toContain('tab.getAttribute("aria-controls")');
		expect(SCRIPT).toContain("panel.hidden = !on");
		// Nothing is stored: the document is the state, for as long as the document lives.
		expect(SCRIPT).not.toContain("localStorage");
		expect(SCRIPT).not.toContain("sessionStorage");
	});

	test("starts from the tab the page served, so a frame cannot undo the address", () => {
		expect(SCRIPT).toContain('served[at].getAttribute("aria-selected") === "true"');
	});

	test("moves with the arrows, Home and End, and activates as it moves", () => {
		for (const key of ['"ArrowLeft"', '"ArrowRight"', '"ArrowUp"', '"ArrowDown"', '"Home"', '"End"']) {
			expect(SCRIPT, key).toContain(key);
		}
		// Every panel is already in the document, so moving the tab is showing the place: the strip
		// a reader arrows across must not need a second key to show what it landed on.
		expect(SCRIPT).toContain("select(valueOf(tabs[next]), true)");
	});

	test("tells the page once, through an event, and selects from the page once, through its name", () => {
		// What a view *is* — its address, its frame, what a panel holds — belongs to the page, so the
		// kit hands it over rather than deciding it.
		expect(SCRIPT).toContain('new CustomEvent("bf:tab"');
		expect(SCRIPT).toContain("detail: { id: chosen.id, value: value }");
		expect(SCRIPT).toContain("window.bfTabs = {");
		expect(SCRIPT).toContain("select: function (value) { select(value, false); }");
		// A page that names no global gets no global: the sheet's rule is that a card owns its own
		// surface, and a `window.bf` nobody asked for is a name two pages can fight over.
		expect(tablistScript({ rootId: "x" })).not.toContain("window.");
	});

	test("dispatches only when the value moved, so a repaint is not a second decision", () => {
		expect(SCRIPT).toContain("if (changed)");
		expect(SCRIPT).toContain("var changed = value !== current");
	});

	test("reads a click on the count as a click on the place", () => {
		// The count is a child of the item, so the node a reader hits is rarely the tab itself.
		expect(SCRIPT).toContain("event.target.closest ? event.target.closest('[role=\"tab\"]')");
	});
});

describe("the strip's door", () => {
	test("reproduces the board's tablist, which is what the six strips were measured against", () => {
		const strip = tabStrip({
			mode: "panel",
			id: "board-view",
			label: "View",
			selected: "board",
			items: [
				{ label: "Board", value: "board" },
				{ label: "Team", value: "team" },
			],
		});
		expect(`${strip}`).toBe(BOARD_VIEW);
	});

	test("reproduces the board's picker as a host with nothing in it", () => {
		expect(`${tabStrip({ mode: "filter", id: "board-picker", label: "Lane", items: null })}`).toBe(BOARD_PICKER);
	});

	test("draws a panel strip as a tablist, with one tab in the Tab order", () => {
		const strip = tabStrip({
			mode: "panel",
			id: "s",
			label: "View",
			selected: "b",
			items: [
				{ label: "A", value: "a" },
				{ label: "B", value: "b" },
			],
		});
		// The tablist the tabs belong to: an orphan `role="tab"` inside a group is a control a screen
		// reader can reach and nothing can answer (#1376).
		expect(strip).toContain('role="tablist"');
		expect(strip).toContain('role="tab" aria-controls="s-panel-a" aria-selected="false" tabindex="-1"');
		expect(strip).toContain('role="tab" aria-controls="s-panel-b" aria-selected="true" tabindex="0"');
		// A tab's id and its panel's id both derive from the strip's, so a page cannot name one and
		// leave the other to a literal.
		expect(strip).toContain('id="s-a"');
		expect(strip).toContain('aria-controls="s-panel-a"');
	});

	test("draws a filter as pressed buttons, filled, and captioned the way a rail names it", () => {
		const strip = tabStrip({
			mode: "filter",
			id: "rv-view",
			label: "Show",
			caption: "Show",
			selected: "all",
			items: [
				{ label: "All", value: "all" },
				{ label: "Commented", value: "commented" },
			],
		});
		// The caption is what names the group: a sentence drawn nowhere on the page is not a name.
		expect(strip).toContain('<p class="bf-tabs__label" id="rv-view-label">Show</p>');
		expect(strip).toContain('id="rv-view" role="group" aria-labelledby="rv-view-label"');
		// A filter narrows what a pane shows, so it carries the fill and no tablist: there is no
		// panel behind a pressed button, and a `role="tab"` would promise one.
		expect(strip).toContain('class="bf-tabs bf-tabs--fill"');
		expect(strip).not.toContain('role="tab"');
		expect(strip).toContain('data-value="all" aria-pressed="true">All</button>');
		expect(strip).toContain('data-value="commented" aria-pressed="false">Commented</button>');
	});

	test("draws a route strip as a named nav, its current route through aria-current", () => {
		const strip = tabStrip({
			mode: "links",
			id: "browse-view",
			label: "Markdown view",
			selected: "raw",
			items: [
				{ label: "rendered", value: "rendered", href: "/view/a.md" },
				{ label: "raw", value: "raw", href: "/view/a.md?raw=1" },
			],
		});
		// A preset and a rendered/raw pair are addresses the page serves, so they are links; a tab
		// role with no tablist above it was the defect that started the card.
		expect(strip).toContain('<nav class="bf-tabs" id="browse-view" aria-label="Markdown view">');
		expect(strip).not.toContain('role="tab"');
		expect(strip).toContain('href="/view/a.md">rendered</a>');
		expect(strip).toContain('href="/view/a.md?raw=1" aria-current="page">raw</a>');
	});

	test("carries a count in the kit's own slot, after a space, so it reads and is drawn", () => {
		const strip = tabStrip({
			mode: "filter",
			id: "board-picker",
			label: "Lane",
			selected: "open",
			items: [{ label: "Open", value: "open", count: "3/12" }],
		});
		// The count is what the place lists, printed where a reader separates it from the name: no
		// page inlines a number into a label again, which is how the board's picker read before.
		expect(strip).toContain('>Open <span class="bf-tabs__count">3/12</span></button>');
	});

	test("emits only classes the sheet rules, and the count as the kit's part", () => {
		const strip = tabStrip({
			mode: "panel",
			id: "s",
			label: "View",
			selected: "a",
			className: "page-class",
			items: [{ label: "A", value: "a", count: "2" }],
		});
		for (const name of kitNamesIn(strip)) expect(rulesClass(WEB_COMPONENTS_CSS, name), name).toBe(true);
	});

	test("escapes a label, a value, a tooltip and a href", () => {
		const strip = tabStrip({
			mode: "links",
			id: "s",
			label: "A <strip>",
			items: [{ label: "<b>", value: 'a"b', href: "/x?a=1&b=2", title: "<i>" }],
		});
		expect(strip).toContain("&lt;b&gt;");
		expect(strip).toContain("&quot;");
		expect(strip).toContain("&amp;");
		expect(strip).not.toContain("<b>");
		expect(strip).not.toContain("<i>");
	});

	test("draws the one item shape a client builds, so a repaint cannot fork it", () => {
		// The runtime's twin, because a page that fills its strip from a frame has no string door to
		// call. Both write the class, the value and the count slot; a page that spells either is what
		// the class test's fence refuses.
		const source = String(tabItemNode);
		expect(source).toContain('"bf-tabs__item"');
		expect(source).toContain('setAttribute("data-value"');
		expect(source).toContain('setAttribute("aria-pressed"');
		expect(source).toContain('"bf-tabs__count"');
	});
});
