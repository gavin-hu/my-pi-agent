/**
 * The modal kit: the `<dialog>` markup every page emits and the one runtime that opens it
 * natively, focuses it explicitly, closes on Esc, and returns focus safely.
 *
 * The markup contract is read at the string door because a page writes it as a template literal;
 * the script's own contract is read as text for the same reason, and the browser suites prove
 * that the body actually runs in a page.
 */

import { describe, expect, test } from "bun:test";
import { raw } from "../../base/html.ts";
import { keysButton } from "./atoms.ts";
import { keysSheet } from "./controls.ts";
import { dialog, dialogScript, keysDialogScript } from "./dialog.ts";

/** The board's palette wiring: a dialog a reader opens from the bar's prompt line. */
const PALETTE = dialogScript({ dialogId: "board-filter-dialog", globalName: "bfPalette" });

describe("the dialog's markup", () => {
	test("is one native dialog wrapping a panel that is not a tab stop", () => {
		const markup = dialog({
			id: "approve-dialog",
			labelId: "approve-title",
			body: raw('<h2 id="approve-title">Approve?</h2><button id="approve-cancel">Cancel</button>'),
		});
		expect(markup).toContain('<dialog class="bf-dialog" id="approve-dialog" hidden aria-labelledby="approve-title">');
		expect(markup).toContain('<div class="bf-dialog__panel" tabindex="-1">');
		expect(markup).not.toContain('role="dialog"');
		expect(markup).not.toContain("aria-modal");
		expect(markup).toContain("</dialog>");
	});

	test("takes a page's own panel class, escaped like every other attribute", () => {
		const markup = dialog({
			id: "card-dialog",
			labelId: "card-title",
			panelClass: "board-dialog__panel",
			body: raw("<p>x</p>"),
		});
		expect(markup).toContain('class="bf-dialog__panel board-dialog__panel" tabindex="-1"');
		const escaped = dialog({ id: "x", labelId: "y", panelClass: 'a"b', body: raw("") });
		expect(escaped).toContain('class="bf-dialog__panel a&quot;b"');
	});

	test("draws the shared key sheet natively, with Close focused as the safe default", () => {
		const sheet = keysSheet([{ keys: "?", label: "this sheet" }]);
		expect(sheet).toContain('<dialog class="bf-dialog" id="keys-dialog" hidden aria-labelledby="keys-title">');
		expect(sheet).toContain('<button type="button" class="bf-btn" id="keys-close" autofocus>Close</button>');
		expect(sheet).not.toContain("aria-modal");
	});
});

describe("the dialog's script", () => {
	test("opens with showModal and keeps hidden synced around it", () => {
		expect(PALETTE).toContain("dialog.hidden = false;");
		expect(PALETTE).toContain('typeof dialog.showModal === "function"');
		expect(PALETTE).toContain("dialog.showModal()");
		expect(PALETTE).toContain("if (dialog.open) dialog.close();");
		expect(PALETTE).toContain("dialog.hidden = true;");
		const opening = PALETTE.indexOf("dialog.hidden = false;");
		expect(opening).toBeGreaterThan(-1);
		expect(opening).toBeLessThan(PALETTE.indexOf("dialog.showModal()"));
		expect(PALETTE.indexOf("dialog.close()")).toBeLessThan(PALETTE.indexOf("dialog.hidden = true;"));
	});

	test("focuses the autofocus target, else the panel, else the first tabbable", () => {
		expect(PALETTE).toContain('dialog.querySelector("[autofocus]")');
		expect(PALETTE).toContain('var panel = dialog.querySelector(".bf-dialog__panel");');
		expect(PALETTE).toContain("if (canFocus(auto)) return auto;");
		expect(PALETTE).toContain("if (panel && panel.getClientRects");
		expect(PALETTE).toContain("focusInto(initialFocus())");
		// The tab-stop selector leaves tabindex="-1" out: the panel is where focus lands, not a stop.
		expect(PALETTE).toContain('[tabindex]:not([tabindex="-1"])');
		expect(PALETTE).not.toContain("FOCUSABLE");
	});

	test("closes on Escape in capture, with the native cancel as fallback, before the page sees it", () => {
		expect(PALETTE).toContain('dialog.addEventListener("cancel"');
		expect(PALETTE).toContain("event.preventDefault();");
		expect(PALETTE).toContain("if (!isOpen()) return;");
		expect(PALETTE).toContain('if (event.key !== "Escape") return;');
		expect(PALETTE).toContain("event.stopPropagation();");
		expect(PALETTE).toContain("}, true);");
	});

	test("pulls focus back inside while open, and never returns it to body or a hidden node", () => {
		expect(PALETTE).toContain('document.addEventListener("focusin"');
		expect(PALETTE).toContain("dialog.contains(target)");
		expect(PALETTE).toContain("node !== document.body");
		expect(PALETTE).toContain("node.getClientRects && node.getClientRects().length > 0");
		expect(PALETTE).toContain('openerId !== "" ? document.getElementById(openerId)');
		expect(PALETTE).toContain('document.querySelector("main[tabindex]")');
	});

	test("accepts an explicit return-to id and keeps the trigger as the sheet's fallback", () => {
		expect(PALETTE).toContain("open: function (returnToId) { toggle(true, returnToId); }");
		expect(PALETTE).toContain('returnId = returnTo || "";');
		expect(PALETTE).toContain('returnId !== "" ? document.getElementById(returnId)');
		const keys = keysDialogScript("keys-open");
		expect(keys).toContain('document.getElementById("keys-open")');
		expect(keys).toContain('document.getElementById("keys-dialog")');
		expect(keys).toContain('document.getElementById("keys-close")');
		expect(keys).toContain("window.bfKeys");
		expect(() => new Function(keys)).not.toThrow();
	});

	test("writes the state on the trigger that opened the sheet, and moves it on a walk", () => {
		expect(keysButton()).toContain('aria-haspopup="dialog" aria-expanded="false"');
		expect(PALETTE).toContain('trigger.setAttribute("aria-expanded", String(isOpen()));');
		expect(PALETTE).toContain('if (trigger) trigger.setAttribute("aria-expanded", String(open));');
		expect(PALETTE).toContain('element.hasAttribute("aria-haspopup")');
		expect(PALETTE).toContain("stamped = document.activeElement;");
		const walk = PALETTE.indexOf("if (open && isOpen())");
		expect(walk).toBeGreaterThan(-1);
		expect(walk).toBeLessThan(PALETTE.indexOf("if (open === isOpen()) return;"));
	});

	test("leaves a dialog with no trigger alone, and a page-opened one with no click listener", () => {
		expect(dialogScript({ dialogId: "x" })).toContain("var trigger = null;");
		expect(() => new Function(PALETTE)).not.toThrow();
		const own = dialogScript({ dialogId: "x", triggerId: "quick-open", pageOpens: true });
		expect(own).toContain('trigger.setAttribute("aria-expanded", String(isOpen()));');
		expect(own).not.toContain('trigger.addEventListener("click"');
	});
});
