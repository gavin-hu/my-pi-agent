/**
 * The plan↔todo bridge: what an approval seeds, and the markers that say where a row came
 * from. Progress after approval is the todo list's alone — the plan file is never written for
 * it — so these cases are about the seed and its provenance.
 *
 * The plan numbers one step per item it lists; the todo list holds one item per distinct
 * text, because a checkbox list of one-liners is not the place to read the same sentence
 * twice. These cases are the whole of that difference.
 */

import { describe, expect, test } from "bun:test";
import { MAX_TODOS, type TodoItem } from "@gavin-hu/pi-bytefly/lib/record/todo/item.ts";
import { completedStepNumbers, mergeTodos, unmarkedSteps } from "./todos.ts";

/** The plan path the provenance cases record. */
const PATH = "/plans/2026-01-01-add-cache.md";

describe("plan approval merge", () => {
	const step = (content: string, status: "pending" | "completed" = "pending") => ({ content, status });

	const existing: TodoItem[] = [
		{ content: "Update CHANGELOG", status: "completed" },
		{ content: "Fix the flaky test", status: "pending" },
	];

	test("keeps existing items and appends the plan's steps", () => {
		const merged = mergeTodos(existing, [step("Add a token bucket"), step("Wire the limiter")], MAX_TODOS);
		expect(merged.todos).toEqual([
			{ content: "Update CHANGELOG", status: "completed" },
			{ content: "Fix the flaky test", status: "pending" },
			{ content: "Add a token bucket", status: "pending" },
			{ content: "Wire the limiter", status: "pending" },
		]);
		expect(merged).toMatchObject({ added: 2, skipped: 0, kept: 2, deferred: 0 });
	});

	test("skips a step already in the list regardless of case and spacing", () => {
		const merged = mergeTodos(existing, [step("  fix   the FLAKY test "), step("Add a token bucket")], MAX_TODOS);
		expect(merged.added).toBe(1);
		expect(merged.skipped).toBe(1);
		expect(merged.todos.map((todo) => todo.content)).toEqual([
			"Update CHANGELOG",
			"Fix the flaky test",
			"Add a token bucket",
		]);
	});

	test("keeps an existing status rather than the step's", () => {
		const merged = mergeTodos([{ content: "Done already", status: "completed" }], [step("Done already")], MAX_TODOS);
		expect(merged.todos).toEqual([{ content: "Done already", status: "completed" }]);
		expect(merged).toMatchObject({ added: 0, skipped: 1, kept: 1 });
	});

	test("replaces the leftovers an earlier approval of the same plan seeded", () => {
		// A plan refined after approval is approved again over the list the first approval
		// made: a step it renamed leaves an untouched item behind, and only an item *this
		// plan* seeded is a candidate — the user's own are never touched.
		const afterFirstApproval: TodoItem[] = [
			{ content: "Update CHANGELOG", status: "completed" },
			{ content: "Add a token bucket", status: "pending" },
			{ content: "Wire the limiter", status: "pending" },
		];
		const merged = mergeTodos(
			afterFirstApproval,
			[step("Add a token bucket"), step("Wire the limiter into the router")],
			MAX_TODOS,
			["Add a token bucket", "Wire the limiter"],
		);
		expect(merged.todos.map((todo) => todo.content)).toEqual([
			"Update CHANGELOG",
			"Add a token bucket",
			"Wire the limiter into the router",
		]);
		expect(merged).toMatchObject({ replaced: 1, stale: 0, added: 1, skipped: 1 });
		// The step already in the list stays owned, and the one it appended joins it: the
		// record is what the next approval may replace, and the reader's item is not in it.
		expect(merged.seeded).toEqual(["Add a token bucket", "Wire the limiter into the router"]);
	});

	test("records only what it appended, so a step the list already held stays the reader's", () => {
		// The reader wrote the item first and the step only matches its text: recording the
		// step's text here is what let a later refinement delete the reader's item.
		const reader: TodoItem[] = [{ content: "Wire the limiter", status: "pending" }];
		const first = mergeTodos(reader, [step("Wire the limiter")], MAX_TODOS);
		expect(first.seeded).toEqual([]);
		const refined = mergeTodos(reader, [step("Wire the limiter into the router")], MAX_TODOS, first.seeded);
		expect(refined.todos.map((todo) => todo.content)).toEqual(["Wire the limiter", "Wire the limiter into the router"]);
		expect(refined).toMatchObject({ replaced: 0, stale: 0, added: 1, skipped: 0 });
		expect(refined.seeded).toEqual(["Wire the limiter into the router"]);
	});

	test("keeps an item it seeded in the record, so a third approval still owns it", () => {
		const first = mergeTodos([], [step("Add a token bucket")], MAX_TODOS);
		expect(first.seeded).toEqual(["Add a token bucket"]);
		const second = mergeTodos(
			first.todos,
			[step("Add a token bucket"), step("Add the tests")],
			MAX_TODOS,
			first.seeded,
		);
		expect(second.seeded).toEqual(["Add a token bucket", "Add the tests"]);
	});

	test("records the closing verification row apart from the plan's steps", () => {
		const merged = mergeTodos(
			[],
			[
				step("Add a token bucket"),
				{ content: "Accept the plan's judged checks: it reads well", status: "pending" as const, seal: true as const },
			],
			MAX_TODOS,
		);
		expect(merged.todos.map((todo) => todo.content)).toEqual([
			"Add a token bucket",
			"Accept the plan's judged checks: it reads well",
		]);
		expect(merged).toMatchObject({ added: 2, seals: 1 });
		// The closing row is recorded among what this plan seeded, so a re-approval replaces it.
		expect(merged.seeded).toEqual(["Add a token bucket", "Accept the plan's judged checks: it reads well"]);
	});

	test("leaves a leftover someone started or finished, and says it is stale", () => {
		// Deleting one would erase work a reader did; naming it lets them decide.
		const merged = mergeTodos(
			[
				{ content: "Wire the limiter", status: "completed" },
				{ content: "Add a token bucket", status: "in_progress", activeForm: "Adding a token bucket" },
			],
			[step("Wire the limiter into the router")],
			MAX_TODOS,
			["Wire the limiter", "Add a token bucket"],
		);
		expect(merged.todos.map((todo) => todo.content)).toEqual([
			"Wire the limiter",
			"Add a token bucket",
			"Wire the limiter into the router",
		]);
		expect(merged).toMatchObject({ replaced: 0, stale: 2, added: 1 });
	});

	test("appends the plan's verification summary after the steps, not as a step", () => {
		const merged = mergeTodos([{ content: "Halfway", status: "in_progress" }], [], MAX_TODOS);
		expect(merged.todos).toEqual([{ content: "Halfway", status: "in_progress" }]);
	});

	test("defers steps beyond the cap without dropping existing items", () => {
		const full: TodoItem[] = Array.from({ length: MAX_TODOS }, (_, index) => ({
			content: `Existing ${index}`,
			status: "pending" as const,
		}));
		const merged = mergeTodos(full, [step("Extra one"), step("Extra two")], MAX_TODOS);
		expect(merged.todos).toHaveLength(MAX_TODOS);
		expect(merged).toMatchObject({ added: 0, skipped: 0, kept: MAX_TODOS, deferred: 2 });
	});

	test("appends what fits when the list is nearly full", () => {
		const nearlyFull: TodoItem[] = Array.from({ length: MAX_TODOS - 1 }, (_, index) => ({
			content: `Existing ${index}`,
			status: "pending" as const,
		}));
		const merged = mergeTodos(nearlyFull, [step("Fits"), step("Overflow")], MAX_TODOS);
		expect(merged).toMatchObject({ added: 1, deferred: 1 });
		expect(merged.todos.at(-1)?.content).toBe("Fits");
	});

	test("seeds the steps into an empty list", () => {
		const merged = mergeTodos([], [step("First"), step("Second", "completed")], MAX_TODOS);
		expect(merged.todos).toEqual([
			{ content: "First", status: "pending" },
			{ content: "Second", status: "completed" },
		]);
		expect(merged).toMatchObject({ added: 2, skipped: 0, kept: 0, deferred: 0 });
	});
});

describe("step provenance", () => {
	const marked = (content: string, step: number, status: "pending" | "completed" = "pending") => ({
		content,
		status,
		planStep: { path: PATH, step },
	});

	test("a seeded row records where it came from", () => {
		const merged = mergeTodos([], [marked("Add the cache", 1)], MAX_TODOS);
		expect(merged.todos).toEqual([{ content: "Add the cache", status: "pending", planStep: { path: PATH, step: 1 } }]);
	});

	test("a fabricated marker cannot make an approval replace the reader's row", () => {
		// Ownership is read from plan's own record, never from the row's claim.
		const reader: TodoItem[] = [{ content: "My own note", status: "pending", planStep: { path: PATH, step: 9 } }];
		const merged = mergeTodos(reader, [marked("Add the cache", 1)], MAX_TODOS, ["Add the cache"]);
		expect(merged.replaced).toBe(0);
		expect(merged.kept).toBe(1);
		expect(merged.todos.map((todo) => todo.content)).toEqual(["My own note", "Add the cache"]);
	});

	test("a step already in the list by marker is not appended twice", () => {
		const seeded: TodoItem[] = [{ content: "Add the cache", status: "completed", planStep: { path: PATH, step: 1 } }];
		const merged = mergeTodos(seeded, [marked("Add the cache, keyed", 1)], MAX_TODOS);
		expect(merged).toMatchObject({ added: 0, skipped: 1 });
	});
});

describe("completed step numbers", () => {
	test("names this plan's completed steps, in step order", () => {
		const todos: TodoItem[] = [
			{ content: "Two", status: "completed", planStep: { path: PATH, step: 2 } },
			{ content: "One", status: "completed", planStep: { path: PATH, step: 1 } },
			{ content: "Three", status: "in_progress", planStep: { path: PATH, step: 3 } },
			{ content: "Elsewhere", status: "completed", planStep: { path: "/plans/other.md", step: 1 } },
			{ content: "The reader's own", status: "completed" },
		];
		expect(completedStepNumbers(PATH, todos)).toEqual([1, 2]);
	});

	test("is empty when nothing this plan seeded is done", () => {
		expect(
			completedStepNumbers(PATH, [{ content: "One", status: "pending", planStep: { path: PATH, step: 1 } }]),
		).toEqual([]);
	});
});

describe("the steps a list asks the file to tick", () => {
	const steps = [
		{ content: "Fold the writers", status: "pending" as const },
		{ content: "Land the tick", status: "pending" as const },
	];
	const row = (step: number, content: string, status: "pending" | "completed", path = PATH) => ({
		content,
		status,
		planStep: { path, step },
	});

	test("is the completed row the file does not show, with the row's words as its guard", () => {
		expect(unmarkedSteps(PATH, steps, [row(1, "Fold the writers", "completed")])).toEqual([
			{ step: 1, expected: "Fold the writers" },
		]);
	});

	test("is nothing when the row is still pending, another plan's, or already ticked", () => {
		expect(unmarkedSteps(PATH, steps, [row(1, "Fold the writers", "pending")])).toEqual([]);
		expect(unmarkedSteps(PATH, steps, [row(1, "Fold the writers", "completed", "/plans/other.md")])).toEqual([]);
		expect(
			unmarkedSteps(
				PATH,
				[{ content: "Fold the writers", status: "completed" }, steps[1] as never],
				[row(1, "Fold the writers", "completed")],
			),
		).toEqual([]);
	});

	test("is nothing when the plan's step no longer reads like the row", () => {
		// A refinement renumbered or reworded the list: the plan is the promise, so the disagreement
		// waits for a person rather than ticking the sentence that moved into that number.
		expect(unmarkedSteps(PATH, steps, [row(1, "Fold everything", "completed")])).toEqual([]);
	});

	test("answers in step order however the list is ordered", () => {
		const marks = unmarkedSteps(PATH, steps, [
			row(2, "Land the tick", "completed"),
			row(1, "Fold the writers", "completed"),
		]);
		expect(marks.map((mark) => mark.step)).toEqual([1, 2]);
	});

	test("reads a row the list shortened against the step it shortened", () => {
		// The seed elides a step to one line; the file keeps the whole sentence, so both sides are
		// compared the way the row was read rather than as two strings that cannot match.
		const long = { content: `${"a".repeat(260)} tail`, status: "pending" as const };
		const marks = unmarkedSteps(PATH, [long], [row(1, `${"a".repeat(199)}…`, "completed")]);
		expect(marks).toHaveLength(1);
	});
});
