/**
 * The kit's entry: one walk that prices a screen's body and draws it.
 *
 * Assertions name bounds, roles and counts — what a reader sees and what the budget promises —
 * never literal column padding. The subject is the promise that the frame never draws a row it did
 * not pay for, and never splits one it did.
 */

import { describe, expect, test } from "bun:test";
import { stripTerminalSequences, visibleWidth } from "@earendil-works/pi-tui";
import { fakeTheme } from "../../../../../test/helpers/fakes.ts";
import { clip } from "./fit.ts";
import { type ListRow, listRowLines } from "./rows.ts";
import {
	DEFAULT_BODY_ROWS,
	type DrawnBody,
	type DrawnRows,
	placeScreen,
	type Screen,
	screenComponent,
} from "./screen.ts";

const row = (label: string, extra: Partial<ListRow> = {}): ListRow => ({ label, ...extra });

/** The kit's own row grammar, as a surface hands it over: one entry, its own fold. */
const line: DrawnRows<ListRow>["line"] = (one, width, selected) => listRowLines(fakeTheme, width, { ...one, selected });

const bodyOf = (rows: readonly ListRow[]): DrawnBody<ListRow> => ({ rows, line, empty: "nothing running" });

/** A screen with as little chrome as the kit allows, so the body budget is the only variable. */
const bare = (over: Partial<Screen<ListRow>> = {}): Screen<ListRow> => ({
	title: "jobs",
	body: bodyOf([]),
	hint: ["Esc"],
	...over,
});

/** The lines a placed screen spent on rows, found by matching each drawn row's own lines. */
function drawnRows(screen: Screen<ListRow>, lines: readonly string[], width: number): number {
	const body = screen.body;
	let drawn = 0;
	for (const one of body.rows) {
		const want = listRowLines(fakeTheme, width, one);
		const at = lines.findIndex((text) => text === want[0]);
		if (at < 0) break;
		if (want.some((text, index) => lines[at + index] !== text)) break;
		drawn++;
	}
	return drawn;
}

describe("placeScreen", () => {
	test("draws no more rows than the terminal holds, and says how many it drew", () => {
		const screen = bare({ body: bodyOf(Array.from({ length: 40 }, (_, i) => row(`j${i}`))) });
		const placed = placeScreen(screen, { theme: fakeTheme, width: 40, height: 20 });
		expect(placed.lines.length).toBeLessThanOrEqual(20);
		expect(placed.shown).toBe(drawnRows(screen, placed.lines, 40));
		expect(placed.shown).toBeGreaterThan(0);
	});

	test("a folded row costs the height it declares, and is never split by the budget", () => {
		const rows = Array.from({ length: 6 }, (_, i) => row(`row-${i}-a-very-long-job-name`, { fold: "wrap" }));
		const screen = bare({ body: bodyOf(rows) });
		const placed = placeScreen(screen, { theme: fakeTheme, width: 24, height: 9 });
		expect(placed.shown).toBeGreaterThan(0);
		expect(placed.shown).toBeLessThan(rows.length);
		for (let at = 0; at < placed.shown; at++) {
			const one = rows[at];
			if (one === undefined) break;
			const want = listRowLines(fakeTheme, 24, one);
			expect(want.length).toBeGreaterThan(1);
			const start = placed.lines.findIndex((text) => text === want[0]);
			expect(placed.lines.slice(start, start + want.length)).toEqual(want);
		}
	});

	test("the range line costs a row, so the body gives one back", () => {
		const rows = Array.from({ length: 40 }, (_, i) => row(`j${i}`));
		const without = placeScreen(bare({ body: bodyOf(rows) }), { theme: fakeTheme, width: 40, height: 20 });
		const withRange = placeScreen(bare({ body: bodyOf(rows), range: "1-15 of 40" }), {
			theme: fakeTheme,
			width: 40,
			height: 20,
		});
		expect(withRange.lines.length).toBeLessThanOrEqual(20);
		expect(withRange.shown).toBeLessThan(without.shown);
	});

	test("an empty body draws its own line instead of nothing", () => {
		const placed = placeScreen(bare(), { theme: fakeTheme, width: 40, height: 20 });
		expect(stripTerminalSequences(placed.lines.join("\n"))).toContain("nothing running");
		expect(placed.shown).toBe(0);
	});

	test("a strip is drawn even when every place counts zero", () => {
		const screen = bare({ strip: { places: [{ key: "a", label: "running", count: 0 }], active: "a" } });
		const placed = placeScreen(screen, { theme: fakeTheme, width: 40, height: 20 });
		expect(stripTerminalSequences(placed.lines.join("\n"))).toContain("running");
	});

	test("a lead row is paid for, so the body loses one", () => {
		const rows = Array.from({ length: 40 }, (_, i) => row(`j${i}`));
		const plain = placeScreen(bare({ body: bodyOf(rows) }), { theme: fakeTheme, width: 40, height: 20 });
		const led = placeScreen(bare({ body: bodyOf(rows), lead: { rows: [row("18% used", { marker: false })], line } }), {
			theme: fakeTheme,
			width: 40,
			height: 20,
		});
		expect(led.shown).toBe(plain.shown - 1);
	});

	test("a pane's lines are priced by their lines, not by their entries", () => {
		const lines = Array.from({ length: 40 }, (_, i) => `log line ${i}`);
		const screen: Screen<string> = {
			title: "logs",
			body: { rows: lines, line: (text, width) => clip(`  ${text}`, width), empty: "" },
			hint: ["Esc"],
		};
		const placed = placeScreen(screen, { theme: fakeTheme, width: 40, height: 20 });
		expect(placed.shown).toBeGreaterThan(0);
		expect(placed.lines.length).toBeLessThanOrEqual(20);
		expect(placed.shown).toBe(placed.lines.length - 4);
	});

	test("the selected entry is the one the row renderer is told about", () => {
		const rows = [row("first"), row("second")];
		const screen = bare({ body: { rows, line, empty: "", selected: 1 } });
		const placed = placeScreen(screen, { theme: fakeTheme, width: 40, height: 20 });
		expect(stripTerminalSequences(placed.lines.join("\n"))).toContain("❯");
	});

	test("every line fits the width it was given, at any width", () => {
		const rows = Array.from({ length: 12 }, (_, i) => row(`a-long-job-name-${i}`, { fold: "wrap", trailing: "12s" }));
		for (const width of [12, 20, 40, 80]) {
			const placed = placeScreen(bare({ body: bodyOf(rows) }), { theme: fakeTheme, width, height: 24 });
			for (const text of placed.lines) expect(visibleWidth(text)).toBeLessThanOrEqual(width);
		}
	});

	test("a body that keeps a height of its own is padded, so a place cannot resize the frame", () => {
		const six = bare({ body: bodyOf(Array.from({ length: 6 }, (_, i) => row(`j${i}`))) });
		const one = bare({ body: { ...bodyOf([row("only")]), minRows: 6 } });
		const at = { theme: fakeTheme, width: 40, height: 24 };
		// The same frame a six-row body draws: the pad fills the place, and nothing else moves.
		expect(placeScreen(one, at).lines.length).toBe(placeScreen(six, at).lines.length);
	});

	test("a terminal too short for the pad wins, and the body takes what it can", () => {
		const rows = Array.from({ length: 3 }, (_, i) => row(`j${i}`));
		const screen = bare({ body: { ...bodyOf(rows), minRows: 40 } });
		const placed = placeScreen(screen, { theme: fakeTheme, width: 40, height: 10 });
		expect(placed.lines.length).toBeLessThanOrEqual(10);
		expect(placed.shown).toBe(3);
	});

	test("an unknown terminal height falls back to the kit's body rows, not to nothing", () => {
		const rows = Array.from({ length: 40 }, (_, i) => row(`j${i}`));
		const placed = placeScreen(bare({ body: bodyOf(rows) }), { theme: fakeTheme, width: 40 });
		expect(placed.shown).toBe(DEFAULT_BODY_ROWS);
	});
});

describe("screenComponent", () => {
	test("renders the placement's lines and reports what it drew", () => {
		const rows = Array.from({ length: 40 }, (_, i) => row(`j${i}`));
		const screen = bare({ body: bodyOf(rows) });
		const mount = screenComponent(() => screen, { theme: fakeTheme, height: 20 });
		const lines = mount.render(40);
		expect(lines).toEqual(placeScreen(screen, { theme: fakeTheme, width: 40, height: 20 }).lines);
		expect(mount.placed?.shown).toBeGreaterThan(0);
	});

	test("invalidate drops the placement it reported", () => {
		const mount = screenComponent(() => bare(), { theme: fakeTheme, height: 20 });
		mount.render(40);
		mount.invalidate();
		expect(mount.placed).toBeUndefined();
	});
});

/**
 * The ladder: what the frame gives up, in one order, when the slot is too short.
 *
 * The detail block goes first, then the summary's blank, then the range row. The hint row and the
 * closing rule are never shed — they are the dock's bottom edge, and a screen that loses them is a
 * screen whose keys a reader cannot find (#1386).
 */
describe("the ladder", () => {
	const rows = Array.from({ length: 40 }, (_, at) => row(`j${at}`));
	const screen = bare({
		body: bodyOf(rows),
		summary: ["3 worktrees"],
		detail: ["path  /repo", "branch  worktree-a"],
		range: (from: number, shown: number) =>
			from > 0 || from + shown < rows.length ? `showing ${from + 1}-${from + shown}` : undefined,
	});

	test("keeps everything when the slot has room", () => {
		const placed = placeScreen(screen, { theme: fakeTheme, width: 40, height: 24 });
		const text = placed.lines.join("\n");
		expect(text).toContain("path  /repo");
		expect(text).toContain("3 worktrees");
		expect(text).toContain("showing");
	});

	test("sheds the detail block first, and nothing else", () => {
		const placed = placeScreen(screen, { theme: fakeTheme, width: 40, height: 9 });
		const text = placed.lines.join("\n");
		expect(text).not.toContain("path  /repo");
		expect(text).toContain("3 worktrees");
		expect(placed.lines.length).toBeLessThanOrEqual(9);
	});

	test("sheds the summary's blank next, and keeps the strip", () => {
		const placed = placeScreen(screen, { theme: fakeTheme, width: 40, height: 7 });
		const text = placed.lines.join("\n");
		expect(text).not.toContain("path  /repo");
		expect(text).toContain("3 worktrees");
	});

	test("drops the range row last, and never the hint row or the closing rule", () => {
		const placed = placeScreen(screen, { theme: fakeTheme, width: 40, height: 6 });
		const text = placed.lines.join("\n");
		expect(text).not.toContain("showing");
		expect(text).toContain("Esc");
		expect(placed.lines.at(-1)).toMatch(/^─+$/);
	});
});
