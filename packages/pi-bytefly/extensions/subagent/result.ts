/**
 * Structured output for the `subagent` tool.
 *
 * `structuredContent` mirrors `details` for codemode callers: the mode, every run record, the
 * workflow's step views and budget, the agent-scope facts a call carried, and the refusal reason
 * when the call was rejected whole.
 */

import type { JsonValue } from "@earendil-works/pi-ai";
import { Type } from "typebox";
import { StringEnum } from "@gavin-hu/pi-bytefly/lib/host/tool-schema.ts";
import type { RecordItem, RunRecord, StepView, SubagentDetails, UsageStats, WorkflowBudget } from "./types.ts";

const UsageResult = Type.Object({
	input: Type.Number(),
	output: Type.Number(),
	cacheRead: Type.Number(),
	cacheWrite: Type.Number(),
	cost: Type.Number(),
	contextTokens: Type.Number(),
	turns: Type.Number(),
});

const RecordItemResult = Type.Union([
	Type.Object({
		type: StringEnum(["text"] as const),
		text: Type.String(),
	}),
	Type.Object({
		type: StringEnum(["toolCall"] as const),
		name: Type.String(),
		args: Type.Record(Type.String(), Type.Unknown()),
	}),
]);

const RunRecordResult = Type.Object({
	agent: Type.String(),
	agentSource: Type.Optional(StringEnum(["builtin", "user", "project", "unknown"] as const)),
	task: Type.String(),
	cwd: Type.Optional(Type.String()),
	taskTemplate: Type.Optional(Type.String()),
	step: Type.Optional(Type.Integer()),
	exitCode: Type.Integer(),
	stopReason: Type.Optional(Type.String()),
	errorMessage: Type.Optional(Type.String()),
	items: Type.Array(RecordItemResult),
	omittedItems: Type.Integer(),
	finalOutput: Type.String(),
	stderrExcerpt: Type.String(),
	usage: UsageResult,
	toolErrors: Type.Optional(Type.Integer()),
	startedAt: Type.Optional(Type.Integer()),
	finishedAt: Type.Optional(Type.Integer()),
	timedOut: Type.Optional(Type.Boolean()),
	timeoutMs: Type.Optional(Type.Integer()),
	model: Type.Optional(Type.String()),
	provider: Type.Optional(Type.String()),
	logPath: Type.Optional(Type.String()),
	logTruncated: Type.Optional(Type.Boolean()),
});

const StepViewResult = Type.Object({
	id: Type.String(),
	agent: Type.String(),
	kind: StringEnum(["run", "fanout"] as const),
	state: StringEnum(["ran", "skipped", "not-reached", "expanded"] as const),
	reads: Type.Optional(Type.Array(Type.String())),
	from: Type.Optional(Type.Array(Type.String())),
	record: Type.Optional(Type.Integer()),
	children: Type.Optional(Type.Array(Type.Integer())),
	reason: Type.Optional(
		Type.Object({
			field: Type.String(),
			value: Type.Unknown(),
		}),
	),
	verdict: Type.Optional(
		Type.Object({
			done: Type.Integer(),
			failed: Type.Integer(),
			total: Type.Integer(),
		}),
	),
});

const WorkflowBudgetResult = Type.Object({
	runs: Type.Optional(
		Type.Object({
			used: Type.Integer(),
			cap: Type.Integer(),
		}),
	),
	input: Type.Optional(
		Type.Object({
			used: Type.Integer(),
			cap: Type.Integer(),
		}),
	),
});

/** Structured result returned as `structuredContent`, mirroring `details`. */
export const SubagentToolResult = Type.Object({
	mode: StringEnum(["single", "workflow", "parallel", "chain"] as const),
	results: Type.Array(RunRecordResult),
	error: Type.Optional(Type.String()),
	agentScope: Type.Optional(StringEnum(["user", "project", "both"] as const)),
	projectAgentsDir: Type.Optional(Type.Union([Type.String(), Type.Null()])),
	readOnly: Type.Optional(Type.Boolean()),
	total: Type.Optional(Type.Integer()),
	steps: Type.Optional(Type.Array(StepViewResult)),
	budget: Type.Optional(WorkflowBudgetResult),
});

/** Convert a loose JSON-like value from a child's tool arguments to a JSON value. */
function toJsonValue(value: unknown): JsonValue | undefined {
	if (value === null || typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
		return value;
	}
	if (Array.isArray(value)) {
		const out: JsonValue[] = [];
		for (const item of value) {
			const converted = toJsonValue(item);
			if (converted !== undefined) out.push(converted);
		}
		return out;
	}
	if (typeof value === "object") {
		const out: Record<string, JsonValue> = {};
		for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
			const converted = toJsonValue(item);
			if (converted !== undefined) out[key] = converted;
		}
		return out;
	}
	return undefined;
}

function usageContent(usage: UsageStats): Record<string, JsonValue> {
	return {
		input: usage.input,
		output: usage.output,
		cacheRead: usage.cacheRead,
		cacheWrite: usage.cacheWrite,
		cost: usage.cost,
		contextTokens: usage.contextTokens,
		turns: usage.turns,
	};
}

function itemContent(item: RecordItem): Record<string, JsonValue> {
	if (item.type === "text") return { type: "text", text: item.text };
	return { type: "toolCall", name: item.name, args: (toJsonValue(item.args) as Record<string, JsonValue>) ?? {} };
}

function recordContent(record: RunRecord): Record<string, JsonValue> {
	const content: Record<string, JsonValue> = {
		agent: record.agent,
		task: record.task,
		exitCode: record.exitCode,
		items: record.items.map(itemContent),
		omittedItems: record.omittedItems,
		finalOutput: record.finalOutput,
		stderrExcerpt: record.stderrExcerpt,
		usage: usageContent(record.usage),
	};
	if (record.agentSource !== undefined) content.agentSource = record.agentSource;
	if (record.cwd !== undefined) content.cwd = record.cwd;
	if (record.taskTemplate !== undefined) content.taskTemplate = record.taskTemplate;
	if (record.step !== undefined) content.step = record.step;
	if (record.stopReason !== undefined) content.stopReason = record.stopReason;
	if (record.errorMessage !== undefined) content.errorMessage = record.errorMessage;
	if (record.toolErrors !== undefined) content.toolErrors = record.toolErrors;
	if (record.startedAt !== undefined) content.startedAt = record.startedAt;
	if (record.finishedAt !== undefined) content.finishedAt = record.finishedAt;
	if (record.timedOut !== undefined) content.timedOut = record.timedOut;
	if (record.timeoutMs !== undefined) content.timeoutMs = record.timeoutMs;
	if (record.model !== undefined) content.model = record.model;
	if (record.provider !== undefined) content.provider = record.provider;
	if (record.logPath !== undefined) content.logPath = record.logPath;
	if (record.logTruncated !== undefined) content.logTruncated = record.logTruncated;
	return content;
}

function stepContent(step: StepView): Record<string, JsonValue> {
	const content: Record<string, JsonValue> = {
		id: step.id,
		agent: step.agent,
		kind: step.kind,
		state: step.state,
	};
	if (step.reads !== undefined) content.reads = step.reads;
	if (step.from !== undefined) content.from = step.from;
	if (step.record !== undefined) content.record = step.record;
	if (step.children !== undefined) content.children = step.children;
	if (step.reason !== undefined) {
		content.reason = { field: step.reason.field, value: toJsonValue(step.reason.value) ?? null };
	}
	if (step.verdict !== undefined) {
		content.verdict = {
			done: step.verdict.done,
			failed: step.verdict.failed,
			total: step.verdict.total,
		};
	}
	return content;
}

function budgetContent(budget: WorkflowBudget): Record<string, JsonValue> {
	const content: Record<string, JsonValue> = {};
	if (budget.runs !== undefined) content.runs = { used: budget.runs.used, cap: budget.runs.cap };
	if (budget.input !== undefined) content.input = { used: budget.input.used, cap: budget.input.cap };
	return content;
}

/** JSON-safe mirror of the details for `structuredContent`. */
export function toSubagentStructured(details: SubagentDetails): Record<string, JsonValue> {
	const content: Record<string, JsonValue> = {
		mode: details.mode,
		results: details.results.map(recordContent),
	};
	if (details.error !== undefined) content.error = details.error;
	if (details.agentScope !== undefined) content.agentScope = details.agentScope;
	if (details.projectAgentsDir !== undefined) content.projectAgentsDir = details.projectAgentsDir;
	if (details.readOnly !== undefined) content.readOnly = details.readOnly;
	if (details.total !== undefined) content.total = details.total;
	if (details.steps !== undefined) content.steps = details.steps.map(stepContent);
	if (details.budget !== undefined) content.budget = budgetContent(details.budget);
	return content;
}
