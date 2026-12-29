/**
 * The scrollable text pane: a caller that mutates and resends its line array is still a
 * change, and the pane keeps its own copy rather than aliasing the caller's.
 */

import { describe, expect, test } from "bun:test";
import { LinePane } from "./line-pane.ts";

describe("LinePane.update", () => {
	test("copies incoming lines so a later caller mutation does not change the pane", () => {
		const pane = new LinePane();
		const lines = ["one"];
		pane.open("j1", { lines });
		lines.push("two");
		expect(pane.lines).toEqual(["one"]);
	});

	test("reports an in-place caller mutation as a change and settles on a repeat", () => {
		const pane = new LinePane();
		const lines = ["one"];
		pane.open("j1", { lines });
		lines.push("two");
		expect(pane.update({ lines })).toBe(true);
		expect(pane.lines).toEqual(["one", "two"]);
		expect(pane.update({ lines })).toBe(false);
	});

	test("follows the tail while following and clamps a paused view", () => {
		const pane = new LinePane();
		pane.visible = 2;
		pane.open("j1", { lines: ["a", "b", "c"] });
		expect(pane.scroll).toBe(1);
		pane.setScroll(0);
		expect(pane.follow).toBe(false);
		pane.update({ lines: ["a"] });
		expect(pane.scroll).toBe(0);
	});
});
