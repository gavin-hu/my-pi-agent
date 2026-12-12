import { describe, expect, test } from "bun:test";
import { withRailsSuppressed } from "@gavin-hu/pi-bytefly/lib/host/rails.ts";
import { fakeCtx } from "../../../../test/helpers/context.ts";
import { lastWidget } from "../../../../test/helpers/entries.ts";
import { fakeTheme, makeFakePi } from "../../../../test/helpers/fakes.ts";
import { olderGoalEntry, resultEntry, todoEntry } from "../../../../test/helpers/fixtures/goal.ts";
import { createGoalRuntime } from "./runtime.ts";
import { lastGoal } from "@gavin-hu/pi-bytefly/lib/record/goal/replay.ts";
import { openTodoCount } from "./open-todos.ts";
import type { Goal } from "./types.ts";

const active = (objective: string): Goal => ({ objective, status: "active" });
const done = (objective: string): Goal => ({ objective, status: "done" });

describe("goal state", () => {
	test("reads the last goal written on the branch", () => {
		expect(lastGoal([resultEntry(active("first")), resultEntry(done("second"))])).toEqual(done("second"));
	});

	test("reads a command entry and honours an explicit clear", () => {
		const command = { type: "custom", customType: "goal", data: { goal: active("from command") } };
		expect(lastGoal([command])).toEqual(active("from command"));
		expect(lastGoal([resultEntry(active("one")), resultEntry(null)])).toBeNull();
	});

	test("returns null for an empty branch", () => {
		expect(lastGoal([])).toBeNull();
	});

	test("maps the states an older build wrote", () => {
		expect(lastGoal([olderGoalEntry("design it", "planning")])).toEqual(active("design it"));
		expect(lastGoal([olderGoalEntry("finished it", "achieved")])).toEqual(done("finished it"));
	});

	test("openTodoCount counts only the items the list still has open", async () => {
		const branch = [
			todoEntry([
				{ content: "Close the docs", status: "completed" },
				{ content: "Ship the parser", status: "in_progress" },
				{ content: "Write the notes", status: "pending" },
			]),
		];
		expect(await openTodoCount(branch)).toBe(2);
		expect(await openTodoCount([])).toBe(0);
	});
});

describe("goal runtime", () => {
	test("getGoal returns a copy that cannot mutate the live goal", () => {
		const runtime = createGoalRuntime();
		runtime.setGoal(active("ship it"));

		const snapshot = runtime.getGoal();
		snapshot!.objective = "mutated";

		expect(runtime.getGoal()).toEqual(active("ship it"));
	});

	test("sets a rail widget on a TUI session and clears it with the goal", () => {
		const runtime = createGoalRuntime();
		const { ctx, widgetCalls } = fakeCtx({ mode: "tui" });

		runtime.setGoal(active("ship it"), ctx);
		expect(lastWidget(widgetCalls)).toBeInstanceOf(Function);

		runtime.setGoal(null, ctx);
		expect(lastWidget(widgetCalls)).toBeUndefined();
	});

	test("does not touch the widget in a non-TUI session", () => {
		const runtime = createGoalRuntime();
		const { ctx, widgetCalls } = fakeCtx({ mode: "print" });

		runtime.setGoal(active("ship it"), ctx);

		expect(widgetCalls).toHaveLength(0);
	});

	test("a done goal leaves the rail", () => {
		const runtime = createGoalRuntime();
		const { ctx, widgetCalls } = fakeCtx({ mode: "tui" });

		runtime.setGoal(done("finished it"), ctx);
		expect(lastWidget(widgetCalls)).toBeUndefined();
	});

	test("reconstructs the goal from the branch and syncs the widget", async () => {
		const runtime = createGoalRuntime();
		const { ctx, widgetCalls } = fakeCtx({ mode: "tui", branch: [resultEntry(active("branched"))] });

		await runtime.reconstruct(ctx);

		expect(runtime.getGoal()).toEqual(active("branched"));
		expect(lastWidget(widgetCalls)).toBeInstanceOf(Function);
	});

	test("reconstructs a done goal without rendering it", async () => {
		const runtime = createGoalRuntime();
		const { ctx, widgetCalls } = fakeCtx({ mode: "tui", branch: [resultEntry(done("finished it"))] });

		await runtime.reconstruct(ctx);

		expect(runtime.getGoal()).toEqual(done("finished it"));
		expect(lastWidget(widgetCalls)).toBeUndefined();
	});

	test("announces a rail change only when a visible goal is set", () => {
		const { pi } = makeFakePi();
		const runtime = createGoalRuntime(pi);
		let announces = 0;
		pi.events.on("my-pi-agent/rails-changed/goal", () => announces++);
		const { ctx } = fakeCtx({ mode: "tui" });

		// A done goal removes the rail, so the rails below it need no re-assert.
		runtime.setGoal(done("ship it"), ctx);
		expect(announces).toBe(0);

		// A visible (active) goal re-asserts the stack under it.
		runtime.setGoal(active("ship again"), ctx);
		expect(announces).toBe(1);
	});

	test("hides the rail while a dock screen is open and restores it after", async () => {
		const { pi } = makeFakePi();
		const runtime = createGoalRuntime(pi);
		const { ctx, widgetCalls } = fakeCtx({ mode: "tui" });
		runtime.setGoal(active("ship it"), ctx);

		await withRailsSuppressed(pi, async () => {
			expect(lastWidget(widgetCalls)).toBeUndefined();
		});

		expect(lastWidget(widgetCalls)).toBeInstanceOf(Function);
	});

	test("a suppression change after clear cannot touch the stale context", async () => {
		const { pi } = makeFakePi();
		const runtime = createGoalRuntime(pi);
		const { ctx, widgetCalls } = fakeCtx({ mode: "tui" });
		runtime.setGoal(active("ship it"), ctx);
		runtime.clear(ctx);
		const callsAfterClear = widgetCalls.length;

		await withRailsSuppressed(pi, async () => {});

		expect(widgetCalls).toHaveLength(callsAfterClear);
	});

	test("clear drops the goal and the widget", () => {
		const runtime = createGoalRuntime();
		const { ctx, widgetCalls } = fakeCtx({ mode: "tui" });
		runtime.setGoal(active("ship it"), ctx);

		runtime.clear(ctx);

		expect(runtime.getGoal()).toBeNull();
		expect(lastWidget(widgetCalls)).toBeUndefined();
	});

	test("renders the rail as one label-first line", () => {
		const runtime = createGoalRuntime();
		const { ctx, widgetCalls } = fakeCtx({ mode: "tui" });
		runtime.setGoal(active("ship it"), ctx);

		const factory = lastWidget(widgetCalls) as (
			tui: unknown,
			theme: typeof fakeTheme,
		) => { render(w: number): string[] };
		expect(factory(undefined, fakeTheme).render(40)).toEqual(["Goal · active · ship it"]);
	});
});
