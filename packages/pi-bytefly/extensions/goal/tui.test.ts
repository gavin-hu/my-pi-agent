/**
 * The goal widget's frame memo: a repeat frame at one width reuses the line, a width change
 * rebuilds it, and `invalidate` drops it.
 */

import { describe, expect, test } from "bun:test";
import type { Theme } from "@earendil-works/pi-coding-agent";
import { GoalWidget } from "./tui.ts";

const theme = { fg: (_token: string, text: string) => text } as unknown as Theme;

describe("GoalWidget", () => {
	test("memoizes its line by width, goal and theme", () => {
		const widget = new GoalWidget({ objective: "ship the performance pass", status: "active" }, theme);
		const first = widget.render(80);
		expect(widget.render(80)).toBe(first);
		const narrow = widget.render(40);
		expect(narrow).not.toBe(first);
		expect(widget.render(40)).toBe(narrow);
		widget.invalidate();
		expect(widget.render(40)).not.toBe(narrow);
	});
});
