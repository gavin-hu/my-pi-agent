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

/** The two shapes a call may request: one run, or a declared graph. */
export type SubagentMode = "single" | "workflow";

/**
 * What a stored result may say its mode was, which is more than a call may now ask for.
 *
 * `parallel` and `chain` are the two shapes #1695 deleted: a result recorded before it
 * carries one of those words and no `steps`, and `/resume` replays that record through the
 * view that still knows how to draw it. Nothing writes them again — a new call reaching for
 * either is refused — so they are read here and only here.
 */
export type RecordedMode = SubagentMode | "parallel" | "chain";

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
	/** The step's own task before `{previous}`/`{id.field}`/`{item}` substitution; display only. */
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
	/** 1-based position of the step that dispatched this run. */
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

/** How a step runs: one process, or one process per item of what it reads. */
export type StepKind = "run" | "fanout";

/**
 * Where a step stands, in the drawing's words.
 *
 * `ran` and `expanded` own a process. `skipped` and `not-reached` own none, and they are different
 * facts — a predicate said no, versus an upstream failure that meant the step was never asked.
 * They differ by word rather than by mark, because a mark is reserved for a process.
 */
export type StepState = "ran" | "skipped" | "not-reached" | "expanded";

/**
 * One row of a workflow's drawing: the graph, beside the records it names.
 *
 * A step never copies a record. `record` and `children` are indices into
 * `SubagentDetails.results`, so a duration, an error or a token count is read once, at draw time —
 * which is what keeps "one process = one publish = one record" true as a type rather than a habit:
 * a row with no `record` has no verdict to draw, and that is exactly what a group header, a
 * predicate row and a contract row are.
 */
export interface StepView {
	/** The step's own name, which a `from`, a `feeds:` row and a `waits on` all quote. */
	id: string;
	agent: string;
	kind: StepKind;
	state: StepState;
	/** The fields of the upstream output this step read, for the expanded `feeds:` row. */
	reads?: string[];
	/** The steps this one waits on, in the order the graph declares them. */
	from?: string[];
	/** Index into `results` of the process this step owns, when it owns one. */
	record?: number;
	/** A fan-out's runs, as indices into `results`, in dispatch order — never flattened. */
	children?: number[];
	/** The predicate that said no, with the value it read, so `skipped` explains itself. */
	reason?: { field: string; value: unknown };
	/** A fan-out's own tally, for the one row it draws in place of its children. */
	verdict?: { done: number; failed: number; total: number };
}

/** What a call was allowed to spend, when it declared a cap: one fact on the block's last row. */
export interface WorkflowBudget {
	runs?: { used: number; cap: number };
	input?: { used: number; cap: number };
}

/** Structured result carried on the `subagent` tool result for rendering. */
export interface SubagentDetails {
	mode: RecordedMode;
	results: RunRecord[];
	/** The sentence a rejected call answers with; absent on a successful result. */
	error?: string;
	/** External agent directories consulted in this call. */
	agentScope?: AgentScope;
	/** Nearest project agents directory, when one was found. */
	projectAgentsDir?: string | null;
	/** Whether the run forced a read-only tool set (plan mode). */
	readOnly?: boolean;
	/**
	 * Total steps requested, which can exceed `results.length` when a step is skipped, a
	 * guard says no, or a budget stops the graph. Defaults to `results.length` when absent.
	 */
	total?: number;
	/**
	 * A `steps` call's drawing, one entry per row, each naming the records it owns by index
	 * into `results`. Absent for a single run — and for a result recorded before #1695, which
	 * the multi view draws instead, one row per run.
	 */
	steps?: StepView[];
	/** The cap the call declared, if it declared one; a budget nobody declared draws no fact. */
	budget?: WorkflowBudget;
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
