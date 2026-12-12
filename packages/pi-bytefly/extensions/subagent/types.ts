/**
 * Shared types for the subagent extension.
 *
 * The runner is deliberately split from process spawning so its logic can be
 * unit-tested against an injected `SpawnFn` without launching a real `pi`.
 */

import type { ChildProcess, SpawnOptions } from "node:child_process";
import type { AgentToolResult, ThinkingLevel } from "@earendil-works/pi-agent-core";
import type { Message } from "@earendil-works/pi-ai";
import type { AgentScope, AgentSource } from "./agents.ts";

/** Exactly one of the three execution shapes may be requested per call. */
export type SubagentMode = "single" | "parallel" | "chain";

/** Token/cost counters accumulated from a subagent's assistant messages. */
export interface UsageStats {
	input: number;
	output: number;
	cacheRead: number;
	cacheWrite: number;
	cost: number;
	contextTokens: number;
	turns: number;
}

/** The fields a usage line reads from one result. */
export interface UsageSource {
	usage: UsageStats;
	model?: string;
	toolErrors?: number;
}

/** Everything captured from one subagent subprocess. */
export interface SingleResult {
	agent: string;
	/** Where the agent definition came from; `"unknown"` when it could not be resolved. */
	agentSource?: AgentSource | "unknown";
	task: string;
	/** The directory the child ran in, when the task named one of its own. */
	cwd?: string;
	/** Original chain step task, before `{previous}` substitution; display only. */
	taskTemplate?: string;
	/** Process exit code; `-1` means the subprocess is still running. */
	exitCode: number;
	messages: Message[];
	stderr: string;
	usage: UsageStats;
	/** Provider and model the child reported; published for the accounting event. */
	provider?: string;
	model?: string;
	stopReason?: string;
	errorMessage?: string;
	/** 1-based position when the subagent ran as a chain step. */
	step?: number;
	/** Count of tool executions that reported `isError`. */
	toolErrors?: number;
	/** Epoch ms when the subprocess started, for the elapsed-time label. */
	startedAt?: number;
	/** Epoch ms when the subprocess finished. */
	finishedAt?: number;
	/** Whether the run hit its wall-clock limit, which fails the run without aborting it. */
	timedOut?: boolean;
	/** The limit that applied to this run in ms; absent when it had none. */
	timeoutMs?: number;
	/** Path of the run's log, when a file was opened for its whole stream. */
	logPath?: string;
	/** Whether the log stopped at its cap, so the file is not the whole stream. */
	logTruncated?: boolean;
}

/** One assistant part as a record keeps it: the two kinds the transcript draws. */
export type RecordItem =
	| { type: "text"; text: string }
	| { type: "toolCall"; name: string; args: Record<string, unknown> };

/**
 * One finished run as `details` persists it: bounded in every field a child can grow.
 *
 * `SingleResult` stays the live accumulator — it carries the child's whole transcript and
 * stderr while the run is in flight — and `stream.ts`'s `toRecord` is the one projection
 * across into this type, at the moment the details are built.
 */
export interface RunRecord {
	agent: string;
	agentSource?: AgentSource | "unknown";
	task: string;
	/**
	 * The directory the child ran in, recorded only when it differs from the session's.
	 *
	 * Compared once, under the spawn that resolves it, so the record is a fact rather than a
	 * question a renderer would have to re-ask a session that may since have moved.
	 */
	cwd?: string;
	taskTemplate?: string;
	step?: number;
	exitCode: number;
	stopReason?: string;
	errorMessage?: string;
	/** Assistant text and tool calls, clipped and tail-kept against the record budgets. */
	items: RecordItem[];
	/** How many items the item budget dropped from the head of `items`. */
	omittedItems: number;
	finalOutput: string;
	/** The tail of the child's stderr, so a failure keeps the line that ended it. */
	stderrExcerpt: string;
	usage: UsageStats;
	toolErrors?: number;
	startedAt?: number;
	finishedAt?: number;
	timedOut?: boolean;
	timeoutMs?: number;
	model?: string;
	provider?: string;
	/** Path of the run's full stream, when a log was written. */
	logPath?: string;
	/** Whether the log stopped at its cap, so the file is not the whole stream. */
	logTruncated?: boolean;
}

/** Structured result carried on the `subagent` tool result for rendering. */
export interface SubagentDetails {
	mode: SubagentMode;
	results: RunRecord[];
	/** External agent directories consulted in this call. */
	agentScope?: AgentScope;
	/** Nearest project agents directory, when one was found. */
	projectAgentsDir?: string | null;
	/** Whether the run forced a read-only tool set (plan mode). */
	readOnly?: boolean;
	/**
	 * Total steps/tasks requested, which can exceed `results.length` when a chain
	 * stops early. Defaults to `results.length` when absent.
	 */
	total?: number;
}

/** Model/thinking configuration a subprocess inherits when the agent sets none. */
export interface DispatchDefaults {
	model?: string;
	thinkingLevel?: ThinkingLevel;
}

export type OnUpdateCallback = (partial: AgentToolResult<SubagentDetails>) => void;

/** A run's progress callback: the renderable projection plus the live value the mode folds. */
export type RunUpdateCallback = (partial: AgentToolResult<SubagentDetails>, result: SingleResult) => void;

/** Injectable process factory, defaulting to `node:child_process.spawn`. */
export type SpawnFn = (command: string, args: string[], options: SpawnOptions) => ChildProcess;
