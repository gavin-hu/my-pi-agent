import { describe, expect, test } from "bun:test";
import { fakeCtx } from "../../../../test/helpers/context.ts";
import { callTool } from "../../../../test/helpers/tools.ts";
import { lastWidget } from "../../../../test/helpers/entries.ts";
import { fakeTheme, makeFakePi } from "../../../../test/helpers/fakes.ts";
import { todoEntry } from "../../../../test/helpers/fixtures/goal.ts";
import { createGoalRuntime } from "./runtime.ts";
import { MAX_OBJECTIVE } from "./schema.ts";
import { TOOL_NAME, registerTools } from "./tools.ts";
import { WIDGET_KEY } from "./tui.ts";
import type { Goal } from "./types.ts";
import { overLimit } from "@gavin-hu/pi-bytefly/lib/base/copy.ts";

const theme = fakeTheme;

const active = (objective: string): Goal => ({ objective, status: "active" });
const done = (objective: string): Goal => ({ objective, status: "done" });

function setup() {
	const { pi, tools } = makeFakePi();
	const runtime = createGoalRuntime();
	registerTools(pi, runtime);
	const tool = tools.get(TOOL_NAME);
	return { pi, tool, runtime };
}

describe("goal tool", () => {
	test("registers a sequential, non-read-only, idempotent tool", () => {
		const { tool } = setup();
		expect(tool).toBeDefined();
		expect(tool.label).toBe("Goal");
		expect(tool.executionMode).toBe("sequential");
		expect(tool.annotations.readOnlyHint).toBe(false);
		expect(tool.annotations.idempotentHint).toBe(true);
		expect(tool.promptGuidelines.length).toBeGreaterThan(0);
	});

	test("sets the goal and returns it", async () => {
		const { tool, runtime } = setup();
		const { ctx } = fakeCtx();
		const result = await callTool(tool, { objective: "Ship the parser" }, ctx);

		expect(result.isError).toBeUndefined();
		expect(result.details.action).toBe("set");
		expect(result.details.goal).toEqual(active("Ship the parser"));
		expect(result.content[0].text).toContain("Ship the parser");
		expect(runtime.getGoal()).toEqual(active("Ship the parser"));
	});

	test("records the same objective without asking anything", async () => {
		// No phase, no consent question, no confirmation: a set is one write.
		const { tool } = setup();
		const { ctx, confirms } = fakeCtx();
		await callTool(tool, { objective: "Ship the parser" }, ctx);
		expect(confirms).toEqual([]);
	});

	test("declares an output schema and returns structured content", async () => {
		const { tool } = setup();
		const { ctx } = fakeCtx();
		expect(tool.outputSchema).toBeDefined();

		const result = await callTool(tool, { objective: "Ship the parser" }, ctx);
		expect(result.structuredContent).toEqual({
			goal: { objective: "Ship the parser", status: "active" },
			action: "set",
		});
	});

	test("structured content reports a clear as a null goal", async () => {
		const { tool } = setup();
		const { ctx } = fakeCtx();
		await callTool(tool, { objective: "Ship the parser" }, ctx);

		const result = await callTool(tool, { objective: "" }, ctx);
		expect(result.structuredContent).toEqual({ goal: null, action: "clear" });
	});

	test("structured content mirrors a rejected call's unchanged goal and error", async () => {
		const { tool } = setup();
		const { ctx } = fakeCtx();
		await callTool(tool, { objective: "Keep me" }, ctx);

		const result = await callTool(tool, { objective: "x".repeat(MAX_OBJECTIVE + 1) }, ctx);

		expect(result.isError).toBe(true);
		expect(result.structuredContent).toEqual({
			goal: { objective: "Keep me", status: "active" },
			action: "set",
			error: result.details.error,
		});
		// No `undefined` values leak into the JSON payload.
		expect(JSON.parse(JSON.stringify(result.structuredContent))).toEqual(result.structuredContent);
	});

	test("marks the goal done", async () => {
		const { tool, runtime } = setup();
		const { ctx } = fakeCtx();
		await callTool(tool, { objective: "Ship the parser" }, ctx);
		const result = await callTool(tool, { objective: "Ship the parser", status: "done" }, ctx);

		expect(result.details.action).toBe("done");
		expect(result.details.goal.status).toBe("done");
		expect(runtime.getGoal()).toEqual(done("Ship the parser"));
	});

	test("a done goal replaces the rail with the transcript's word", async () => {
		const { tool } = setup();
		const { ctx, widgetCalls } = fakeCtx({ mode: "tui" });
		await callTool(tool, { objective: "Ship the parser" }, ctx);
		await callTool(tool, { objective: "Ship the parser", status: "done" }, ctx);

		expect(lastWidget(widgetCalls)).toBeUndefined();
	});

	test("names the todo items still open when the goal is done", async () => {
		const { tool } = setup();
		const { ctx } = fakeCtx({
			branch: [
				todoEntry([
					{ content: "Close the docs", status: "completed" },
					{ content: "Ship the parser", status: "in_progress" },
				]),
			],
		});
		await callTool(tool, { objective: "Ship the parser" }, ctx);
		const result = await callTool(tool, { objective: "Ship the parser", status: "done" }, ctx);

		expect(result.content[0].text).toContain("1 todo item is still open");
		expect(result.structuredContent).toEqual({
			goal: { objective: "Ship the parser", status: "done" },
			action: "done",
		});
	});

	test("says nothing about the list when it is empty or the goal is only set", async () => {
		const { tool } = setup();
		const { ctx } = fakeCtx({ branch: [todoEntry([{ content: "Done", status: "completed" }])] });
		await callTool(tool, { objective: "Ship the parser" }, ctx);
		const result = await callTool(tool, { objective: "Ship the parser", status: "done" }, ctx);

		expect(result.content[0].text).toBe("Goal done: Ship the parser");
	});

	test("updates the widget on a TUI session", async () => {
		const { tool } = setup();
		const { ctx, widgetCalls } = fakeCtx({ mode: "tui" });
		await callTool(tool, { objective: "Ship the parser" }, ctx);

		expect(widgetCalls.at(-1)?.key).toBe(WIDGET_KEY);
		expect(lastWidget(widgetCalls)).toBeInstanceOf(Function);
	});

	test("clearing removes the goal and the widget", async () => {
		const { tool, runtime } = setup();
		const { ctx, widgetCalls } = fakeCtx({ mode: "tui" });
		await callTool(tool, { objective: "Ship the parser" }, ctx);
		const result = await callTool(tool, { objective: "" }, ctx);

		expect(result.details.action).toBe("clear");
		expect(result.details.goal).toBeNull();
		expect(result.content[0].text).toBe("Goal cleared.");
		expect(runtime.getGoal()).toBeNull();
		expect(lastWidget(widgetCalls)).toBeUndefined();
	});

	test("rejects an over-long objective without changing the goal", async () => {
		const { tool, runtime } = setup();
		const { ctx } = fakeCtx();
		await callTool(tool, { objective: "Keep me" }, ctx);

		const result = await callTool(tool, { objective: "x".repeat(MAX_OBJECTIVE + 1) }, ctx);

		expect(result.isError).toBe(true);
		expect(result.details.error).toContain(overLimit("objective", MAX_OBJECTIVE + 1, MAX_OBJECTIVE));
		expect(result.details.goal).toEqual(active("Keep me"));
		expect(runtime.getGoal()).toEqual(active("Keep me"));
	});

	test("rejects an empty done objective without clearing the goal", async () => {
		const { tool, runtime } = setup();
		const { ctx } = fakeCtx();
		await callTool(tool, { objective: "Keep me" }, ctx);

		const result = await callTool(tool, { objective: "", status: "done" }, ctx);

		expect(result.isError).toBe(true);
		expect(result.details.error).toContain("resend the full objective");
		expect(result.details.action).toBe("done");
		expect(result.details.goal).toEqual(active("Keep me"));
		expect(runtime.getGoal()).toEqual(active("Keep me"));
	});

	test("rejects the state an older build wrote", async () => {
		// `achieved` is not a state of this build; the refusal names the two that are.
		const { tool, runtime } = setup();
		const { ctx } = fakeCtx();
		await callTool(tool, { objective: "Keep me" }, ctx);

		const result = await callTool(tool, { objective: "Keep me", status: "achieved" }, ctx);

		expect(result.isError).toBe(true);
		expect(result.details.error).toContain("status must be one of active, done");
		expect(runtime.getGoal()).toEqual(active("Keep me"));
	});

	test("a rejected done reports the attempted action", async () => {
		const { tool } = setup();
		const { ctx } = fakeCtx();
		await callTool(tool, { objective: "Keep me" }, ctx);

		const result = await callTool(tool, { objective: "x".repeat(MAX_OBJECTIVE + 1), status: "done" }, ctx);

		expect(result.isError).toBe(true);
		expect(result.details.action).toBe("done");
	});

	test("works without a UI context", async () => {
		const { tool, runtime } = setup();
		const result = await callTool(tool, { objective: "Headless" }, undefined);
		expect(result.isError).toBeUndefined();
		expect(runtime.getGoal()).toEqual(active("Headless"));
	});
});

describe("goal tool rendering", () => {
	const render = (component: { render(width: number): string[] }, width = 80): string =>
		component.render(width).join("\n");

	test("streaming call shows a pending label, not a clear", () => {
		const { tool } = setup();
		const text = render(tool.renderCall({}, theme, { argsComplete: false }));
		expect(text).toContain("goal → …");
		expect(text).not.toContain("clear");
	});

	test("renderResult sanitizes a rejected call's error text", () => {
		const { tool } = setup();
		const result = { content: [{ type: "text", text: "" }], details: { action: "set", error: "bad\u001b[31mtext" } };
		const text = render(
			tool.renderResult(result, { expanded: false, isPartial: false }, theme, { argsComplete: true }),
		);
		expect(text).toContain("bad");
		expect(text).not.toContain("\u001b");
	});

	test("an active goal draws no row: the widget above the editor carries it", async () => {
		const { tool } = setup();
		const { ctx } = fakeCtx();
		const result = await callTool(tool, { objective: "Ship the parser" }, ctx);
		const lines = tool
			.renderResult(result, { expanded: false, isPartial: false }, theme, { argsComplete: true })
			.render(80);
		expect(lines).toEqual([]);
		expect(lines.join("\n")).not.toContain("Ship the parser");
	});

	test("renderResult reads as done for a done goal, at any expansion", async () => {
		const { tool } = setup();
		const { ctx } = fakeCtx();
		const result = await callTool(tool, { objective: "Ship the parser", status: "done" }, ctx);
		const withOptions = (expanded: boolean) =>
			render(tool.renderResult(result, { expanded, isPartial: false }, theme, { argsComplete: true }), 200);
		expect(withOptions(false)).toContain("Goal · done");
		expect(withOptions(true)).toContain("Goal · done");
		expect(withOptions(true)).not.toContain("Ship the parser");
	});

	test("renders a clear with a neutral marker, not the done check", async () => {
		const { tool } = setup();
		const { ctx } = fakeCtx();
		await callTool(tool, { objective: "Ship the parser" }, ctx);
		const result = await callTool(tool, { objective: "" }, ctx);

		const text = render(
			tool.renderResult(result, { expanded: false, isPartial: false }, theme, { argsComplete: true }),
		);
		expect(text).toContain("Cleared the goal");
		expect(text).not.toContain("✓");
	});

	test("labels a done call as done", () => {
		const { tool } = setup();
		const text = render(
			tool.renderCall({ objective: "Ship the parser", status: "done" }, theme, { argsComplete: true }),
		);
		expect(text).toContain("goal → done:");
	});

	test("the call line names the tool exactly once", () => {
		const { tool } = setup();
		const text = render(tool.renderCall({ objective: "Ship the parser" }, theme, { argsComplete: true }));
		expect(text).toContain("goal → set: Ship the parser");
		expect(text).not.toContain("goal goal");
	});
});
