/**
 * The team page's chrome rules: elevation, the lane heads on the board page, and the one paper
 * the ask column draws. Chrome-free, because each claim is a stylesheet rule rather than a box.
 */

import { describe, expect, test } from "bun:test";
import { BOARD_CLIENT_JS, BOARD_DESK_JS } from "./client.ts";
import { BOARD_CSS } from "./styles.ts";

describe("the page's elevation", () => {
	test("lifts only the dialog through the kit's tokens, never a literal", () => {
		expect(BOARD_CSS).not.toMatch(/\.bf-lane \.board-row\{[^}]*box-shadow:var\(/);
		expect(BOARD_CSS).toMatch(/\.board-dialog__panel\{[^}]*box-shadow:var\(--shadow-2\)/);
		expect(BOARD_CSS).toMatch(
			/\.bf-lane \.board-row:hover\{transform:translateY\(-2px\);box-shadow:var\(--shadow-1\)\}/,
		);
		for (const shadow of BOARD_CSS.matchAll(/box-shadow:([^;}]+)/g)) {
			if (shadow[1].startsWith("inset ")) continue;
			expect(["none", "var(--shadow-1)", "var(--shadow-2)", "var(--shadow-2)!important"], shadow[1]).toContain(
				shadow[1],
			);
		}
	});
});

describe("the lane head on the board page", () => {
	test("stretches the lanes row, so a lane is as tall as the board", () => {
		expect(BOARD_CSS).toContain(".board-lanes{display:flex;flex-wrap:nowrap;gap:var(--space-4);align-items:stretch}");
		expect(BOARD_CSS).toContain(".board-lane .bf-lane__head{position:sticky;top:0");
		expect(BOARD_CSS).toContain(".board-lane .bf-lane__head{position:sticky;top:0;z-index:1;background:var(--canvas)");
	});

	test("gives the lane fold control its 24px target, and wraps the lane rail on a phone", () => {
		expect(BOARD_CSS).toMatch(/\.board-lane__toggle\{[^}]*min-height:24px/);
		const phone = BOARD_CSS.slice(BOARD_CSS.indexOf("@media (max-width:420px)"));
		expect(phone).toContain(".board-picker{flex-wrap:wrap;gap:var(--space-1)}");
	});

	test("draws the band and desk captions as a lane head: one box, one rule, one 8px step", () => {
		const body = (pattern: RegExp): string => {
			const found = pattern.exec(BOARD_CSS)?.[1];
			expect(found, String(pattern)).toBeDefined();
			return found ?? "";
		};
		const laneHead = body(/^\.bf-lane__head\{([^}]*)\}/m);
		const boardLaneHead = body(/^\.board-lane \.bf-lane__head\{([^}]*)\}/m);
		const bandCaption = body(/^\.board-team \.bf-section__cap\{([^}]*)\}/m);
		const deskHead = body(/^\.board-desk__head\{([^}]*)\}/m);
		expect(laneHead, "the kit's caption line").toContain("align-items:center");
		expect(laneHead, "a 4px pad under the word").toContain("padding-bottom:var(--space-1)");
		expect(laneHead, "the 2px role rule").toContain("border-bottom:2px solid var(--lane-role,var(--border))");
		expect(laneHead, "and an 8px step to its first row").toContain("margin:0 0 var(--space-2)");
		expect(boardLaneHead, "pinned in the pane").toContain("position:sticky;top:0;z-index:1");
		expect(boardLaneHead, "with the caption gap").toContain("gap:var(--space-2)");
		expect(boardLaneHead, "on the canvas").toContain("background:var(--canvas)");
		expect(boardLaneHead, "on the cards' text edge").toContain("padding-inline:var(--space-3)");
		for (const [name, css] of [
			["band caption", bandCaption],
			["desk head", deskHead],
		] as const) {
			expect(css, name).toContain("position:sticky;top:0;z-index:1");
			expect(css, name).toContain("gap:var(--space-2)");
			expect(css, name).toContain("border-bottom:2px solid var(--lane-role,var(--border))");
			expect(css, name).toContain("background:var(--canvas)");
			expect(css, name).toContain("color:var(--muted)");
			expect(css, name).toContain("min-height:calc(var(--space-6) + var(--space-1) + 2px)");
			expect(css, name).toContain("padding:0 var(--space-3) var(--space-1)");
		}
		expect(BOARD_CSS).toContain(".board-team__column > :first-child{margin-bottom:var(--space-2)}");
		expect(BOARD_CSS).toContain(".bf-lane .bf-lane__list{gap:var(--space-2)}");
	});
});

describe("the card dialog's facts", () => {
	test("gives every fact cell a column it can wrap in, never wider than the panel", () => {
		expect(BOARD_CSS).toMatch(
			/\.board-dialog__facts\{[^}]*grid-template-columns:minmax\(6\.5rem,max-content\) minmax\(0,1fr\)/,
		);
		expect(BOARD_CSS).toMatch(/\.board-dialog__facts dd\{[^}]*min-width:0/);
	});
});

describe("the dialogs' head", () => {
	test("gives the close its own column, so both dialogs end it on the head's padding", () => {
		expect(BOARD_CSS).toContain(
			".board-dialog__head{display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:start;column-gap:var(--space-2)}",
		);
		expect(BOARD_CSS).toContain(
			".board-dialog__head-main{display:flex;flex-wrap:wrap;align-items:baseline;gap:var(--space-1) var(--space-3);min-width:0}",
		);
		expect(BOARD_CSS).toContain(
			".board-dialog__head-main h2{flex:1 1 22ch;min-width:50%;font-size:var(--fs-lg);line-height:var(--lh-tight);overflow-wrap:anywhere}",
		);
		// No absolute close and no hardcoded icon width: the grid column sizes the button itself.
		expect(BOARD_CSS).not.toContain("#card-dialog-close{position:absolute");
		expect(BOARD_CSS).not.toContain("padding-right:calc(var(--space-4) + 30px");
	});
});

describe("the mails desk", () => {
	test("draws two columns with the reading one wider, and folds them below 900", () => {
		expect(BOARD_CSS).toContain(
			".board-desk{--desk-list:22rem;display:grid;grid-template-columns:var(--desk-list) minmax(0,1fr)",
		);
		expect(BOARD_CSS).toContain("@media (min-width:1620px){");
		expect(BOARD_CSS).toContain(".board-desk{--desk-list:44rem}");
		expect(BOARD_CSS).toContain("@media (max-width:900px){");
		expect(BOARD_CSS).toContain(".board-desk{display:block;height:auto}");
	});
});

describe("the bar at a phone width", () => {
	test("pairs the quick open and its clear on one line, giving the field the row's rest", () => {
		const phone = BOARD_CSS.slice(BOARD_CSS.indexOf("@media (max-width:420px)"));
		expect(phone).toContain(".board-bar > :last-child{flex:1 1 100%}");
		expect(phone).toContain(".board-filter{width:auto;flex:1 1 8rem}");
	});
});

describe("a lane's foot", () => {
	test("writes the count in warn ink, the sentence in muted, and both on the cards' text edge", () => {
		expect(BOARD_CSS).toContain(
			".board-lane__foot{margin:var(--space-2) 0 0;padding-inline:var(--space-3);color:var(--muted);font:var(--fs-xs) var(--font-ui);line-height:var(--lh-normal)}",
		);
		expect(BOARD_CSS).toContain(".board-lane__foot-count{color:var(--warn);font-variant-numeric:tabular-nums}");
		expect(BOARD_CSS).toContain(
			".bf-lane .board-row{grid-template-columns:minmax(0,1fr);overflow:hidden;padding:var(--space-2) var(--space-3);",
		);
	});
});

describe("the Team tab's rows", () => {
	test("separates its rows with space, and draws no rule on one", () => {
		const pageCss = BOARD_CSS.slice(BOARD_CSS.indexOf("@layer page{"));
		expect(pageCss).not.toContain("border-left");
		expect(pageCss).not.toContain("border-top");
		expect(BOARD_CSS).toContain(
			".board-team .bf-row:not(.board-row):not(.board-agent){display:flex;flex-wrap:wrap;align-content:center;align-items:center;gap:var(--space-1) var(--space-2);min-width:0;padding:var(--team-pad);background:var(--paper);border:0;border-radius:var(--radius-md);cursor:pointer}",
		);
		expect(BOARD_CSS).toContain(
			".board-agent{--paper:var(--raised);display:grid;grid-template-columns:auto minmax(0,1fr);align-items:start;border:0;border-radius:var(--radius-md);padding:var(--team-pad);background:var(--paper)}",
		);
		expect(BOARD_CSS).toContain(
			".bf-lane .board-row{grid-template-columns:minmax(0,1fr);overflow:hidden;padding:var(--space-2) var(--space-3);background:var(--note-paper);border:0;border-radius:var(--radius-md)}",
		);
		const queueRow = /^\.board-queue__row\{([^}]*)\}/m.exec(BOARD_CSS)?.[1] ?? "";
		expect(queueRow).toContain("gap:var(--space-1)");
		expect(queueRow).not.toContain("border");
	});
});

describe("the Team tab's one paper", () => {
	test("names the empty sentence by the class the pane draws, under its heads", () => {
		expect(BOARD_CSS).toContain(".board-queue > .board-team__empty{margin:0}");
		expect(BOARD_CSS).not.toContain(".board-queue > .board-team__none");
	});

	test("draws an ask on the column's own ground, and leaves the tone to the pill", () => {
		expect(BOARD_CSS).not.toMatch(/\.board-queue__row\{[^}]*background/);
		expect(BOARD_CSS).not.toMatch(/\.board-queue__row\{[^}]*--paper:/);
		expect(BOARD_CSS).not.toMatch(/\.board-queue__row\[data-tone="[a-z]+"\]\{--paper:/);
		expect(BOARD_CLIENT_JS).toContain('row.setAttribute("data-tone", decisionTone(entry.kind));');
	});
});

describe("the Mails desk's columns", () => {
	test("puts the list's cap and the pane's head on one box", () => {
		const head = /\.board-desk__head\{[^}]*\}/.exec(BOARD_CSS)?.[0] ?? "";
		const cap = /\.board-team \.bf-section__cap\{[^}]*\}/.exec(BOARD_CSS)?.[0] ?? "";
		for (const clause of [
			"position:sticky;top:0",
			"min-height:calc(var(--space-6) + var(--space-1) + 2px)",
			"padding:0 var(--space-3) var(--space-1)",
			"border-bottom:2px solid var(--lane-role,var(--border))",
		]) {
			expect(head, clause).toContain(clause);
			expect(cap, clause).toContain(clause);
		}
	});

	test("gives the wide list a second card column, and never a third", () => {
		expect(BOARD_CSS).toContain(".board-desk__threads{display:grid;grid-template-columns:minmax(0,1fr)");
		expect(BOARD_CSS).toMatch(
			/@media \(min-width:1620px\)\{\s*\.board-desk__threads\{grid-template-columns:repeat\(2,minmax\(0,1fr\)\)\}/,
		);
		expect(BOARD_CSS).not.toMatch(/grid-template-columns:repeat\(3/);
	});

	test("draws a message as one row, with the whole register under its text", () => {
		const body = /\.board-mail__whole\{[^}]*\}/.exec(BOARD_CSS)?.[0] ?? "";
		expect(body).not.toContain("max-width");
		expect(BOARD_CSS).toContain(".board-desk__said{display:flex;flex-direction:column;gap:var(--space-2)");
		expect(BOARD_CSS).toMatch(/\.board-desk__facts\{[^}]*display:grid/);
		expect(BOARD_DESK_JS).toContain(
			'for (var i = 0; i < paths.length; i++) list.appendChild(el("li", "", paths[i]));',
		);
	});
});
