/**
 * What one line of a screen says and what a pane keeps: the selection marker, the range row, the
 * confirmation layer, and the scrollable line pane.
 *
 * One of the three suites `interaction.test.ts` became (#1248): the keys that drive these are
 * [`cursor.test.ts`](./cursor.test.ts), and the screen that draws them is
 * [`dock-lifecycle.test.ts`](./dock-lifecycle.test.ts).
 */

import { describe, expect, test } from "bun:test";
import { visibleWidth } from "@earendil-works/pi-tui";
import { fakeTheme } from "../../../../../test/helpers/fakes.ts";
import { KEY_DOWN, KEY_END, KEY_HOME, KEY_PAGE_DOWN } from "../../../../../test/helpers/input.ts";
import { ConfirmState } from "./confirm.ts";
import { formatRange, selectionMarker } from "./cursor.ts";
import { LinePane } from "./line-pane.ts";

/** The y/N layer over a request that records its accept. */
function confirmHarness() {
	const state = new ConfirmState();
	const accepted: string[] = [];
	state.ask("Kill j1? y/N", () => accepted.push("yes"));
	return { state, accepted };
}

describe("selectionMarker", () => {
	test("is the accent marker when selected and a same-width blank otherwise", () => {
		const selected = selectionMarker(fakeTheme, true);
		const blank = selectionMarker(fakeTheme, false);
		expect(selected).toContain("❯");
		expect(blank).not.toContain("❯");
		expect(visibleWidth(selected)).toBe(2);
		expect(visibleWidth(blank)).toBe(2);
	});
});

describe("formatRange", () => {
	test("renders a one-based showing row", () => {
		expect(formatRange(fakeTheme, 40, { start: 0, end: 3, total: 10 })).toContain("showing 1–3 of 10");
	});

	test("accepts a custom label for log panes", () => {
		expect(formatRange(fakeTheme, 40, { start: 1, end: 3, total: 10, label: "line" })).toContain("line 2–3 of 10");
	});

	test("never exceeds the width", () => {
		expect(visibleWidth(formatRange(fakeTheme, 5, { start: 100, end: 200, total: 1000 }))).toBeLessThanOrEqual(5);
	});
});
describe("ConfirmState", () => {
	test("holds the question until it is answered", () => {
		const { state } = confirmHarness();
		expect(state.pending?.prompt).toBe("Kill j1? y/N");
	});

	test("accepts on y, Y, and Enter", () => {
		for (const key of ["y", "Y", "\r"]) {
			const { state, accepted } = confirmHarness();
			expect(state.resolve(key)).toBe("accept");
			expect(accepted).toEqual(["yes"]);
			expect(state.pending).toBeUndefined();
		}
	});

	test("dismisses on n, N, Escape, and q without acting", () => {
		for (const key of ["n", "N", "\x1b", "q"]) {
			const { state, accepted } = confirmHarness();
			expect(state.resolve(key)).toBe("dismiss");
			expect(accepted).toEqual([]);
			expect(state.pending).toBeUndefined();
		}
	});

	test("leaves any other key to the screen", () => {
		const { state, accepted } = confirmHarness();
		expect(state.resolve("j")).toBeUndefined();
		expect(state.pending?.prompt).toBe("Kill j1? y/N");
		expect(accepted).toEqual([]);
	});

	test("resolves nothing when no question is pending", () => {
		const state = new ConfirmState();
		expect(state.resolve("y")).toBeUndefined();
	});

	test("a later question replaces an earlier one", () => {
		const state = new ConfirmState();
		const accepted: string[] = [];
		state.ask("first? y/N", () => accepted.push("first"));
		state.ask("second? y/N", () => accepted.push("second"));
		state.resolve("y");
		expect(accepted).toEqual(["second"]);
	});

	test("clearing drops the question", () => {
		const { state, accepted } = confirmHarness();
		state.clear();
		expect(state.pending).toBeUndefined();
		expect(state.resolve("y")).toBeUndefined();
		expect(accepted).toEqual([]);
	});
});
describe("LinePane", () => {
	/** A pane sized two rows with three lines of `j1` output. */
	function jobPane(): LinePane {
		const value = new LinePane();
		value.visible = 2;
		value.open("j1", { title: "j1 build", lines: ["a", "b", "c"], subtitle: "/tmp/j1.log", more: true });
		return value;
	}

	test("open sets the id, title, and subtitle and parks at the tail", () => {
		const value = jobPane();
		expect(value.id).toBe("j1");
		expect(value.title("Job Logs")).toBe("Job Logs · j1 build");
		expect(value.count).toBe(3);
		expect(value.follow).toBe(true);
		expect(value.scroll).toBe(1);
	});

	test("title falls back to the prefix when the row has no title", () => {
		const value = new LinePane();
		value.open("x", { lines: [] });
		expect(value.title("Watch Matches")).toBe("Watch Matches");
	});

	test("update reports no change for an identical buffer", () => {
		const value = jobPane();
		const unchanged = value.update({
			title: "j1 build",
			lines: ["a", "b", "c"],
			subtitle: "/tmp/j1.log",
			more: true,
		});
		expect(unchanged).toBe(false);
	});

	test("update reports a change for new lines and follows the tail", () => {
		const value = jobPane();
		expect(value.update({ lines: ["a", "b", "c", "d"] })).toBe(true);
		expect(value.maxScroll).toBe(2);
		expect(value.scroll).toBe(2);
	});

	test("an omitted field is left alone", () => {
		const value = jobPane();
		value.update({ lines: ["a", "b", "c", "d"] });
		expect(value.subtitleLine()).toContain("/tmp/j1.log");
	});

	test("scrolling up clears follow and returning to the tail restores it", () => {
		const value = jobPane();
		value.setScroll(0);
		expect(value.follow).toBe(false);
		expect(value.subtitleLine()).toContain("paused");
		value.setScroll(value.maxScroll);
		expect(value.follow).toBe(true);
		expect(value.subtitleLine()).toContain("following");
	});

	test("window clamps to the buffer", () => {
		const value = jobPane();
		value.visible = 2;
		expect(value.window()).toEqual({ start: 1, end: 3 });
		value.setScroll(99);
		expect(value.window()).toEqual({ start: 1, end: 3 });
	});

	test("subtitleLine joins the source, the window note, and the follow state", () => {
		const value = jobPane();
		expect(value.subtitleLine()).toBe("/tmp/j1.log · showing last 3 lines · following");
	});

	test("subtitleLine is empty when there is nothing to say", () => {
		const value = new LinePane();
		value.open("x", { lines: [] });
		expect(value.subtitleLine()).toBe("");
	});

	test("handleKey consumes scroll keys and leaves the rest", () => {
		const value = jobPane();
		expect(value.handleKey(KEY_HOME)).toBe(true);
		expect(value.scroll).toBe(0);
		expect(value.handleKey(KEY_END)).toBe(true);
		expect(value.scroll).toBe(1);
		expect(value.handleKey(KEY_DOWN)).toBe(true);
		expect(value.handleKey(KEY_PAGE_DOWN)).toBe(true);
		expect(value.handleKey("g")).toBe(true);
		expect(value.scroll).toBe(0);
		expect(value.handleKey("d")).toBe(false);
	});

	test("fit adopts a new height, clamps, and re-parks a following view", () => {
		const value = jobPane();
		value.fit(1);
		expect(value.maxScroll).toBe(2);
		expect(value.scroll).toBe(2);
		value.setScroll(0);
		value.fit(3);
		expect(value.scroll).toBe(0);
		expect(value.follow).toBe(false);
	});

	test("close drops the buffer and the id", () => {
		const value = jobPane();
		value.close();
		expect(value.id).toBe("");
		expect(value.count).toBe(0);
		expect(value.scroll).toBe(0);
	});

	test("a non-tail pane opens at the top and never reports following", () => {
		const value = new LinePane();
		value.visible = 2;
		value.open("m1", { title: "integrator · event", lines: ["a", "b", "c"] }, false);
		expect(value.tail).toBe(false);
		expect(value.scroll).toBe(0);
		expect(value.follow).toBe(false);
		expect(value.subtitleLine()).not.toContain("following");
		value.setScroll(2);
		expect(value.subtitleLine()).not.toContain("paused");
		value.close();
		expect(value.tail).toBe(true);
	});
});
