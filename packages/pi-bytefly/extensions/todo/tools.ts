/**
 * Model-facing registration for the `todo` tool.
 *
 * The tool is a whole-list replacement: the model sends the complete list, and
 * the previous list is discarded. An empty list clears. The tool's own semantic
 * validation (one `in_progress` item, `activeForm`, duplicates, length) comes
 * back as an error result carrying the unchanged list, so the model can retry
 * without corrupting state. Argument-level failures the host rejects before
 * `execute` (an unknown `status`, a wrong type) surface the host's message
 * instead; the list is unchanged either way.
 */

import type { JsonValue } from "@earendil-works/pi-ai";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { TODO_TOOL } from "@gavin-hu/pi-bytefly/lib/host/tool-names.ts";
import { expandHint, GLYPHS } from "@gavin-hu/pi-bytefly/lib/surface/tui/glyphs.ts";
import { currentItem } from "@gavin-hu/pi-bytefly/lib/record/todo/list.ts";
import {
	callLine,
	detailsOrLine,
	rejectionLine,
	reuseLines,
	toolDetails,
	type WidthLine,
} from "@gavin-hu/pi-bytefly/lib/surface/tui/tool.ts";
import { paint } from "@gavin-hu/pi-bytefly/lib/surface/tui/tokens.ts";
import { formatCallText, formatTodoText, todoGlyph, todoLabel, type TodoRailInput } from "./format.ts";
import { preservePlanSteps } from "./preserve.ts";
import type { TodoRuntime } from "./runtime.ts";
import { TodoParams, TodoResult, type TodoArgs } from "./schema.ts";
import { TodoResult as TodoResultView } from "./render.ts";
import type { Todo, TodoDetails } from "./types.ts";

/** Rows the expanded transcript rail draws before the rest are counted. */
const RAIL_ROWS = 12;

/** One row per line of a multi-line string, split before the width kit clips it. */
function textRows(text: string): WidthLine[] {
	if (text === "") return [];
	return text.split("\n").map((line) => ({ text: line }));
}

export const TOOL_NAME = TODO_TOOL;

/**
 * JSON-safe mirror of the list for `structuredContent`.
 *
 * `JsonValue` forbids `undefined`, so an absent `activeForm` is omitted rather
 * than set to `undefined`, and `error` is added only on failure.
 */
function toStructuredContent(todos: Todo[], action: "write" | "clear", error?: string): Record<string, JsonValue> {
	const content: Record<string, JsonValue> = {
		todos: todos.map((todo) => {
			const item: Record<string, JsonValue> = { content: todo.content, status: todo.status };
			if (todo.activeForm !== undefined) item.activeForm = todo.activeForm;
			if (todo.planStep !== undefined) item.planStep = { path: todo.planStep.path, step: todo.planStep.step };
			return item;
		}),
		action,
	};
	if (error !== undefined) content.error = error;
	return content;
}

/**
 * Build the tool result for one call. A rejected call (`error` set) carries the
 * unchanged list so the model can retry, and is marked `isError`.
 */
async function todoResult(todos: Todo[], action: "write" | "clear", error?: string) {
	const { failedResult, textResult } = await import("@gavin-hu/pi-bytefly/lib/host/tool-result.ts");
	const details: TodoDetails = error === undefined ? { todos, action } : { todos, action, error };
	const structuredContent = toStructuredContent(todos, action, error);
	return error === undefined
		? textResult(formatTodoText(todos), details, structuredContent)
		: failedResult(`Error: ${error}`, details, structuredContent);
}

export function registerTools(pi: ExtensionAPI, runtime: TodoRuntime): void {
	pi.registerTool({
		name: TOOL_NAME,
		label: "Todo",
		description: "Record and update the task list for the current work. At most one item may be `in_progress`.",
		promptSnippet: "Track a multi-step task list.",
		promptGuidelines: [
			"Use todo for multi-step work so the user can see progress, and update it as you go, not only at the end.",
			"Mark a finished item completed and promote the next item to in_progress in the same call, so the list never lags the work.",
		],
		parameters: TodoParams,
		outputSchema: TodoResult,
		annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
		executionMode: "sequential",

		async execute(_toolCallId, params, _signal, _onUpdate, ctx) {
			// The parser is needed when a call arrives, never on the start path, so an entry
			// does not pay a module for it.
			const { readList, refusalText } = await import("@gavin-hu/pi-bytefly/lib/record/todo/read.ts");
			const todosArg = (params as Partial<TodoArgs> | undefined)?.todos;
			const action = Array.isArray(todosArg) && todosArg.length === 0 ? "clear" : "write";
			// The argument is required even though a replayed branch may carry no list: a call
			// with none is a refusal to report, never a clear.
			if (!Array.isArray(todosArg)) {
				return await todoResult(runtime.getTodos(), action, refusalText({ reason: "not-a-list" }));
			}
			const read = readList(todosArg);
			if (!read.ok) return await todoResult(runtime.getTodos(), action, refusalText(read.refusal));
			const items = preservePlanSteps(read.items, runtime.getTodos());
			runtime.setTodos(items, ctx);
			return await todoResult(items, action);
		},

		renderCall(args, theme, context) {
			const todos = args.todos as Todo[] | undefined;
			const subject =
				context.argsComplete === false && (!Array.isArray(todos) || todos.length === 0) ? "" : formatCallText(todos);
			return callLine(theme, context.lastComponent, TOOL_NAME, subject, "end", context.argsComplete);
		},

		renderResult(result, { expanded }, theme, context) {
			const outcome = detailsOrLine(theme, result, expanded, toolDetails<TodoDetails>(result.details));
			if ("line" in outcome) return reuseLines(context.lastComponent, textRows(outcome.line));
			const details = outcome.details;
			// A details block can still arrive without the list: the host rejected the
			// arguments, so its message is the whole result.
			if (!Array.isArray(details.todos)) {
				return reuseLines(context.lastComponent, textRows(rejectionLine(theme, result, expanded)));
			}
			if (details.todos.length === 0) {
				return reuseLines(context.lastComponent, [
					{ text: paint(theme, "ok", `${GLYPHS.check} `) + paint(theme, "meta", "Cleared the todo list") },
				]);
			}

			// The widget above the editor already carries the list, so the block states the one
			// fact a scrollback cannot recover from it: where the work stands. Expanding draws
			// the list itself, in the model's order.
			if (!expanded) {
				const current = currentItem(details.todos);
				const summary =
					current === undefined
						? paint(theme, "ok", `${GLYPHS.check} `) + paint(theme, "meta", "all done")
						: `${todoGlyph(current, theme)} ${todoLabel(current, theme)}`;
				return reuseLines(context.lastComponent, [{ text: `${summary} ${expandHint(theme)}` }]);
			}
			const shown = details.todos.slice(0, RAIL_ROWS);
			const input: TodoRailInput = { rows: shown, omitted: details.todos.length - shown.length };
			const view =
				context.lastComponent instanceof TodoResultView ? context.lastComponent : new TodoResultView(input, theme);
			view.setInput(input, theme);
			return view;
		},
	});
}
