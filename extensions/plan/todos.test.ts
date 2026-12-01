/**
 * The plan↔todo bridge: what an approval seeds, and how a ticked step reaches the item it
 * seeded.
 *
 * The plan numbers one step per item it lists; the todo list holds one item per distinct
 * text, because a checkbox list of one-liners is not the place to read the same sentence
 * twice. These cases are the whole of that difference.
 */

import { describe, expect, test } from "bun:test";
import { MAX_TODOS, type TodoItem } from "../../lib/todo/item.ts";
import { MAX_STEP_LENGTH } from "./steps.ts";
import { mergeTodos, mirrorStepStatuses } from "./todos.ts";

/** The plan every mirror case reads against; an unprovenanced row never consults it. */
const PATH = "/plans/2026-01-01-add-cache.md";

/** The mirror with the plan path bound, so each case states only what it is about. */
const mirrored = (list: TodoItem[], updates: Parameters<typeof mirrorStepStatuses>[1]) =>
	mirrorStepStatuses(list, updates, PATH);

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
			undefined,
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
		const refined = mergeTodos(reader, [step("Wire the limiter into the router")], MAX_TODOS, undefined, first.seeded);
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
			undefined,
			first.seeded,
		);
		expect(second.seeded).toEqual(["Add a token bucket", "Add the tests"]);
	});

	test("records the verification item, so a refined one replaces the item it seeded", () => {
		const verification = { content: "Verify: bun test", status: "pending" as const };
		const first = mergeTodos([], [step("Add the cache")], MAX_TODOS, verification);
		expect(first.seeded).toEqual(["Add the cache", "Verify: bun test"]);
		const refined = { content: "Verify: bun run check", status: "pending" as const };
		const second = mergeTodos(first.todos, [step("Add the cache")], MAX_TODOS, refined, first.seeded);
		expect(second.todos.map((todo) => todo.content)).toEqual(["Add the cache", "Verify: bun run check"]);
		expect(second).toMatchObject({ replaced: 1, trailing: "added" });
		expect(second.seeded).toEqual(["Add the cache", "Verify: bun run check"]);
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
			undefined,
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

	test("appends the verification item after the steps without counting it as one", () => {
		const steps = [{ content: "Add the cache", status: "pending" as const }];
		const verification = { content: "Verify: bun run check passes", status: "pending" as const };
		const merged = mergeTodos([], steps, MAX_TODOS, verification);

		expect(merged.todos.map((todo) => todo.content)).toEqual(["Add the cache", "Verify: bun run check passes"]);
		expect(merged.added).toBe(1);
		expect(merged.trailing).toBe("added");
	});

	test("skips a verification item the list already holds", () => {
		const verification = { content: "Verify: bun run check passes", status: "pending" as const };
		const merged = mergeTodos([verification], [step("Add the cache")], MAX_TODOS, verification);
		expect(merged.trailing).toBe("skipped");
		expect(merged.todos.filter((todo) => todo.content === verification.content)).toHaveLength(1);
	});

	test("defers a verification item when the list is full, after the steps fit", () => {
		const verification = { content: "Verify: bun run check passes", status: "pending" as const };
		const merged = mergeTodos([{ content: "existing", status: "pending" }], [step("Add the cache")], 2, verification);
		expect(merged.todos.map((todo) => todo.content)).toEqual(["existing", "Add the cache"]);
		expect(merged.trailing).toBe("deferred");
		expect(merged.deferred).toBe(0);
		expect(mergeTodos([], [step("Add the cache")], MAX_TODOS).trailing).toBeUndefined();
	});

	const list: TodoItem[] = [
		{ content: "One", status: "pending" },
		{ content: "Two", status: "in_progress", activeForm: "Doing two" },
	];

	test("mirror ticks the matching item and leaves the rest untouched", () => {
		const mirror = mirrored(list, [{ step: 1, status: "completed", expected: "One" }]);

		expect(mirror.todos).toEqual([
			{ content: "One", status: "completed" },
			{ content: "Two", status: "in_progress", activeForm: "Doing two" },
		]);
		expect(mirror).toMatchObject({ updated: 1, unmatched: 0 });
	});

	test("mirror ticks the item a marked-up step seeded, matched against the plan's line", () => {
		const mirror = mirrored(
			[{ content: "Add ageWords to lib/format.ts", status: "pending" }],
			[{ step: 1, status: "completed", expected: "Add `ageWords` to `lib/format.ts`" }],
		);

		// The item holds what extraction stripped; the caller holds the plan's own line. One
		// projection matches them, which is what stops the mirror reporting a step unmatched.
		expect(mirror.todos).toEqual([{ content: "Add ageWords to lib/format.ts", status: "completed" }]);
		expect(mirror).toMatchObject({ updated: 1, unmatched: 0 });
	});

	test("mirror reopens a completed item, matching regardless of case and spacing", () => {
		const mirror = mirrored(
			[{ content: "One", status: "completed" }],
			[{ step: 1, status: "pending", expected: "  one " }],
		);

		expect(mirror.todos).toEqual([{ content: "One", status: "pending" }]);
		expect(mirror.updated).toBe(1);
	});

	test("mirror counts an unmatched step instead of inventing an item", () => {
		const mirror = mirrored(list, [{ step: 2, status: "completed", expected: "Renamed" }]);

		expect(mirror.todos).toEqual(list);
		expect(mirror).toMatchObject({ updated: 0, unmatched: 1 });
	});

	test("mirror does not count an item already in the requested state", () => {
		const mirror = mirrored(
			[{ content: "One", status: "completed" }],
			[{ step: 1, status: "completed", expected: "One" }],
		);

		expect(mirror).toMatchObject({ updated: 0, unmatched: 0 });
	});

	test("mirror lets the last update for a step number win", () => {
		const mirror = mirrored(
			[{ content: "One", status: "pending" }],
			[
				{ step: 1, status: "completed", expected: "One" },
				{ step: 1, status: "pending", expected: "One" },
			],
		);

		expect(mirror.updated).toBe(0);
		expect(mirror.todos[0]?.status).toBe("pending");
	});

	test("mirror matches an elided step to the elided text approval seeded", () => {
		const elided = `${"x".repeat(MAX_STEP_LENGTH - 1)}…`;
		const mirror = mirrored(
			[{ content: elided, status: "pending" }],
			[{ step: 1, status: "completed", expected: elided }],
		);

		expect(mirror.todos).toEqual([{ content: elided, status: "completed" }]);
		expect(mirror.updated).toBe(1);
	});

	test("mirror does not alias the list it was given", () => {
		const input: TodoItem[] = [{ content: "One", status: "pending" }];
		const mirror = mirrored(input, [{ step: 1, status: "completed", expected: "One" }]);

		expect(input[0]?.status).toBe("pending");
		expect(mirror.todos[0]?.status).toBe("completed");
	});

	test("mirrors two identical steps onto the one row they share", () => {
		// The plan numbers them 1 and 2 and the todo list holds the text once, so ticking
		// either step has to land on that row: the repeated step is one task, not two.
		const merged = mergeTodos([], [step("Add tests"), step("Add tests")], MAX_TODOS);
		expect(merged).toMatchObject({ added: 1, skipped: 1 });
		const mirror = mirrored(merged.todos, [{ step: 2, status: "completed", expected: "Add tests" }]);
		expect(mirror.todos).toEqual([{ content: "Add tests", status: "completed" }]);
		expect(mirror).toMatchObject({ updated: 1, unmatched: 0 });
	});

	test("mirrors a step onto the reader's own item that already named it", () => {
		// Approval skips a step the list already holds, so this item is not one the plan
		// seeded — and it is still the same task, so ticking the step ticks it. Ownership
		// decides what a re-approval may remove, not whether the words mean the task.
		const reader: TodoItem[] = [{ content: "Add the cache", status: "in_progress", activeForm: "Adding the cache" }];
		const merged = mergeTodos(reader, [step("Add the cache")], MAX_TODOS);
		expect(merged).toMatchObject({ added: 0, skipped: 1, seeded: [] });
		const mirror = mirrored(merged.todos, [{ step: 1, status: "completed", expected: "Add `the cache`" }]);
		expect(mirror.todos).toEqual([{ content: "Add the cache", status: "completed", activeForm: "Adding the cache" }]);
		expect(mirror).toMatchObject({ updated: 1, unmatched: 0 });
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

	test("a reworded step still ticks the row it seeded", () => {
		// The failing case this card exists for: the words moved on and the text rule misses.
		const seeded: TodoItem[] = [{ content: "Add the cache", status: "pending", planStep: { path: PATH, step: 1 } }];
		const mirror = mirrored(seeded, [{ step: 1, status: "completed", expected: "Add the cache, keyed" }]);
		expect(mirror.updated).toBe(1);
		expect(mirror.unmatched).toBe(0);
		expect(mirror.todos[0].status).toBe("completed");
	});

	test("a marker for another plan is not this plan's row", () => {
		const other: TodoItem[] = [
			{ content: "Add the cache", status: "pending", planStep: { path: "/plans/other.md", step: 1 } },
		];
		const mirror = mirrored(other, [{ step: 1, status: "completed", expected: "Add the cache" }]);
		// Claimed by another plan, so neither the marker nor the text rule reaches it.
		expect(mirror).toMatchObject({ updated: 0, unmatched: 1 });
	});

	test("a fabricated marker cannot make an approval replace the reader's row", () => {
		// Ownership is read from plan's own record, never from the row's claim.
		const reader: TodoItem[] = [{ content: "My own note", status: "pending", planStep: { path: PATH, step: 9 } }];
		const merged = mergeTodos(reader, [marked("Add the cache", 1)], MAX_TODOS, undefined, ["Add the cache"]);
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
