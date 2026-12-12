/**
 * The derived facts over a list: progress, the row the list points at, and whether
 * anything is left.
 */

import { describe, expect, test } from "bun:test";
import type { TodoItem } from "./item.ts";
import { currentItem, hasOpen, progressOf } from "./list.ts";

const LIST: TodoItem[] = [
	{ content: "first", status: "completed" },
	{ content: "second", status: "in_progress", activeForm: "Doing second" },
	{ content: "third", status: "pending" },
];

describe("progressOf", () => {
	test("counts completed, total and open", () => {
		expect(progressOf(LIST)).toEqual({ done: 1, total: 3, open: 2 });
	});

	test("counts an empty list as nothing at all", () => {
		expect(progressOf([])).toEqual({ done: 0, total: 0, open: 0 });
	});

	test("counts a finished list as complete", () => {
		expect(progressOf([{ content: "a", status: "completed" }])).toEqual({ done: 1, total: 1, open: 0 });
	});
});

describe("currentItem", () => {
	test("points at the item in progress", () => {
		expect(currentItem(LIST)?.content).toBe("second");
	});

	test("points at the first pending item when nothing is in progress", () => {
		const list: TodoItem[] = [
			{ content: "done", status: "completed" },
			{ content: "next", status: "pending" },
			{ content: "later", status: "pending" },
		];
		expect(currentItem(list)?.content).toBe("next");
	});

	test("points at nothing when everything is done", () => {
		expect(currentItem([{ content: "a", status: "completed" }])).toBeUndefined();
		expect(currentItem([])).toBeUndefined();
	});
});

describe("hasOpen", () => {
	test("is true while an item is to do", () => {
		expect(hasOpen(LIST)).toBe(true);
		expect(hasOpen([{ content: "a", status: "in_progress" }])).toBe(true);
	});

	test("is false for a finished or empty list", () => {
		expect(hasOpen([{ content: "a", status: "completed" }])).toBe(false);
		expect(hasOpen([])).toBe(false);
	});
});
