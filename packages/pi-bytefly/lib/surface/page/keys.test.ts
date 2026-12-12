/**
 * The two scripts a page splices: the tablist's behaviour, and the dialog's own two states.
 *
 * A tablist is four things a page must not restate — the selection read through `aria-selected`,
 * one tab stop, the panel each tab controls, the arrows in the drawn order — so the body is read
 * here rather than trusted: no type checker sees a template literal, and a page's own suite cannot
 * tell a shared body from a copy. The browser suites that drive the served page prove it runs; this
 * one proves what it says. The dialog's trigger is the second half of the same rule: the element a
 * reader presses to open a sheet is the element that reports whether it is open.
 */

import { describe, expect, test } from "bun:test";
import { keysButton } from "./atoms.ts";
import { dialogScript, tablistScript } from "./keys.ts";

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

describe("the dialog's two states", () => {
	/** The board's palette wiring: a dialog a reader opens from the bar's prompt line. */
	const PALETTE = dialogScript({ dialogId: "board-filter-dialog", globalName: "bfPalette" });

	test("declares the closed state in the markup, so a page without a script says something true", () => {
		// The trigger is the only element that can answer "is this open", and the sheet starts shut.
		expect(keysButton()).toContain('aria-haspopup="dialog" aria-expanded="false"');
	});

	test("writes the state the sheet is in, at load and on every toggle", () => {
		// A static `false` in the markup outlived the sheet it described: the script wrote `hidden`
		// and never the state, so a reader was told the sheet was shut while it was open.
		expect(PALETTE).toContain('trigger.setAttribute("aria-expanded", String(isOpen()));');
		expect(PALETTE).toContain('if (trigger) trigger.setAttribute("aria-expanded", String(open));');
	});

	test("leaves a dialog with no trigger alone", () => {
		// The card dialog is opened by a row that a frame replaces, so it names no trigger: the
		// state is written for the one element the script was handed, and for nothing else.
		expect(dialogScript({ dialogId: "x" })).toContain("var trigger = null;");
		expect(() => new Function(PALETTE)).not.toThrow();
	});

	test("keeps the click with the page that opens a sheet itself", () => {
		// The board's palette trigger sets the query, focuses the field and paints the list from its own
		// handler, so the script owns the state alone: a second listener here would toggle it shut.
		const own = dialogScript({ dialogId: "x", triggerId: "quick-open", pageOpens: true });
		expect(own).toContain('trigger.setAttribute("aria-expanded", String(isOpen()));');
		expect(own).not.toContain('trigger.addEventListener("click"');
	});

	test("states the sheet on the trigger that opened it, and moves it on a walk", () => {
		// A dialog with many triggers names none of them: the state goes on the element that opened
		// it, and only when that element declares a popup — an open from the body writes nothing.
		expect(PALETTE).toContain('element.hasAttribute("aria-haspopup")');
		expect(PALETTE).toContain("stamped = document.activeElement;");
		// The walk opens a sheet that is already open, so the re-stamp sits above the early return:
		// written after it, row one would stay expanded while the dialog shows card five.
		const walk = PALETTE.indexOf("if (open && isOpen())");
		expect(walk).toBeGreaterThan(-1);
		expect(walk).toBeLessThan(PALETTE.indexOf("if (open === isOpen()) return;"));
	});
});
