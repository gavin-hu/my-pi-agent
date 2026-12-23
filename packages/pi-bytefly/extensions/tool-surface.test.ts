/**
 * The first-party tool surface against the contract in `CONTRIBUTING.md#tool-and-prompt-surface`:
 * every registered tool carries a prompt snippet, declared annotations, a valid execution mode
 * and exposure, an output schema, and an error shape somewhere in that schema so a refused call
 * can mirror its reason. The gate instantiates every tool here rather than trusting source scans,
 * so a tool added tomorrow is held to the same surface.
 */

import { describe, expect, test } from "bun:test";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { registerReadTool } from "./file-read/tool.ts";
import fileOpen from "./file-open/index.ts";
import { registerGitTool } from "./git/tool.ts";
import { registerTools as registerWorktreeTools } from "./git/worktree/tools.ts";
import { registerTools as registerGoalTools } from "./goal/tools.ts";
import type { GoalRuntime } from "./goal/runtime.ts";
import { registerTools as registerJobTools } from "./job/tools.ts";
import { registerTools as registerWatchTools } from "./job/watch/tools.ts";
import type { WatchRuntime } from "./job/watch/runtime.ts";
import type { JobsRuntime } from "./job/types.ts";
import { registerTools as registerMemoryTools } from "./memory/tools.ts";
import type { MemoryRuntime } from "./memory/runtime.ts";
import { registerTools as registerPlanTools } from "./plan/tools.ts";
import type { PlanRuntime } from "./plan/runtime.ts";
import type { PlanWebReview } from "./plan/web.ts";
import { registerTools as registerQuestionTools } from "./question/tools.ts";
import subagent from "./subagent/index.ts";
import { registerTools as registerTodoTools } from "./todo/tools.ts";
import type { TodoRuntime } from "./todo/runtime.ts";
import { registerFetchTool } from "./web-access/fetch/tool.ts";
import { registerSearchTool } from "./web-access/search/tool.ts";
import { isClassified } from "../lib/host/policy.ts";

interface Annotations {
	readOnlyHint?: boolean;
	destructiveHint?: boolean;
	idempotentHint?: boolean;
	openWorldHint?: boolean;
}

interface CapturedTool {
	name: string;
	label?: unknown;
	description?: unknown;
	promptSnippet?: unknown;
	promptGuidelines?: unknown;
	parameters?: unknown;
	outputSchema?: unknown;
	annotations?: Annotations;
	executionMode?: unknown;
	exposure?: unknown;
	defaultActive?: unknown;
	renderCall?: unknown;
	renderResult?: unknown;
}

const EXPECTED_TOOLS = [
	"git",
	"goal",
	"job",
	"memory",
	"open_path",
	"plan",
	"question",
	"read_doc",
	"subagent",
	"todo",
	"watch",
	"web_fetch",
	"web_search",
	"worktree",
] as const;

const ACTION_TOOLS = ["git", "job", "memory", "plan", "watch", "worktree"] as const;

const VALID_EXPOSURES = new Set(["codemode", "model-only", "deferred", "hidden"]);

function captureTools(): CapturedTool[] {
	const tools: CapturedTool[] = [];
	const record = (tool: unknown): void => {
		tools.push(tool as CapturedTool);
	};
	const pi = {
		registerTool: record,
		registerCommand: () => {},
		registerShortcut: () => {},
		registerEntryRenderer: () => {},
		registerMessageRenderer: () => {},
		registerToolRenderer: () => {},
		registerMarkdownTransformer: () => {},
		registerFlag: () => {},
		getFlag: () => false,
		on: () => () => {},
		events: { on: () => () => {}, emit: () => {} },
		appendEntry: () => {},
		sendMessage: () => {},
		sendUserMessage: () => {},
		getActiveTools: () => tools.map((tool) => tool.name),
		setActiveTools: () => {},
		getAllTools: () => tools,
		setSessionName: () => {},
		getSessionName: () => "tool-surface-test",
		getSettings: () => ({}),
		exec: async () => ({ stdout: "", stderr: "", code: 0 }),
	} as unknown as ExtensionAPI;

	registerGoalTools(pi, {} as unknown as GoalRuntime);
	registerTodoTools(pi, {} as unknown as TodoRuntime);
	registerPlanTools(pi, { plans: {} } as unknown as PlanRuntime, { web: {} as unknown as PlanWebReview });
	registerQuestionTools(pi);
	registerJobTools(pi, {} as unknown as JobsRuntime);
	registerWatchTools(pi, {} as unknown as WatchRuntime);
	registerMemoryTools(pi, {} as unknown as MemoryRuntime);
	registerGitTool(pi);
	registerWorktreeTools(pi);
	registerReadTool(pi);
	fileOpen(pi);
	registerSearchTool(pi);
	registerFetchTool(pi);
	subagent(pi);
	return tools;
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Whether any object schema in a (possibly union) output declares an `error` property. */
function declaresError(schema: unknown): boolean {
	if (Array.isArray(schema)) return schema.some(declaresError);
	if (!isRecord(schema)) return false;
	const properties = schema.properties;
	if (isRecord(properties) && "error" in properties) return true;
	return Object.values(schema).some(declaresError);
}

function nonEmptyString(value: unknown): boolean {
	return typeof value === "string" && value.trim() !== "";
}

function actionEnumOf(tool: CapturedTool): string[] | undefined {
	if (!isRecord(tool.parameters) || !isRecord(tool.parameters.properties)) return undefined;
	const action = tool.parameters.properties.action;
	if (!isRecord(action) || !Array.isArray(action.enum)) return undefined;
	return action.enum.filter((value): value is string => typeof value === "string");
}

describe("first-party tool surface", () => {
	const tools = captureTools();
	const byName = new Map(tools.map((tool) => [tool.name, tool]));

	test("registers every tool once and no unlisted tool", () => {
		expect(tools.map((tool) => tool.name).sort()).toEqual([...EXPECTED_TOOLS].sort());
		expect(new Set(tools.map((tool) => tool.name)).size).toBe(tools.length);
	});

	test("classifies every registered tool in the shared effect table", () => {
		for (const tool of tools) expect(isClassified(tool.name), tool.name).toBe(true);
	});

	test("keeps the declared exposure and activation exceptions", () => {
		const exposures = new Map<string, unknown>([
			["open_path", "codemode"],
			["question", "model-only"],
		]);
		for (const tool of tools) {
			expect(tool.exposure, tool.name).toBe(exposures.get(tool.name));
			expect(tool.defaultActive, tool.name).toBeUndefined();
		}
	});

	for (const tool of tools) {
		describe(tool.name, () => {
			test("has prompt metadata on every channel", () => {
				expect(nonEmptyString(tool.label)).toBe(true);
				expect(nonEmptyString(tool.description)).toBe(true);
				expect(nonEmptyString(tool.promptSnippet)).toBe(true);
				expect(tool.promptGuidelines).toBeInstanceOf(Array);
				const guidelines = tool.promptGuidelines as unknown[];
				expect(guidelines.length).toBeGreaterThan(0);
				for (const guideline of guidelines) expect(nonEmptyString(guideline)).toBe(true);
			});

			test("declares the annotations the permission surface reads", () => {
				expect(isRecord(tool.annotations)).toBe(true);
				const annotations = tool.annotations ?? {};
				expect(typeof annotations.readOnlyHint).toBe("boolean");
				expect(typeof annotations.openWorldHint).toBe("boolean");
				if (annotations.readOnlyHint === true) {
					expect(annotations.idempotentHint).toBeUndefined();
				} else {
					expect(typeof annotations.destructiveHint).toBe("boolean");
				}
				if (annotations.idempotentHint !== undefined) expect(typeof annotations.idempotentHint).toBe("boolean");
			});

			test("uses only the declared execution mode and non-default exposure", () => {
				expect(tool.executionMode === undefined || tool.executionMode === "sequential").toBe(true);
				expect(tool.exposure === undefined || VALID_EXPOSURES.has(String(tool.exposure))).toBe(true);
				expect(tool.defaultActive === undefined || tool.defaultActive === false).toBe(true);
			});

			test("publishes an object parameter schema and an output schema that can carry error", () => {
				expect(isRecord(tool.parameters)).toBe(true);
				const parameters = tool.parameters as Record<string, unknown>;
				expect(parameters.type).toBe("object");
				expect(isRecord(parameters.properties)).toBe(true);
				expect(Object.keys(parameters.properties as Record<string, unknown>).length).toBeGreaterThan(0);
				expect(tool.outputSchema).toBeDefined();
				expect(declaresError(tool.outputSchema)).toBe(true);
			});

			test("owns both transcript renderers", () => {
				expect(typeof tool.renderCall).toBe("function");
				expect(typeof tool.renderResult).toBe("function");
			});
		});
	}

	test("every action-shaped tool is covered by the action-fields guard", () => {
		const actionTools = tools
			.filter((tool) => actionEnumOf(tool) !== undefined)
			.map((tool) => tool.name)
			.sort();
		expect(actionTools).toEqual([...ACTION_TOOLS].sort());
	});

	test("the action enum names are unique non-empty verbs", () => {
		for (const tool of tools) {
			const actions = actionEnumOf(tool);
			if (actions === undefined) continue;
			expect(actions.length).toBeGreaterThan(0);
			expect(new Set(actions).size).toBe(actions.length);
			for (const action of actions) expect(action.trim()).not.toBe("");
		}
	});

	test("every captured tool has an output schema", () => {
		for (const name of EXPECTED_TOOLS) {
			expect(byName.get(name)?.outputSchema).toBeDefined();
		}
	});
});
