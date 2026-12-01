import { describe, expect, test } from "bun:test";
import { MAX_TODOS } from "../../lib/todo/item.ts";
import { BOARD_ACTIONS } from "../../lib/workflow/actions.ts";
import {
	formatNudge,
	IDLE_LIST_MUTATIONS,
	isFileWrite,
	isMutatingTool,
	MUTATING_TOOL_NAMES,
	NON_WORK_TOOL_NAMES,
	type NudgeState,
	shouldNudge,
	TODO_NUDGE_MARKER,
} from "./nudge.ts";
import { createTodoRuntime } from "./runtime.ts";
import { TOOL_NAME, registerTools } from "./tools.ts";
import { fakeTheme as theme } from "../../test/helpers/fakes.ts";
import { fakeCtx } from "../../test/helpers/context.ts";
import { callTool } from "../../test/helpers/tools.ts";
import { lastWidget } from "../../test/helpers/entries.ts";
import { makeFakePi } from "../../test/helpers/fakes.ts";
import type { Todo } from "./types.ts";

function setup() {
	const { pi, tools } = makeFakePi();
	const runtime = createTodoRuntime();
	registerTools(pi, runtime);
	const tool = tools.get(TOOL_NAME);
	return { pi, tool, runtime };
}

const pending = (content: string): Todo => ({ content, status: "pending" });
const completed = (content: string): Todo => ({ content, status: "completed" });
const inProgress = (content: string, activeForm: string): Todo => ({ content, status: "in_progress", activeForm });

describe("todo tool", () => {
	test("registers a sequential, non-read-only tool", () => {
		const { tool } = setup();
		expect(tool).toBeDefined();
		expect(tool.label).toBe("Todo");
		expect(tool.executionMode).toBe("sequential");
		expect(tool.annotations.readOnlyHint).toBe(false);
		expect(tool.annotations.idempotentHint).toBe(true);
		expect(tool.promptGuidelines.length).toBeGreaterThan(0);
	});

	test("replaces the list and returns a compact summary", async () => {
		const { tool, runtime } = setup();
		const { ctx } = fakeCtx();
		const result = await callTool(
			tool,
			{
				todos: [
					{ content: "Write schema", status: "completed" },
					{ content: "Write tests", status: "in_progress", activeForm: "Writing tests" },
				],
			},
			ctx,
		);

		expect(result.isError).toBeUndefined();
		expect(result.details.action).toBe("write");
		expect(result.details.todos).toEqual([
			{ content: "Write schema", status: "completed" },
			{ content: "Write tests", status: "in_progress", activeForm: "Writing tests" },
		]);
		expect(result.content[0].text).toContain("1/2 completed");
		expect(result.content[0].text).toContain("In progress: Writing tests");
		expect(result.content[0].text).not.toContain("Write schema");
		expect(runtime.getTodos()).toHaveLength(2);
	});

	test("accepts an in_progress item with no activeForm and names it by its content", async () => {
		const { tool, runtime } = setup();
		const { ctx } = fakeCtx();
		const result = await callTool(
			tool,
			{
				todos: [
					{ content: "Write schema", status: "completed" },
					{ content: "Send review findings", status: "in_progress" },
				],
			},
			ctx,
		);

		expect(result.isError).toBeUndefined();
		expect(result.details.todos).toEqual([
			{ content: "Write schema", status: "completed" },
			{ content: "Send review findings", status: "in_progress" },
		]);
		expect(result.content[0].text).toBe("1/2 completed\nIn progress: Send review findings");
		expect(runtime.getTodos()).toHaveLength(2);
	});

	test("declares an output schema and returns structured content", async () => {
		const { tool } = setup();
		const { ctx } = fakeCtx();
		expect(tool.outputSchema).toBeDefined();

		const result = await callTool(tool, { todos: [{ content: "One", status: "pending" }] }, ctx);
		expect(result.structuredContent).toEqual({ todos: [{ content: "One", status: "pending" }], action: "write" });
	});

	test("mirrors a row's plan step into structured content", async () => {
		const { tool } = setup();
		const { ctx } = fakeCtx();
		const result = await callTool(
			tool,
			{ todos: [{ content: "One", status: "pending", planStep: { path: "p", step: 2 } }] },
			ctx,
		);
		expect(result.structuredContent).toEqual({
			todos: [{ content: "One", status: "pending", planStep: { path: "p", step: 2 } }],
			action: "write",
		});
	});

	test("updates the widget on a TUI session", async () => {
		const { tool } = setup();
		const { ctx, widgetCalls } = fakeCtx({ mode: "tui" });
		await callTool(tool, { todos: [{ content: "One", status: "pending" }] }, ctx);
		expect(widgetCalls.at(-1)?.key).toBe("todo-widget");
		expect(lastWidget(widgetCalls)).toBeInstanceOf(Function);
	});

	test("clearing empties the list and removes the widget", async () => {
		const { tool, runtime } = setup();
		const { ctx, widgetCalls } = fakeCtx({ mode: "tui" });
		await callTool(tool, { todos: [{ content: "One", status: "pending" }] }, ctx);
		const result = await callTool(tool, { todos: [] }, ctx);

		expect(result.details.action).toBe("clear");
		expect(result.content[0].text).toBe("Todo list cleared.");
		expect(runtime.getTodos()).toEqual([]);
		expect(lastWidget(widgetCalls)).toBeUndefined();
	});

	test("removes the widget once every item is completed", async () => {
		const { tool } = setup();
		const { ctx, widgetCalls } = fakeCtx({ mode: "tui" });
		await callTool(tool, { todos: [{ content: "One", status: "in_progress", activeForm: "Doing one" }] }, ctx);
		expect(lastWidget(widgetCalls)).toBeInstanceOf(Function);

		await callTool(tool, { todos: [{ content: "One", status: "completed" }] }, ctx);
		expect(lastWidget(widgetCalls)).toBeUndefined();
	});

	test("rejects two in_progress items without changing the list", async () => {
		const { tool, runtime } = setup();
		const { ctx } = fakeCtx();
		await callTool(tool, { todos: [{ content: "Keep me", status: "pending" }] }, ctx);

		const result = await callTool(
			tool,
			{
				todos: [
					{ content: "A", status: "in_progress", activeForm: "Doing A" },
					{ content: "B", status: "in_progress", activeForm: "Doing B" },
				],
			},
			ctx,
		);

		expect(result.isError).toBe(true);
		expect(result.details.error).toContain("At most one todo");
		expect(result.details.todos).toEqual([{ content: "Keep me", status: "pending" }]);
		expect(result.structuredContent).toEqual({
			todos: [{ content: "Keep me", status: "pending" }],
			action: "write",
			error: result.details.error,
		});
		expect(runtime.getTodos()).toEqual([{ content: "Keep me", status: "pending" }]);
	});

	test("rejects too many items without changing the list", async () => {
		const { tool, runtime } = setup();
		const { ctx } = fakeCtx();
		await callTool(tool, { todos: [{ content: "Keep me", status: "pending" }] }, ctx);

		const many = Array.from({ length: MAX_TODOS + 1 }, (_, i) => ({ content: `item ${i}`, status: "pending" }));
		const result = await callTool(tool, { todos: many }, ctx);

		expect(result.isError).toBe(true);
		expect(result.details.error).toContain(`At most ${MAX_TODOS}`);
		expect(runtime.getTodos()).toEqual([{ content: "Keep me", status: "pending" }]);
	});

	test("streaming call shows a pending label, not a clear", () => {
		const { tool } = setup();
		const text = tool.renderCall({}, theme, { argsComplete: false, lastComponent: undefined }).render(80).join("\n");
		expect(text).toContain("todo → …");
		expect(text).not.toContain("clear list");
	});

	test("the call line shows progress only, naming the tool once", () => {
		const { tool } = setup();
		const text = tool
			.renderCall(
				{
					todos: [
						{ content: "Write schema", status: "completed" },
						{ content: "Write tests", status: "in_progress", activeForm: "Writing tests" },
					],
				},
				theme,
				{ argsComplete: true, lastComponent: undefined },
			)
			.render(80)
			.join("\n");
		expect(text).toContain("todo → 1/2");
		expect(text).not.toContain("Writing tests");
		expect(text).not.toContain("todo todo");
	});

	test("collapsed result leads with active work", async () => {
		const { tool } = setup();
		const { ctx } = fakeCtx();
		const todos = [
			...Array.from({ length: 8 }, (_, i) => ({ content: `done ${i}`, status: "completed" as const })),
			{ content: "current", status: "in_progress" as const, activeForm: "current" },
		];
		const result = await callTool(tool, { todos }, ctx);
		const text = tool
			.renderResult(result, { expanded: false, isPartial: false }, theme, { argsComplete: true })
			.render(80)
			.join("\n");
		expect(text).toContain("◒ current");
	});

	test("works without a UI context", async () => {
		const { tool, runtime } = setup();
		const result = await callTool(tool, { todos: [{ content: "Headless", status: "pending" }] }, undefined);
		expect(result.isError).toBeUndefined();
		expect(runtime.getTodos()).toEqual([{ content: "Headless", status: "pending" }]);
	});
});

describe("nudge rules", () => {
	test("the mutating set is the built-in writers and shells, and the todo call is never work", () => {
		expect([...MUTATING_TOOL_NAMES].sort()).toEqual(["bash", "edit", "powershell", "write"]);
		expect(isMutatingTool("todo", { readOnlyHint: false })).toBe(false);
		for (const name of MUTATING_TOOL_NAMES) expect(isMutatingTool(name)).toBe(true);
	});

	test("a call that cannot change a checkout is not work, and not a file write", () => {
		// All nine declare `readOnlyHint: false` — a plan file and a session's messages in the agent
		// directory, a memory note, a bus message, a WeChat send, an app launch, a review page — so
		// the hint alone made a note, a message or an opened file look like work on the tree.
		expect([...NON_WORK_TOOL_NAMES].sort()).toEqual([
			"code_review",
			"goal",
			"memory",
			"open_path",
			"plan",
			"send_wechat",
			"session",
			"team",
			"todo",
		]);
		for (const name of NON_WORK_TOOL_NAMES) {
			expect(isMutatingTool(name, { readOnlyHint: false }), name).toBe(false);
			expect(isFileWrite(name, { readOnlyHint: false }), name).toBe(false);
		}
		// The exclusion is by name, so it cannot widen to a tool that merely sounds like one.
		expect(isMutatingTool("plan_file", { readOnlyHint: false })).toBe(true);
	});

	test("a board card write is state, and `review` and `land` are the work", () => {
		// This reverses what this case said before: a card is written to `~/.pi/agent/board/<repo.key>`
		// — the agent directory a plan file and the bus already live in — so a claim, a move or a note
		// is the board's state and says nothing about the checkout. `review` and `land` are the two
		// exceptions: `review` runs the contract's verify command as a child process in the tree the
		// card names, and `land` fetches, merges and pushes the trunk itself — work by the same test
		// `bash` meets, and the one whose work is the checkout's history rather than its files.
		for (const action of BOARD_ACTIONS) {
			expect(isMutatingTool("board", { readOnlyHint: false }, { action }), action).toBe(
				action === "review" || action === "land",
			);
		}
		// A result with no action to read is not work either: the bias is a missed reminder, never a
		// spent model request.
		expect(isMutatingTool("board", { readOnlyHint: false })).toBe(false);
		expect(isMutatingTool("board", undefined, { action: "nonesuch" })).toBe(false);
	});

	test("a subagent answers with the child's own mode, and with nothing else", () => {
		// The tool publishes the mode in its result — `readOnly: args.readOnly === true` — so the hint
		// is never consulted. One field answers both questions: a read-only child is investigation,
		// like `rg`, while a writing child may have changed any file, which is work and a file write.
		expect(isMutatingTool("subagent", { readOnlyHint: false }, { readOnly: false })).toBe(true);
		expect(isFileWrite("subagent", { readOnlyHint: false }, { readOnly: false })).toBe(true);
		expect(isMutatingTool("subagent", { readOnlyHint: false }, { readOnly: true })).toBe(false);
		expect(isFileWrite("subagent", { readOnlyHint: false }, { readOnly: true })).toBe(false);
		// No field to read is not work: the bias is a missed reminder, never a spent request.
		expect(isMutatingTool("subagent", { readOnlyHint: false })).toBe(false);
		expect(isMutatingTool("subagent", { readOnlyHint: false }, {})).toBe(false);
	});

	test("a known reader is not work, and an unknown tool needs an explicit mutation hint", () => {
		expect(isMutatingTool("read")).toBe(false);
		expect(isMutatingTool("grep", {})).toBe(false);
		expect(isMutatingTool("some_mcp_tool")).toBe(false);
		expect(isMutatingTool("some_mcp_tool", { readOnlyHint: true })).toBe(false);
		expect(isMutatingTool("some_mcp_tool", { readOnlyHint: false })).toBe(true);
	});

	test("only a non-shell mutator can be a file write", () => {
		expect(isFileWrite("write")).toBe(true);
		expect(isFileWrite("edit")).toBe(true);
		expect(isFileWrite("bash")).toBe(false);
		expect(isFileWrite("powershell")).toBe(false);
		expect(isFileWrite("todo", { readOnlyHint: false })).toBe(false);
		expect(isFileWrite("session", { readOnlyHint: false })).toBe(false);
		expect(isFileWrite("read")).toBe(false);
		expect(isFileWrite("some_mcp_tool")).toBe(false);
		expect(isFileWrite("some_mcp_tool", { readOnlyHint: false })).toBe(true);
		// A review is the one board call that can have written files, and it needs the details to say so.
		expect(isFileWrite("board", { readOnlyHint: false }, { action: "review" })).toBe(true);
		expect(isFileWrite("board", { readOnlyHint: false }, { action: "contract" })).toBe(false);
	});

	const state = (overrides: Partial<NudgeState> = {}): NudgeState => ({
		mutations: 1,
		writes: 1,
		touched: false,
		nudged: false,
		todos: [pending("one")],
		...overrides,
	});

	test("an open item is due after one mutation until a reminder is sent", () => {
		expect(shouldNudge(state())).toBe(true);
		expect(shouldNudge(state({ mutations: 0 }))).toBe(false);
		expect(shouldNudge(state({ nudged: true }))).toBe(false);
	});

	test("no list is due only after repeated work that wrote something", () => {
		// The cases below read the constant rather than the number, so pin what the module promises:
		// three writes is the point where unplanned work is worth a request, and one is not.
		expect(IDLE_LIST_MUTATIONS).toBe(3);
		expect(shouldNudge(state({ todos: [], mutations: IDLE_LIST_MUTATIONS - 1 }))).toBe(false);
		expect(shouldNudge(state({ todos: [], mutations: IDLE_LIST_MUTATIONS }))).toBe(true);
		expect(shouldNudge(state({ todos: [], writes: 0, mutations: IDLE_LIST_MUTATIONS }))).toBe(false);
	});

	test("a list the model wrote or cleared this turn is left alone", () => {
		expect(shouldNudge(state({ todos: [], touched: true }))).toBe(false);
		expect(shouldNudge(state({ todos: [], touched: true, mutations: IDLE_LIST_MUTATIONS }))).toBe(false);
		expect(shouldNudge(state({ todos: [completed("done")], touched: true, mutations: IDLE_LIST_MUTATIONS }))).toBe(
			false,
		);
	});

	test("a closed list is due after the same repeated work as no list at all", () => {
		// A single edit after the finish is not evidence the work needed a new item, so the
		// threshold is the idle one rather than one call.
		expect(shouldNudge(state({ todos: [completed("done")] }))).toBe(false);
		expect(shouldNudge(state({ todos: [completed("done")], writes: 0, mutations: IDLE_LIST_MUTATIONS }))).toBe(false);
		expect(shouldNudge(state({ todos: [completed("done")], mutations: IDLE_LIST_MUTATIONS }))).toBe(true);
	});

	test("the reminder carries the marker and points at the active item", () => {
		expect(formatNudge([inProgress("Write tests", "Writing tests"), pending("Ship")])).toContain(TODO_NUDGE_MARKER);
		expect(formatNudge([inProgress("Write tests", "Writing tests"), pending("Ship")])).toContain("Writing tests");
		expect(formatNudge([completed("done"), completed("also done")])).not.toContain("still points at");
	});

	test("the no-list reminder asks for a list and nothing else", () => {
		const text = formatNudge([]);
		expect(text).toContain(TODO_NUDGE_MARKER);
		expect(text).toContain("no todo list was recorded");
		expect(text).not.toContain("still points at");
		expect(text).not.toContain("unfinished items");
	});

	test("the closed-list reminder asks for a new item, not a correction", () => {
		const text = formatNudge([completed("done"), completed("also done")]);
		expect(text).toContain(TODO_NUDGE_MARKER);
		expect(text).toContain("after the todo list was closed");
		expect(text).not.toContain("still points at");
		expect(text).not.toContain("no todo list was recorded");
	});
});
