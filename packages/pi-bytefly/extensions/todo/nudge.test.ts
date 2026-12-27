/**
 * The todo reminder's policy: when a run is worth one forced continuation, and what
 * the model reads when it gets there.
 */

import { describe, expect, test } from "bun:test";
import { formatNudge, IDLE_LIST_MUTATIONS, type NudgeState, shouldNudge, TODO_NUDGE_MARKER } from "./nudge.ts";
import type { Todo } from "./types.ts";

const OPEN: Todo[] = [
	{ content: "Run tests", status: "in_progress", activeForm: "Running tests" },
	{ content: "Ship it", status: "pending" },
];
const CLOSED: Todo[] = [{ content: "Done", status: "completed" }];

function state(overrides: Partial<NudgeState>): NudgeState {
	return { mutations: 0, writes: 0, touched: false, nudged: false, todos: [], ...overrides };
}

describe("shouldNudge", () => {
	test("does not nudge before any mutating work", () => {
		expect(shouldNudge(state({ todos: OPEN }))).toBe(false);
		expect(shouldNudge(state({ todos: OPEN, mutations: 0, writes: 0, touched: true }))).toBe(false);
	});

	test("nudges at most once per user turn", () => {
		expect(shouldNudge(state({ todos: OPEN, mutations: 1, nudged: true }))).toBe(false);
	});

	test("one mutation is enough while the list has unfinished work", () => {
		expect(shouldNudge(state({ todos: OPEN, mutations: 1, writes: 0 }))).toBe(true);
	});

	test("still nudges when open items remain after the model wrote the list", () => {
		expect(shouldNudge(state({ todos: OPEN, mutations: 1, writes: 1, touched: true }))).toBe(true);
	});

	test("read-only inspection with no list is not unplanned work", () => {
		expect(shouldNudge(state({ mutations: IDLE_LIST_MUTATIONS, writes: 0 }))).toBe(false);
	});

	test("an explicit clear or write this turn is not second-guessed", () => {
		expect(shouldNudge(state({ mutations: IDLE_LIST_MUTATIONS, writes: 1, touched: true }))).toBe(false);
	});

	test("a closed list needs enough mutations and a write before it nudges", () => {
		expect(shouldNudge(state({ todos: CLOSED, mutations: IDLE_LIST_MUTATIONS, writes: 1 }))).toBe(true);
		expect(shouldNudge(state({ todos: CLOSED, mutations: IDLE_LIST_MUTATIONS - 1, writes: 1 }))).toBe(false);
		expect(shouldNudge(state({ todos: CLOSED, mutations: IDLE_LIST_MUTATIONS, writes: 0 }))).toBe(false);
	});
});

describe("formatNudge", () => {
	test("asks for a list when work happened without one", () => {
		const text = formatNudge([]);
		expect(text).toContain(TODO_NUDGE_MARKER);
		expect(text).toContain("no todo list was recorded");
		expect(text).toContain("Call the todo tool");
	});

	test("asks for a new item when the list was already closed", () => {
		const text = formatNudge(CLOSED);
		expect(text).toContain(TODO_NUDGE_MARKER);
		expect(text).toContain("after the todo list was closed");
		expect(text).toContain("record the new work as an item");
	});

	test("points at the current item's active label while the list is open", () => {
		const text = formatNudge(OPEN);
		expect(text).toContain(TODO_NUDGE_MARKER);
		expect(text).toContain('The list still points at "Running tests"');
		expect(text).toContain("set the next item in_progress");
	});

	test("falls back to the item's content when it has no active form", () => {
		const text = formatNudge([{ content: "Ship it", status: "pending" }]);
		expect(text).toContain('The list still points at "Ship it"');
	});
});
