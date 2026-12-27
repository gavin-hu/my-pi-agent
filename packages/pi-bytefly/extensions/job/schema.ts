/**
 * Parameter schema and validation for the `job` tool.
 *
 * Validation is pure and runs before any side effect, so a programmatic caller
 * such as `codemode`, which bypasses the TypeBox schema, cannot start a process
 * with missing arguments. Failures throw a model-readable `Error`.
 */

import { Type, type Static } from "typebox";
import { optionalString } from "@gavin-hu/pi-bytefly/lib/base/value.ts";
import { StringEnum } from "@gavin-hu/pi-bytefly/lib/host/tool-schema.ts";
import { JOB_ACTIONS, KILL_SIGNALS, type JobAction, type KillSignal } from "./types.ts";
import { DEFAULT_WAIT_MS, MAX_WAIT_MS } from "./waiters.ts";
import { overLimit } from "@gavin-hu/pi-bytefly/lib/base/copy.ts";
import { strayField } from "@gavin-hu/pi-bytefly/lib/host/stray-fields.ts";

/** Longest accepted command string. */
export const MAX_COMMAND = 4000;
/** Longest accepted label. */
export const MAX_LABEL = 120;
/** Longest accepted `send.input`, in characters. */
export const MAX_STDIN = 8192;
/** Bounds for `logs.lines`. */
const MIN_LOG_LINES = 1;
const MAX_LOG_LINES = 2000;
/** Bounds for `wait.timeoutMs`; a longer block is capped, not refused. */
const MIN_WAIT_MS = 0;
/** Bounds for `start.timeoutMs` (how long a job may run before it is killed). */
const MIN_JOB_TIMEOUT_MS = 1;
const MAX_JOB_TIMEOUT_MS = 24 * 60 * 60 * 1000;

export const JobParams = Type.Object({
	action: StringEnum(JOB_ACTIONS, {
		description:
			"`start` begins a job; `list` and `clear` act on all, the rest by `id`. Each action's fields are in their own descriptions.",
	}),
	command: Type.Optional(
		Type.String({
			maxLength: MAX_COMMAND,
			description: "`start`: required. Shell command to run in the background.",
		}),
	),
	cwd: Type.Optional(Type.String({ description: "`start`: working directory; defaults to the session cwd." })),
	label: Type.Optional(
		Type.String({ maxLength: MAX_LABEL, description: "`start`: short display label; defaults to the command." }),
	),
	wake: Type.Optional(
		Type.Boolean({ description: "`start`: wake the agent with one triggered turn when the job finishes." }),
	),
	detached: Type.Optional(Type.Boolean({ description: "`start`: leave the job running when the session ends." })),
	stdin: Type.Optional(
		Type.Boolean({
			description: "Give the job a stdin pipe so `send` can write to it (for `start`); not with `detached`.",
		}),
	),
	id: Type.Optional(
		Type.String({ description: "`status`/`logs`/`send`/`kill`/`wait` (required), or `clear`: job id, e.g. `j1`." }),
	),
	lines: Type.Optional(
		Type.Integer({ minimum: MIN_LOG_LINES, maximum: MAX_LOG_LINES, description: "`logs`: log lines to return." }),
	),
	input: Type.Optional(
		Type.String({
			maxLength: MAX_STDIN,
			description: "Text to write to a running job's stdin (for `send`); `send` needs this or `eof: true`.",
		}),
	),
	newline: Type.Optional(Type.Boolean({ description: "Append a newline to `input` (for `send`; default true)." })),
	eof: Type.Optional(Type.Boolean({ description: "End the job's stdin after writing, so it sees EOF (for `send`)." })),
	signal: Type.Optional(StringEnum(KILL_SIGNALS, { description: "Signal for `kill`; defaults to SIGTERM." })),
	timeoutMs: Type.Optional(
		Type.Integer({
			minimum: 0,
			maximum: MAX_JOB_TIMEOUT_MS,
			description:
				`For \`wait\`, blocks at most ${MAX_WAIT_MS} ms (default ${DEFAULT_WAIT_MS} ms) — a longer value is capped. ` +
				`For \`start\`, kill the job after this many ms (minimum ${MIN_JOB_TIMEOUT_MS}).`,
		}),
	),
	all: Type.Optional(
		Type.Boolean({
			description:
				"With `clear`, act on every session's finished jobs, not just this session's; a running job is still refused, so kill it first.",
		}),
	),
});

export type JobArgs = Static<typeof JobParams>;

/**
 * The fields each action reads.
 *
 * The parameters are one flat object, so every field is published to every action at once and
 * only this table stops one reaching an action that would drop it — `list` with a `command`, or
 * `start` with an `id` that no job has. `lib/stray-fields.ts` words the refusal; `tools.ts` builds
 * it once the action is known, and `action-fields.test.ts` holds the table in both directions.
 */
export const JOB_FIELDS: Record<JobAction, readonly string[]> = {
	start: ["command", "cwd", "label", "wake", "detached", "stdin", "timeoutMs"],
	list: [],
	status: ["id"],
	logs: ["id", "lines"],
	send: ["id", "input", "newline", "eof"],
	kill: ["id", "signal"],
	wait: ["id", "timeoutMs"],
	clear: ["id", "all"],
};

/**
 * A validated call: the action plus exactly the fields that action uses.
 *
 * A discriminated union so callers narrow on `action` and never need a
 * non-null assertion for the required fields of a branch.
 */
export type JobCall =
	| {
			action: "start";
			command: string;
			cwd?: string;
			label?: string;
			wake?: boolean;
			detached?: boolean;
			stdin?: boolean;
			timeoutMs?: number;
	  }
	| { action: "list" }
	| { action: "status"; id: string }
	| { action: "logs"; id: string; lines?: number }
	| { action: "send"; id: string; input?: string; newline?: boolean; eof?: boolean }
	| { action: "kill"; id: string; signal?: KillSignal }
	| { action: "wait"; id: string; timeoutMs?: number }
	| { action: "clear"; id?: string; all?: boolean };

/** Validate and normalize a raw `job` call. Throws before any side effect. */
export function normalizeCall(raw: unknown): JobCall {
	const args = (raw ?? {}) as JobArgs;
	const action = typeof args.action === "string" ? (args.action as JobAction) : undefined;
	if (!action || !(JOB_ACTIONS as readonly string[]).includes(action)) {
		throw new Error(`action must be one of ${JOB_ACTIONS.join(", ")}.`);
	}
	// Before the branch reads anything: a field this action never reads would otherwise be dropped in
	// silence, and `execute` already turns a throw here into the call's refusal. It cannot defer like
	// the other three, because this dispatch is synchronous: an `await` before `wait` registers its
	// timer would move that registration past `jest.advanceTimersByTime` in the tool's own cases.
	const stray = strayField(action, args, JOB_FIELDS);
	if (stray !== undefined) throw new Error(stray);

	const id = optionalString(args.id);
	const requireId = (): string => {
		if (!id) throw new Error(`"${action}" requires an id (e.g. "j1").`);
		return id;
	};

	switch (action) {
		case "start": {
			const command = typeof args.command === "string" ? args.command.trim() : "";
			if (!command) throw new Error('"start" requires a command.');
			if (command.length > MAX_COMMAND) throw new Error(overLimit("command", command.length, MAX_COMMAND));
			const label = optionalString(args.label);
			if (label && label.length > MAX_LABEL) throw new Error(overLimit("label", label.length, MAX_LABEL));
			if (args.stdin === true && args.detached === true) {
				throw new Error('"start" accepts `stdin: true` or `detached: true`, not both.');
			}
			const cwd = optionalString(args.cwd);
			const timeoutMs = typeof args.timeoutMs === "number" ? Math.round(args.timeoutMs) : undefined;
			if (timeoutMs !== undefined && (timeoutMs < MIN_JOB_TIMEOUT_MS || timeoutMs > MAX_JOB_TIMEOUT_MS)) {
				throw new Error(`timeoutMs must be between ${MIN_JOB_TIMEOUT_MS} and ${MAX_JOB_TIMEOUT_MS} for start.`);
			}
			return {
				action: "start",
				command,
				...(label ? { label } : {}),
				...(cwd ? { cwd } : {}),
				...(typeof args.wake === "boolean" ? { wake: args.wake } : {}),
				...(typeof args.detached === "boolean" ? { detached: args.detached } : {}),
				...(typeof args.stdin === "boolean" ? { stdin: args.stdin } : {}),
				...(timeoutMs !== undefined ? { timeoutMs } : {}),
			};
		}
		case "list":
			return { action: "list" };
		case "status":
			return { action: "status", id: requireId() };
		case "logs": {
			const lines = typeof args.lines === "number" ? Math.round(args.lines) : undefined;
			if (lines !== undefined && (lines < MIN_LOG_LINES || lines > MAX_LOG_LINES)) {
				throw new Error(`lines must be between ${MIN_LOG_LINES} and ${MAX_LOG_LINES}.`);
			}
			return { action: "logs", id: requireId(), ...(lines !== undefined ? { lines } : {}) };
		}
		case "send": {
			const jobId = requireId();
			if (args.input !== undefined && typeof args.input !== "string") {
				throw new Error('"send" input must be a string.');
			}
			const input = typeof args.input === "string" ? args.input : undefined;
			if (input !== undefined && input.length > MAX_STDIN) {
				throw new Error(overLimit("input", input.length, MAX_STDIN));
			}
			const eof = args.eof === true;
			if (!input && !eof) throw new Error('"send" requires `input` or `eof: true`.');
			return {
				action: "send",
				id: jobId,
				...(input ? { input } : {}),
				...(typeof args.newline === "boolean" ? { newline: args.newline } : {}),
				...(eof ? { eof } : {}),
			};
		}
		case "kill": {
			const signal = args.signal;
			if (signal !== undefined && !(KILL_SIGNALS as readonly string[]).includes(signal)) {
				throw new Error(`signal must be one of ${KILL_SIGNALS.join(", ")}.`);
			}
			return { action: "kill", id: requireId(), ...(signal !== undefined ? { signal } : {}) };
		}
		case "wait": {
			const timeoutMs = typeof args.timeoutMs === "number" ? Math.round(args.timeoutMs) : undefined;
			if (timeoutMs !== undefined && (timeoutMs < MIN_WAIT_MS || timeoutMs > MAX_JOB_TIMEOUT_MS)) {
				throw new Error(`timeoutMs must be between ${MIN_WAIT_MS} and ${MAX_JOB_TIMEOUT_MS} for wait.`);
			}
			return { action: "wait", id: requireId(), ...(timeoutMs !== undefined ? { timeoutMs } : {}) };
		}
		case "clear":
			return {
				action: "clear",
				...(id ? { id } : {}),
				...(typeof args.all === "boolean" ? { all: args.all } : {}),
			};
	}
}
