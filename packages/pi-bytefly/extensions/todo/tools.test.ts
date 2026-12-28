/**
 * The todo tool's actions, input schema, and refusal semantics.
 *
 * `replace` remains the default and clears with an empty list; `add` appends and
 * `update` replaces rows matched by content, both preserving plan markers from the
 * stored list and leaving the list unchanged on refusal. The input schema does not
 * publish `planStep`, while the output still carries it for replay and rendering.
 */

import { describe, expect, test } from "bun:test";
import type { ExtensionAPI, ExtensionContext, Theme } from "@earendil-works/pi-coding-agent";
import { formatCallText } from "./format.ts";
import { TODO_ACTIONS, TODO_FIELDS, TodoParams, TodoResult } from "./schema.ts";
import type { TodoRuntime } from "./runtime.ts";
import { registerTools } from "./tools.ts";
import type { Todo } from "./types.ts";

interface CapturedTool {
	name: string;
	parameters: { properties?: Record<string, { enum?: unknown; items?: { properties?: Record<string, unknown> } }> };
	outputSchema: { properties?: Record<string, { items?: { properties?: Record<string, unknown> } }> };
	promptGuidelines?: string[];
	renderCall?: (
		args: Record<string, unknown>,
		theme: Theme,
		context: Record<string, unknown>,
	) => { render(w: number): string[] };
	execute: (
		id: string,
		params: Record<string, unknown>,
		signal?: AbortSignal,
		onUpdate?: unknown,
		ctx?: ExtensionContext,
	) => Promise<{ isError?: boolean; details?: { todos: Todo[]; action: string }; structuredContent?: unknown }>;
}

/** The registered tool over a runtime that only stores the list. */
function toolWith(initial: Todo[] = []): { tool: CapturedTool; current: () => Todo[] } {
	let current = [...initial];
	const runtime = {
		getTodos: () => current,
		setTodos: (next: Todo[]) => {
			current = next;
		},
	} as unknown as TodoRuntime;
	let captured: CapturedTool | undefined;
	const pi = {
		registerTool: (tool: unknown) => {
			captured = tool as CapturedTool;
		},
	} as unknown as ExtensionAPI;
	registerTools(pi, runtime);
	if (captured === undefined) throw new Error("todo tool did not register");
	return { tool: captured, current: () => current };
}

const MARKER = { path: "/plans/a.md", step: 2 };

interface SchemaNode {
	properties?: Record<string, SchemaNode>;
	items?: SchemaNode;
	enum?: unknown;
}

const inputRoot = TodoParams as unknown as SchemaNode;
const outputRoot = TodoResult as unknown as SchemaNode;

describe("the published todo schema", () => {
	test("publishes replace, add and update with a fields table", () => {
		expect(TODO_ACTIONS).toEqual(["replace", "add", "update"]);
		expect(inputRoot.properties?.action?.enum).toEqual(["replace", "add", "update"]);
		expect(Object.keys(TODO_FIELDS).sort()).toEqual([...TODO_ACTIONS].sort());
	});

	test("omits planStep from the input item and keeps it in the output item", () => {
		const inputItem = inputRoot.properties?.todos?.items?.properties ?? {};
		const outputItem = outputRoot.properties?.todos?.items?.properties ?? {};
		expect(inputItem.planStep).toBeUndefined();
		expect(outputItem.planStep).toBeDefined();
	});

	test("teaches the incremental actions in the registered prompt guidelines", () => {
		const { tool } = toolWith();
		expect(tool.promptGuidelines?.join("\n")).toContain('action: "update"');
		expect(tool.promptGuidelines?.join("\n")).toContain('action: "add"');
	});
});

describe("todo execute", () => {
	test("defaults to replace and preserves a stored marker by content", async () => {
		const { tool, current } = toolWith([{ content: "A", status: "pending", planStep: MARKER }]);
		const result = await tool.execute("call", {
			todos: [
				{ content: "A", status: "completed" },
				{ content: "B", status: "pending" },
			],
		});
		expect(result.isError).toBeUndefined();
		expect(result.details?.action).toBe("write");
		expect(current()).toEqual([
			{ content: "A", status: "completed", planStep: MARKER },
			{ content: "B", status: "pending" },
		]);
	});

	test("clears on replace with an empty list", async () => {
		const { tool, current } = toolWith([{ content: "A", status: "pending" }]);
		const result = await tool.execute("call", { todos: [] });
		expect(result.isError).toBeUndefined();
		expect(result.details?.action).toBe("clear");
		expect(current()).toEqual([]);
	});

	test("add appends rows and preserves stored markers", async () => {
		const { tool, current } = toolWith([{ content: "A", status: "pending", planStep: MARKER }]);
		const result = await tool.execute("call", {
			action: "add",
			todos: [{ content: "B", status: "in_progress" }],
		});
		expect(result.isError).toBeUndefined();
		expect(current()).toEqual([
			{ content: "A", status: "pending", planStep: MARKER },
			{ content: "B", status: "in_progress" },
		]);
	});

	test("add refuses a duplicate and leaves the list unchanged", async () => {
		const before: Todo[] = [{ content: "A", status: "pending" }];
		const { tool, current } = toolWith(before);
		const result = await tool.execute("call", { action: "add", todos: [{ content: "a", status: "completed" }] });
		expect(result.isError).toBe(true);
		expect(JSON.stringify(result.structuredContent)).toContain("already on the list");
		expect(current()).toEqual(before);
	});

	test("add validates the merged list's one in-progress rule", async () => {
		const before: Todo[] = [{ content: "A", status: "in_progress" }];
		const { tool, current } = toolWith(before);
		const result = await tool.execute("call", { action: "add", todos: [{ content: "B", status: "in_progress" }] });
		expect(result.isError).toBe(true);
		expect(JSON.stringify(result.structuredContent)).toContain("At most one todo may be in_progress");
		expect(current()).toEqual(before);
	});

	test("update replaces matched rows by content and keeps unrelated rows and markers", async () => {
		const { tool, current } = toolWith([
			{ content: "A", status: "pending", planStep: MARKER },
			{ content: "B", status: "pending" },
		]);
		const result = await tool.execute("call", {
			action: "update",
			todos: [{ content: "A", status: "in_progress", activeForm: "Doing A" }],
		});
		expect(result.isError).toBeUndefined();
		expect(current()).toEqual([
			{ content: "A", status: "in_progress", activeForm: "Doing A", planStep: MARKER },
			{ content: "B", status: "pending" },
		]);
	});

	test("update refuses unmatched content and leaves the list unchanged", async () => {
		const before: Todo[] = [{ content: "A", status: "pending" }];
		const { tool, current } = toolWith(before);
		const result = await tool.execute("call", { action: "update", todos: [{ content: "B", status: "completed" }] });
		expect(result.isError).toBe(true);
		expect((result.structuredContent as { error?: string }).error).toContain('No todo has the content "B"');
		expect(current()).toEqual(before);
	});

	test("ignores a planStep a programmatic caller attaches to an added row", async () => {
		const { tool, current } = toolWith();
		const result = await tool.execute("call", {
			action: "add",
			todos: [{ content: "A", status: "pending", planStep: MARKER }],
		});
		expect(result.isError).toBeUndefined();
		expect(current()).toEqual([{ content: "A", status: "pending" }]);
	});

	test("refuses an unknown action and a stray field without changing the list", async () => {
		const before: Todo[] = [{ content: "A", status: "pending" }];
		const { tool, current } = toolWith(before);
		const unknown = await tool.execute("call", { action: "append", todos: [] });
		expect(unknown.isError).toBe(true);
		expect(JSON.stringify(unknown.structuredContent)).toContain("action must be one of replace, add, update");
		const stray = await tool.execute("call", { action: "update", todos: [], extra: true });
		expect(stray.isError).toBe(true);
		expect(JSON.stringify(stray.structuredContent)).toContain("does not act on extra");
		expect(current()).toEqual(before);
	});
});

describe("todo call line", () => {
	test("draws progress for replace and a row count for incremental actions", () => {
		const rows: Todo[] = [
			{ content: "A", status: "completed" },
			{ content: "B", status: "pending" },
		];
		expect(formatCallText(rows)).toBe("→ 1/2");
		expect(formatCallText(rows, "add")).toBe("→ add 2");
		expect(formatCallText(rows, "update")).toBe("→ update 2");
		expect(formatCallText([], "update")).toBe("→ update 0");
	});
});
