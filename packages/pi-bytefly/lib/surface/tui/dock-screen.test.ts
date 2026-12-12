/**
 * The docked detail pane's height: what it draws must be what the terminal holds.
 *
 * `frame.test.ts` owns the row arithmetic and `interaction.test.ts` owns the screen's behaviour.
 * This suite holds the claim neither can: that `renderDetail` tells `screenFrame` about every
 * row it draws, so a frame that is one row over is caught here rather than in a dock that
 * clips the screen's own footer.
 */

import { describe, expect, test } from "bun:test";
import { fakeTheme } from "../../../../../test/helpers/fakes.ts";
import { DockListScreen, type DetailContents } from "./dock-screen.ts";
import type { ScreenHint } from "./frame.ts";
import { plainRule } from "./rules.ts";

/** The facts a real focused row carries: key/value lines the pane places above its body. */
const FACTS = ["Task the auth module", "Cwd /repo", "Usage 2k"];

/** One row, opened on a pane of `body` lines, drawing into a terminal `height` rows tall. */
class FactScreen extends DockListScreen<string> {
	constructor(
		private readonly body: string[],
		private readonly factLines: string[],
		height: number,
	) {
		super({
			theme: fakeTheme,
			title: "Facts",
			detailTitle: "Facts Detail",
			emptyList: "Nothing here.",
			emptyDetail: "No lines yet.",
			requestRender: () => {},
			onClose: () => {},
			viewportRowsSource: height,
		});
	}

	protected rows(): readonly string[] {
		return ["r1"];
	}

	protected idOf(row: string): string {
		return row;
	}

	protected rowLine(row: string, width: number): string {
		return ` ${row}`.slice(0, Math.max(1, width));
	}

	protected detailBlock(): string[] {
		return [];
	}

	protected summaryCells(rows: readonly string[]): string[] {
		return [`${rows.length} rows`];
	}

	protected listHints(): ScreenHint[] {
		return ["Esc close"];
	}

	protected detailHints(): ScreenHint[] {
		return ["Esc back"];
	}

	protected detailFor(row: string): DetailContents {
		return { title: row, lines: this.body, facts: () => this.factLines };
	}

	protected handleVerb(): void {}
}

/** Open the one row on a pane of `lines`, drawing into a `height`-row terminal. */
function open(lines: number, facts: string[], height: number): string[] {
	const body = Array.from({ length: lines }, (_, index) => `body ${index}`);
	const screen = new FactScreen(body, facts, height);
	screen.handleInput("\r");
	return screen.render(60);
}

describe("a detail pane's height", () => {
	test("fills a known terminal exactly, with the facts and the range row counted", () => {
		// Every body below fills its window, so the screen owes the terminal its own rows and not one
		// more. The blank under the facts is the lead's row: a screen that counts it as the body's
		// first row spends a row it still draws, and the dock clips the footer it wrote last.
		for (const height of [14, 24]) {
			expect(open(40, FACTS, height).length).toBe(height);
			// A pane one terminal tall never fits the rows left beside three facts and a footer, so
			// this is the window that also prints its range row.
			expect(open(height, FACTS, height).length).toBe(height);
			// Without facts the arithmetic was already right, so it must stay right.
			expect(open(40, [], height).length).toBe(height);
		}
	});

	test("keeps the closing rule last, so the footer survives the dock's clip", () => {
		for (const height of [14, 24]) {
			const lines = open(40, FACTS, height);
			expect(lines.at(-2)).toContain("Esc back");
			expect(lines.at(-1)).toBe(plainRule(fakeTheme, 60));
		}
	});
});

/**
 * Two places over one list, so `Tab` files and restores the row under the cursor.
 *
 * The base owns that memory — one row id per place — because three boards had each written it and
 * two had not, and "where I left off" is the same promise on every screen.
 */
class PlaceScreen extends DockListScreen<string> {
	private place: "a" | "b" = "a";

	constructor() {
		super({
			theme: fakeTheme,
			title: "Places",
			detailTitle: "Place",
			emptyList: "Nothing here.",
			emptyDetail: "No lines yet.",
			requestRender: () => {},
			onClose: () => {},
			viewportRowsSource: 20,
		});
	}

	/** Put the cursor on a row, the way a navigation key would. */
	use(id: string): void {
		this.cursor.id = id;
	}

	/** The row the cursor is on, as the list sees it after a render. */
	on(): string | undefined {
		this.render(40);
		return this.focusedRow;
	}

	protected rows(): readonly string[] {
		return this.place === "a" ? ["a1", "a2", "a3"] : ["b1", "b2"];
	}

	protected idOf(row: string): string {
		return row;
	}

	protected rowLine(row: string): string {
		return row;
	}

	protected detailBlock(): string[] {
		return [];
	}

	protected strip(): { places: readonly { key: string; label: string; count: number }[]; active: string } {
		return {
			places: [
				{ key: "a", label: "A", count: 3 },
				{ key: "b", label: "B", count: 2 },
			],
			active: this.place,
		};
	}

	protected listHints(): ScreenHint[] {
		return [];
	}

	protected detailHints(): ScreenHint[] {
		return [];
	}

	protected detailFor(row: string): DetailContents {
		return { title: row, lines: [] };
	}

	protected handleVerb(): void {}

	protected onTab(delta: number): boolean {
		this.filePlace();
		this.place = delta > 0 ? "b" : "a";
		this.restorePlace();
		this.resort();
		return true;
	}
}

describe("the place memory", () => {
	test("files the row it leaves and restores the row it comes back to", () => {
		const screen = new PlaceScreen();
		screen.use("a3");
		expect(screen.on()).toBe("a3");
		// `Tab` files `a3` under place A and opens B on its first row.
		screen.handleInput("\t");
		expect(screen.on()).toBe("b1");
		screen.use("b2");
		expect(screen.on()).toBe("b2");
		// `Shift+Tab` files `b2` under B and comes back to the row A was left on.
		screen.handleInput("\x1b[Z");
		expect(screen.on()).toBe("a3");
		screen.handleInput("\t");
		expect(screen.on()).toBe("b2");
	});

	test("clamps a remembered row that the place no longer holds", () => {
		const screen = new PlaceScreen();
		screen.use("a3");
		screen.handleInput("\t");
		expect(screen.on()).toBe("b1");
		// A id that is not in this place's list cannot hold the cursor: it lands on the first row.
		screen.use("gone");
		expect(screen.on()).toBe("b1");
	});
});
