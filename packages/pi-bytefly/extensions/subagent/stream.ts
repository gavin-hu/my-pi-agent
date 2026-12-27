/**
 * Pure helpers for turning the subagent's JSON event stream into a result.
 *
 * Pi emits one JSON object per line in `--mode json`. This module is kept free
 * of process/IO code so it can be unit-tested by feeding lines directly.
 */

import type { Message } from "@earendil-works/pi-ai";
import { asNumber, asRecord } from "@gavin-hu/pi-bytefly/lib/base/value.ts";
import { USAGE_COUNTERS, type UsageCounts, zeroUsage } from "@gavin-hu/pi-bytefly/lib/host/usage.ts";
import {
	RECORD_ITEM_TEXT_CAP,
	RECORD_ITEMS_BUDGET,
	RECORD_OUTPUT_CAP,
	RECORD_STDERR_CAP,
	RECORD_TASK_CAP,
} from "./schema.ts";
import type { RecordItem, RunRecord, SingleResult, UsageStats } from "./types.ts";

/** A zeroed usage accumulator. */
export function emptyUsage(): UsageStats {
	return { ...zeroUsage(), contextTokens: 0, turns: 0 };
}

/** A fresh result for one subagent run; `exitCode: -1` marks it still running. */
export function createResult(agent: string, task: string, extra: Partial<SingleResult> = {}): SingleResult {
	return { agent, agentSource: "unknown", task, exitCode: -1, messages: [], stderr: "", usage: emptyUsage(), ...extra };
}

/** Parse one stdout line; returns undefined for blank or malformed lines. */
export function parseJsonLine(line: string): Record<string, unknown> | undefined {
	if (!line.trim()) return undefined;
	try {
		const parsed: unknown = JSON.parse(line);
		return parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : undefined;
	} catch {
		return undefined;
	}
}

/**
 * The counters and context size one assistant message reported.
 *
 * The payload is a child process's JSON, so every number is read defensively: a
 * string, `NaN`, or a missing field contributes nothing instead of concatenating
 * into the accumulator or publishing a bogus recorded cost. `contextTokens` is
 * the message's `totalTokens`, the occupancy of the child's window at that turn.
 */
function readUsage(raw: unknown): { counters: UsageCounts; contextTokens?: number } {
	const usage = asRecord(raw);
	const counters = zeroUsage();
	for (const counter of USAGE_COUNTERS) counters[counter] = asNumber(usage?.[counter]) ?? 0;
	// The wire nests the dollar amount one level down, as `{ total }`.
	counters.cost = asNumber(asRecord(usage?.cost)?.total) ?? 0;
	return { counters, contextTokens: asNumber(usage?.totalTokens) };
}

/**
 * Fold one parsed event into `result`.
 *
 * Returns true when the result changed, which the runner uses to emit an
 * update only when there is something new. `message_end` is authoritative: it carries the assistant
 * message (and therefore usage, model, and stop reason) plus tool-result
 * messages. `tool_execution_end` only contributes a failure count.
 */
export function applyEvent(result: SingleResult, event: unknown): boolean {
	if (!event || typeof event !== "object") return false;
	const record = event as Record<string, unknown>;

	if (record.type === "message_end" && record.message) {
		const message = record.message as Message;
		result.messages.push(message);

		if (message.role === "assistant") {
			const assistant = message as Message & {
				provider?: string;
				model?: string;
				stopReason?: string;
				errorMessage?: string;
				usage?: unknown;
			};
			result.usage.turns++;
			const reported = readUsage(assistant.usage);
			for (const counter of USAGE_COUNTERS) result.usage[counter] += reported.counters[counter];
			if (reported.contextTokens !== undefined) result.usage.contextTokens = reported.contextTokens;
			if (!result.provider && assistant.provider) result.provider = assistant.provider;
			if (!result.model && assistant.model) result.model = assistant.model;
			if (assistant.stopReason) result.stopReason = assistant.stopReason;
			if (assistant.errorMessage) result.errorMessage = assistant.errorMessage;
		}
		return true;
	}

	if (record.type === "tool_execution_end" && record.isError) {
		result.toolErrors = (result.toolErrors ?? 0) + 1;
		return true;
	}

	return false;
}

/** The last assistant text part, or `""`. */
export function getFinalOutput(messages: Message[]): string {
	for (let i = messages.length - 1; i >= 0; i--) {
		const message = messages[i];
		if (message.role !== "assistant") continue;
		for (const part of message.content) {
			if (part.type === "text") return part.text;
		}
	}
	return "";
}

/** True when the subprocess failed or the model ended in an error/abort. */
export function isFailedResult(result: Pick<SingleResult, "exitCode" | "stopReason">): boolean {
	return result.exitCode !== 0 || result.stopReason === "error" || result.stopReason === "aborted";
}

/** Model-facing text for a result: error detail when failed, otherwise final output. */
export function getResultOutput(result: SingleResult): string {
	if (isFailedResult(result)) {
		return result.errorMessage || result.stderr || getFinalOutput(result.messages) || "(no output)";
	}
	return getFinalOutput(result.messages) || "(no output)";
}

/**
 * Truncate to at most `cap` UTF-8 bytes, appending a notice with the omitted count.
 *
 * `keep: "tail"` retains the end instead of the start, for a stream whose last lines are the
 * ones worth keeping; the notice still rides at the end of the string.
 */
export function truncateOutput(text: string, cap: number, keep: "head" | "tail" = "head"): string {
	// Cut in bytes, once: trimming a string until its byte length fits re-measures the whole
	// string per character, which is quadratic and blocks the host for seconds on a CJK output.
	const bytes = Buffer.from(text, "utf8");
	if (bytes.length <= cap) return text;

	let start = 0;
	let end = cap;
	if (keep === "tail") {
		start = bytes.length - cap;
		// Never split a UTF-8 sequence: step forward over continuation bytes (`10xxxxxx`).
		while (start < bytes.length && (bytes[start] & 0xc0) === 0x80) start += 1;
		end = bytes.length;
	} else {
		// Never split a UTF-8 sequence: step back over continuation bytes (`10xxxxxx`) so the
		// decoded head is whole characters and does not end in a replacement mark.
		while (end > 0 && (bytes[end] & 0xc0) === 0x80) end -= 1;
	}
	const truncated = bytes.subarray(start, end).toString("utf8");
	const omitted = bytes.length - (end - start);
	return `${truncated}\n\n[Output truncated: ${omitted} bytes omitted. Full output preserved in tool details.]`;
}

/** The two assistant part kinds the transcript draws, each text clipped to its per-item cap. */
function recordItems(messages: Message[]): RecordItem[] {
	const items: RecordItem[] = [];
	for (const message of messages) {
		if (message.role !== "assistant") continue;
		for (const part of message.content) {
			if (part.type === "text") items.push({ type: "text", text: truncateOutput(part.text, RECORD_ITEM_TEXT_CAP) });
			else if (part.type === "toolCall") items.push({ type: "toolCall", name: part.name, args: part.arguments });
		}
	}
	return items;
}

/** The bytes one item spends from the record budget, as the session file will hold it. */
function itemBytes(item: RecordItem): number {
	return Buffer.byteLength(JSON.stringify(item), "utf8");
}

/**
 * Project one live result into the bounded record the tool details persist.
 *
 * Items are kept from the tail, because the collapsed view shows the tail and that is the
 * part a reader would otherwise miss; the dropped head is counted, not silently dropped.
 * Every other field takes its bound from `schema.ts`, so the record's size is a property of
 * the constants rather than of what the child did.
 */
export function toRecord(result: SingleResult): RunRecord {
	const items = recordItems(result.messages);
	let omittedItems = items.length;
	let used = 0;
	while (omittedItems > 0) {
		const bytes = itemBytes(items[omittedItems - 1]);
		if (used + bytes > RECORD_ITEMS_BUDGET) break;
		used += bytes;
		omittedItems--;
	}
	return {
		agent: result.agent,
		agentSource: result.agentSource,
		task: truncateOutput(result.task, RECORD_TASK_CAP),
		cwd: result.cwd === undefined ? undefined : truncateOutput(result.cwd, RECORD_TASK_CAP),
		taskTemplate: result.taskTemplate === undefined ? undefined : truncateOutput(result.taskTemplate, RECORD_TASK_CAP),
		step: result.step,
		exitCode: result.exitCode,
		stopReason: result.stopReason,
		errorMessage: result.errorMessage,
		items: items.slice(omittedItems),
		omittedItems,
		finalOutput: truncateOutput(getFinalOutput(result.messages), RECORD_OUTPUT_CAP),
		stderrExcerpt: truncateOutput(result.stderr, RECORD_STDERR_CAP, "tail"),
		usage: result.usage,
		toolErrors: result.toolErrors,
		startedAt: result.startedAt,
		finishedAt: result.finishedAt,
		timedOut: result.timedOut,
		timeoutMs: result.timeoutMs,
		model: result.model,
		provider: result.provider,
		logPath: result.logPath,
		logTruncated: result.logTruncated,
	};
}

/** Run `fn` over `items` with at most `concurrency` in flight, preserving order. */
export async function mapWithConcurrencyLimit<TIn, TOut>(
	items: TIn[],
	concurrency: number,
	fn: (item: TIn, index: number) => Promise<TOut>,
): Promise<TOut[]> {
	if (items.length === 0) return [];
	const limit = Math.max(1, Math.min(concurrency, items.length));
	const results: TOut[] = new Array(items.length);
	let nextIndex = 0;

	const worker = async () => {
		while (true) {
			const current = nextIndex++;
			if (current >= items.length) return;
			results[current] = await fn(items[current], current);
		}
	};

	await Promise.all(Array.from({ length: limit }, () => worker()));
	return results;
}
