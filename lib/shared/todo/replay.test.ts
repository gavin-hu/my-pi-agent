/**
 * The branch fold that reads the todo list back.
 *
 * The cases are about which write counts and what a bad one does: a rejected call
 * carries the unchanged list, a malformed entry changes nothing, and a write with one
 * invalid item is ignored whole rather than half-applied.
 */

import { describe, expect, test } from "bun:test";
import { toolResultEntry } from "../../../test/helpers/entries.ts";
import { TODO_TOOL } from "../../kernel/host/tool-names.ts";
import type { TodoItem } from "./item.ts";
import { lastList } from "./replay.ts";

/** A session entry carrying one todo tool result, optionally rejected. */
function todoResult(todos: unknown, error?: string): unknown {
	return toolResultEntry(
		TODO_TOOL,
		error === undefined ? { todos, action: "write" } : { todos, action: "write", error },
	);
}

const kept: TodoItem[] = [{ content: "Kept", status: "pending" }];

describe("lastList", () => {
	test("returns the last list written on the branch", () => {
		const entries = [
			todoResult([{ content: "One", status: "pending" }]),
			todoResult([{ content: "Two", status: "completed" }]),
		];
		expect(lastList(entries)).toEqual([{ content: "Two", status: "completed" }]);
	});

	test("a rejected call does not change the list", () => {
		expect(lastList([todoResult(kept), todoResult([{ content: "Ignored", status: "pending" }], "too many")])).toEqual(
			kept,
		);
	});

	test("a malformed entry does not wipe a valid list", () => {
		const entries = [
			todoResult(kept),
			todoResult("not a list"),
			{ type: "message", message: { role: "toolResult", toolName: TODO_TOOL, details: null } },
			{ type: "message", message: { role: "toolResult", toolName: TODO_TOOL, details: "not a record" } },
		];
		expect(lastList(entries)).toEqual(kept);
	});

	test("ignores a write with one invalid item instead of partially applying it", () => {
		const entries = [
			todoResult(kept),
			todoResult([
				{ content: "Valid", status: "pending" },
				{ content: "", status: "pending" },
			]),
		];
		expect(lastList(entries)).toEqual(kept);
	});

	test("ignores a write with two in_progress items", () => {
		const entries = [
			todoResult(kept),
			todoResult([
				{ content: "A", status: "in_progress", activeForm: "Doing A" },
				{ content: "B", status: "in_progress", activeForm: "Doing B" },
			]),
		];
		expect(lastList(entries)).toEqual(kept);
	});

	test("a clear resets the state", () => {
		expect(lastList([todoResult(kept), todoResult([])])).toEqual([]);
	});

	test("ignores results from other tools", () => {
		const entries = [todoResult([{ content: "Mine", status: "pending" }]), toolResultEntry("bash", { todos: [] })];
		expect(lastList(entries)).toEqual([{ content: "Mine", status: "pending" }]);
	});

	test("ignores non-message and malformed entries", () => {
		expect(lastList([{ type: "label", targetId: "x" }, null, todoResult(kept)])).toEqual(kept);
	});

	test("trims and sanitizes stored content", () => {
		expect(lastList([todoResult([{ content: "  line one\nline two  ", status: "pending" }])])).toEqual([
			{ content: "line one line two", status: "pending" },
		]);
	});

	test("replays a legacy in_progress item without an activeForm", () => {
		expect(lastList([todoResult([{ content: "Running", status: "in_progress" }])])).toEqual([
			{ content: "Running", status: "in_progress" },
		]);
	});

	test("does not alias the stored list", () => {
		const stored = [{ content: "one", status: "pending" }];
		const result = lastList([todoResult(stored)]);
		result[0].content = "mutated";
		expect(stored[0].content).toBe("one");
	});

	test("carries a row's plan step through the fold", () => {
		expect(lastList([todoResult([{ content: "A", status: "pending", planStep: { path: "p", step: 1 } }])])).toEqual([
			{ content: "A", status: "pending", planStep: { path: "p", step: 1 } },
		]);
	});

	test("reports an empty list for a branch with none", () => {
		expect(lastList([])).toEqual([]);
	});
});
