/**
 * The item record's own rules: which status a value names, when two rows are one
 * row, whether a row is still to do, and what it reads as.
 *
 * The parser's refusals and the replay's fold live next door; this suite holds only
 * the facts that would otherwise be spelled by every reader.
 */

import { describe, expect, test } from "bun:test";
import { itemKey, isOpen, labelOf, readStatus, TODO_STATUSES, type TodoItem } from "./item.ts";

describe("readStatus", () => {
	test("names every declared status", () => {
		for (const status of TODO_STATUSES) expect(readStatus(status)).toBe(status);
	});

	test("folds the casing and padding a caller sends", () => {
		expect(readStatus("  In_Progress ")).toBe("in_progress");
		expect(readStatus("COMPLETED")).toBe("completed");
	});

	test("answers undefined for anything else", () => {
		expect(readStatus("blocked")).toBeUndefined();
		expect(readStatus("")).toBeUndefined();
		expect(readStatus(undefined)).toBeUndefined();
		expect(readStatus(3)).toBeUndefined();
	});
});

describe("itemKey", () => {
	test("folds case, so two spellings are one row", () => {
		expect(itemKey("Write TESTS")).toBe(itemKey("write tests"));
	});

	test("keeps the words, so two tasks stay two rows", () => {
		expect(itemKey("write tests")).not.toBe(itemKey("write more tests"));
	});
});

describe("isOpen", () => {
	test("counts everything but completed as open", () => {
		const rows: TodoItem[] = [
			{ content: "a", status: "pending" },
			{ content: "b", status: "in_progress" },
			{ content: "c", status: "completed" },
		];
		expect(rows.filter(isOpen).map((row) => row.content)).toEqual(["a", "b"]);
	});
});

describe("labelOf", () => {
	test("reads the active form while the row is in progress", () => {
		expect(labelOf({ content: "Run tests", status: "in_progress", activeForm: "Running tests" })).toBe("Running tests");
	});

	test("falls back to the content when the row has no active form", () => {
		expect(labelOf({ content: "Run tests", status: "in_progress" })).toBe("Run tests");
	});

	test("reads the content when the row is not in progress, active form or not", () => {
		expect(labelOf({ content: "Ship it", status: "pending", activeForm: "Shipping it" })).toBe("Ship it");
		expect(labelOf({ content: "Shipped", status: "completed" })).toBe("Shipped");
	});
});
