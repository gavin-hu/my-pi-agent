/**
 * The docked list screen's life: its hooks, its empty states, opening and closing a detail pane, a
 * live re-read, its verbs, its confirmations, and the hints it is handed.
 *
 * One of the three suites `interaction.test.ts` became (#1248): the keys are
 * [`cursor.test.ts`](./cursor.test.ts) and what a line says is [`place.test.ts`](./place.test.ts).
 * The footer status controller's lifecycle is the sibling it used to point at, and that suite now
 * lives beside the job it draws for — `packages/pi-bytefly/extensions/job/status-controller.test.ts`.
 *
 * The three screens and their row fixture live in `test/helpers/fixtures/dock-screen.ts`: they are
 * the world this file builds, and a copy per suite is a body two files share.
 */

import { describe, expect, test } from "bun:test";
import { visibleWidth } from "@earendil-works/pi-tui";
import type { DetailContents } from "./dock-screen.ts";
import {
	type DockRow,
	FeatureScreen,
	ProseScreen,
	StubScreen,
	renderFrame,
	sampleRows,
} from "../../../../../test/helpers/fixtures/dock-screen.ts";
import { wheelEvent } from "../../../../../test/helpers/input.ts";

describe("DockListScreen prose panes and scope labels", () => {
	test("names the header and the empty line through the hooks", () => {
		const screen = new ProseScreen(sampleRows());
		expect(renderFrame(screen)[0]).toContain("Inbox");
		screen.setRows([]);
		expect(renderFrame(screen).some((line) => line.includes("No unread mail."))).toBe(true);
	});

	test("wraps a prose body to the width, re-wraps on a resize, and never says following", () => {
		const screen = new ProseScreen(sampleRows());
		screen.handleInput("\r");
		const wide = renderFrame(screen, 80).filter((line) => line.includes("contract"));
		const narrow = renderFrame(screen, 40).filter((line) => line.includes("contract"));
		expect(narrow.length).toBeGreaterThan(wide.length);
		for (const width of [40, 80]) {
			for (const line of renderFrame(screen, width)) expect(visibleWidth(line)).toBeLessThanOrEqual(width);
		}
		expect(renderFrame(screen, 80).join("\n")).not.toContain("following");
	});

	test("returns from prose to a line pane without stale text", () => {
		const screen = new ProseScreen(sampleRows());
		screen.handleInput("\r");
		expect(renderFrame(screen)[0]).toContain("integrator");
		screen.handleInput("\x1b");
		screen.handleInput("j");
		screen.handleInput("\r");
		expect(renderFrame(screen)[0]).toContain("r2");
		expect(renderFrame(screen).some((line) => line.includes("plain line"))).toBe(true);
		expect(renderFrame(screen).join("\n")).not.toContain("contract v2");
	});

	test("closes a prose pane when its row disappears", () => {
		const screen = new ProseScreen(sampleRows());
		screen.handleInput("\r");
		expect(renderFrame(screen)[0]).toContain("integrator");
		screen.setRows([]);
		const lines = renderFrame(screen);
		expect(lines[0]).toContain("Inbox");
		expect(lines.some((line) => line.includes("No unread mail."))).toBe(true);
	});
});
describe("DockListScreen", () => {
	test("does not answer Pi's focus check, so the host never assigns the flag", () => {
		// `isFocusable` is `"focused" in component`, and TUI then writes
		// `component.focused = true`: a read-only accessor under that name throws on
		// the way back to the editor. The screen's own selection is `focusedRow`.
		const screen = new StubScreen(sampleRows());
		expect("focused" in screen).toBe(false);
	});

	test("draws the title rule, the summary, the rows, a focus block, and the hint", () => {
		const lines = renderFrame(new StubScreen(sampleRows()));
		expect(lines[0]).toContain("Stub");
		expect(lines.some((line) => line.includes("2 rows"))).toBe(true);
		expect(lines.some((line) => line.includes("> first"))).toBe(true);
		expect(lines.some((line) => line.includes("detail of r1"))).toBe(true);
		expect(lines.some((line) => line.includes("Esc close"))).toBe(true);
	});

	test("draws an empty state instead of rows", () => {
		const lines = renderFrame(new StubScreen([]));
		expect(lines.some((line) => line.includes("Nothing here."))).toBe(true);
		expect(lines.some((line) => line.includes("0 rows"))).toBe(true);
	});

	test("moves the focus with j/k and keeps it on the same row after a re-sort", () => {
		const screen = new StubScreen(sampleRows());
		screen.handleInput("j");
		expect(renderFrame(screen).some((line) => line.includes("> second"))).toBe(true);
		// r2 finishes and sorts below r1: the focus must stay on r2, not on index 1.
		screen.setRows([
			{ id: "r3", label: "third", active: true },
			{ id: "r2", label: "second", active: false },
			{ id: "r1", label: "first", active: true },
		]);
		const lines = renderFrame(screen);
		expect(lines.some((line) => line.includes("> second"))).toBe(true);
		expect(lines.some((line) => line.includes("detail of r2"))).toBe(true);
	});

	test("jumps to the ends of the list on g/G", () => {
		// The pair `/worktree`'s page promises: the shared matcher owns it, so every
		// docked list answers it without a branch of its own.
		const rows: DockRow[] = ["a", "b", "c", "d"].map((id) => ({ id, label: id, active: true }));
		const screen = new StubScreen(rows);
		screen.handleInput("G");
		expect(renderFrame(screen).some((line) => line.includes("> d"))).toBe(true);
		screen.handleInput("g");
		expect(renderFrame(screen).some((line) => line.includes("> a"))).toBe(true);
	});

	test("opens a detail pane on Enter and returns on Escape", () => {
		const screen = new StubScreen(sampleRows());
		screen.handleInput("\r");
		const open = renderFrame(screen);
		expect(open[0]).toContain("Stub Detail · r1 first");
		expect(open.some((line) => line.includes("line one"))).toBe(true);
		screen.handleInput("\x1b");
		expect(renderFrame(screen)[0]).toContain("Stub");
	});

	test("shows the empty-detail state for a row with no lines", () => {
		const empty = new (class extends StubScreen {
			protected detailFor(row: DockRow): DetailContents {
				return { title: row.id, lines: [] };
			}
		})(sampleRows());
		empty.handleInput("\r");
		expect(renderFrame(empty).some((line) => line.includes("No lines yet."))).toBe(true);
	});

	test("delegates a list verb with the focused row", () => {
		const screen = new StubScreen(sampleRows());
		screen.handleInput("d");
		screen.handleInput("j");
		screen.handleInput("d");
		expect(screen.verbs).toEqual(["d:r1", "d:r2"]);
	});

	test("shows a confirmation and acts only on accept", () => {
		const screen = new StubScreen(sampleRows());
		let deleted = 0;
		screen.askToDelete(() => {
			deleted++;
		});
		expect(renderFrame(screen).some((line) => line.includes("Delete r1? y/N"))).toBe(true);
		// A navigation key is left alone while the question is up.
		screen.handleInput("j");
		expect(deleted).toBe(0);
		expect(renderFrame(screen).some((line) => line.includes("Delete r1? y/N"))).toBe(true);
		screen.handleInput("y");
		expect(deleted).toBe(1);
		expect(renderFrame(screen).some((line) => line.includes("Delete r1? y/N"))).toBe(false);
	});

	test("dismisses a confirmation without acting", () => {
		const screen = new StubScreen(sampleRows());
		let deleted = 0;
		screen.askToDelete(() => {
			deleted++;
		});
		screen.handleInput("n");
		expect(deleted).toBe(0);
		expect(renderFrame(screen).some((line) => line.includes("Delete r1? y/N"))).toBe(false);
	});

	test("shows feedback in place of the hints until the next key", () => {
		const screen = new StubScreen(sampleRows());
		screen.show("r1 already finished; nothing to kill.");
		expect(renderFrame(screen).some((line) => line.includes("nothing to kill"))).toBe(true);
		screen.handleInput("j");
		expect(renderFrame(screen).some((line) => line.includes("nothing to kill"))).toBe(false);
	});

	test("closes on Escape and q", () => {
		for (const key of ["\x1b", "q"]) {
			const screen = new StubScreen(sampleRows());
			screen.handleInput(key);
			expect(screen.didClose).toBe(true);
		}
	});

	test("keeps a range note when the rows exceed the viewport", () => {
		const many = Array.from({ length: 40 }, (_, index) => ({
			id: `r${index}`,
			label: `row ${index}`,
			active: true,
		}));
		const screen = new StubScreen(many, 14);
		const lines = renderFrame(screen);
		expect(lines.some((line) => /showing 1–\d+ of 40/.test(line))).toBe(true);
		// The wheel moves the focus, which scrolls the window to the last row.
		screen.handleMouse(wheelEvent(40));
		expect(renderFrame(screen).some((line) => /showing \d+–40 of 40/.test(line))).toBe(true);
	});

	test("moves the focus with the wheel in list mode", () => {
		const screen = new StubScreen(sampleRows());
		screen.handleMouse(wheelEvent(1));
		expect(renderFrame(screen).some((line) => line.includes("> second"))).toBe(true);
	});

	test("every line fits the width", () => {
		const screen = new StubScreen(sampleRows());
		for (const width of [12, 30, 80]) {
			for (const line of renderFrame(screen, width)) expect(visibleWidth(line)).toBeLessThanOrEqual(width);
		}
		screen.handleInput("\r");
		for (const width of [12, 30, 80]) {
			for (const line of renderFrame(screen, width)) expect(visibleWidth(line)).toBeLessThanOrEqual(width);
		}
	});
});
describe("DockListScreen optional members", () => {
	test("draws width-aware facts above the body and counts them against the height", () => {
		const source = Array.from({ length: 40 }, (_, index) => `body ${index}`);
		const open = (facts: string[]): FeatureScreen => {
			const screen = new FeatureScreen(sampleRows(), 14);
			screen.lines = { r1: source };
			screen.facts = facts;
			screen.handleInput("\r");
			return screen;
		};

		const plain = open([]);
		const withFacts = open(["Task the auth module", "Cwd /repo", "Usage 2k"]);
		const bodyLines = (screen: FeatureScreen): number =>
			renderFrame(screen).filter((line) => line.includes("body ")).length;

		const lines = renderFrame(withFacts);
		for (const fact of ["Task", "Cwd", "Usage"]) {
			expect(lines.some((line) => line.includes(fact))).toBe(true);
		}
		// The facts sit above the body, and their rows come out of the pane's budget.
		const firstFact = lines.findIndex((line) => line.includes("Task"));
		const firstBody = lines.findIndex((line) => line.includes("body "));
		expect(firstFact).toBeGreaterThanOrEqual(0);
		expect(firstBody).toBeGreaterThan(firstFact);
		expect(bodyLines(withFacts)).toBeLessThan(bodyLines(plain));
	});

	test("re-reads a live pane on every frame", () => {
		const screen = new FeatureScreen(sampleRows());
		screen.handleInput("\r");
		expect(renderFrame(screen).some((line) => line.includes("first read"))).toBe(true);

		// No refresh call: a live screen's source is read while rendering.
		screen.lines = { r1: ["second read"] };
		const lines = renderFrame(screen);
		expect(lines.some((line) => line.includes("second read"))).toBe(true);
		expect(lines.some((line) => line.includes("first read"))).toBe(false);
	});

	test("returns to the list when a live row disappears", () => {
		const screen = new FeatureScreen(sampleRows());
		screen.handleInput("\r");
		expect(renderFrame(screen)[0]).toContain("Feature Detail");

		screen.setRows([]);
		const lines = renderFrame(screen);
		expect(lines[0]).toContain("Feature");
		expect(lines[0]).not.toContain("Detail");
		expect(lines.some((line) => line.includes("Nothing here."))).toBe(true);
	});

	test("offers a verb inside the pane and only consumes what it handles", () => {
		const screen = new FeatureScreen(sampleRows());
		screen.handleInput("\r");
		screen.handleInput("c");
		screen.handleInput("j");

		// The verb saw both keys; it claimed `c` and left `j` for the pane to scroll.
		expect(screen.verbs).toEqual(["c:r1", "j:r1"]);
	});

	test("shows a confirmation asked from inside the pane", () => {
		const screen = new FeatureScreen(sampleRows());
		screen.handleInput("\r");
		screen.handleInput("x");
		expect(renderFrame(screen).some((line) => line.includes("Stop r1? y/N"))).toBe(true);
		screen.handleInput("y");
		expect(screen.verbs).toContain("stop:r1");
		expect(renderFrame(screen).some((line) => line.includes("Stop r1? y/N"))).toBe(false);
	});

	test("passes the rows to the list hints and the open row to the detail hints", () => {
		const screen = new FeatureScreen(sampleRows());
		renderFrame(screen);
		expect(screen.hintRows.at(-1)).toBe(2);

		screen.handleInput("\r");
		renderFrame(screen);
		expect(screen.hintDetail.at(-1)).toBe("r1");
	});

	test("keeps a pane fixed between frames when it is not live", () => {
		// StubScreen has a pollable source but no live pane: its lines wait for the host.
		const screen = new StubScreen(sampleRows());
		screen.handleInput("\r");
		expect(renderFrame(screen)).toEqual(renderFrame(screen));
	});
});
