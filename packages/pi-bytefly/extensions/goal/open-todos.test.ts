/**
 * The goal's read of the todo list: the branch's last valid write becomes the
 * progress and current item a restated goal carries.
 */

import { describe, expect, test } from "bun:test";
import { openTodoCount, todoSummary } from "./open-todos.ts";

function todoEntry(todos: unknown[]) {
	return {
		type: "message",
		message: { role: "toolResult", toolName: "todo", details: { todos, action: "write" } },
	};
}

describe("todoSummary", () => {
	test("answers undefined for an empty or todo-less branch", async () => {
		expect(await todoSummary([])).toBeUndefined();
		expect(await todoSummary([{ type: "message", message: { role: "toolResult", toolName: "job" } }])).toBeUndefined();
	});

	test("derives progress and the current item's label", async () => {
		const entries = [
			todoEntry([
				{ content: "First", status: "completed" },
				{ content: "Second", status: "in_progress", activeForm: "Doing second" },
				{ content: "Third", status: "pending" },
			]),
		];
		expect(await todoSummary(entries)).toEqual({ done: 1, total: 3, open: 2, current: "Doing second" });
		expect(await openTodoCount(entries)).toBe(2);
	});

	test("reports a finished list without a current item", async () => {
		const entries = [todoEntry([{ content: "Done", status: "completed" }])];
		expect(await todoSummary(entries)).toEqual({ done: 1, total: 1, open: 0 });
		expect(await openTodoCount(entries)).toBe(0);
	});

	test("ignores a rejected write, keeping the last valid list", async () => {
		const entries = [
			todoEntry([{ content: "Open", status: "pending" }]),
			{ type: "message", message: { role: "toolResult", toolName: "todo", details: { todos: [], error: "no" } } },
		];
		expect(await openTodoCount(entries)).toBe(1);
	});
});
