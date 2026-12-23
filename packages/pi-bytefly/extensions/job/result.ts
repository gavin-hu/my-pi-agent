/**
 * Structured output for the `job` tool.
 *
 * `structuredContent` mirrors `details` for codemode callers: the job records a call answered,
 * the log tail and wait facts, and an error when a rejected call carried one.
 */

import type { JsonValue } from "@earendil-works/pi-ai";
import { Type } from "typebox";
import { StringEnum } from "@gavin-hu/pi-bytefly/lib/host/tool-schema.ts";
import { JOB_ACTIONS, JOB_STATUSES, KILL_SIGNALS, type JobDetails, type JobRecord } from "./types.ts";

const JobRecordResult = Type.Object({
	id: Type.String(),
	label: Type.String(),
	command: Type.String(),
	cwd: Type.String(),
	pid: Type.Union([Type.Integer(), Type.Null()]),
	status: StringEnum(JOB_STATUSES),
	exitCode: Type.Union([Type.Integer(), Type.Null()]),
	signal: Type.Union([Type.String(), Type.Null()]),
	startedAt: Type.Integer(),
	finishedAt: Type.Union([Type.Integer(), Type.Null()]),
	logPath: Type.String(),
	droppedBytes: Type.Integer(),
	detached: Type.Boolean(),
	wake: Type.Boolean(),
	stdin: Type.Boolean(),
	sessionId: Type.String(),
	seen: Type.Boolean(),
	held: Type.Boolean(),
	lastLine: Type.String(),
	statusPath: Type.Union([Type.String(), Type.Null()]),
	startToken: Type.Union([Type.String(), Type.Null()]),
});

const WaitCapResult = Type.Object({
	askedMs: Type.Integer(),
	usedMs: Type.Integer(),
});

/** Structured result returned as `structuredContent`, mirroring `details`. */
export const JobToolResult = Type.Object({
	action: StringEnum(JOB_ACTIONS),
	jobs: Type.Optional(Type.Array(JobRecordResult)),
	job: Type.Optional(JobRecordResult),
	logs: Type.Optional(Type.String()),
	truncated: Type.Optional(Type.Boolean()),
	cleared: Type.Optional(Type.Integer()),
	signalled: Type.Optional(Type.Boolean()),
	signal: Type.Optional(StringEnum(KILL_SIGNALS)),
	sent: Type.Optional(Type.Integer()),
	stdinClosed: Type.Optional(Type.Boolean()),
	timedOut: Type.Optional(Type.Boolean()),
	cancelled: Type.Optional(Type.Boolean()),
	capped: Type.Optional(WaitCapResult),
	sessionId: Type.Optional(Type.String()),
	error: Type.Optional(Type.String()),
});

function recordContent(job: JobRecord): Record<string, JsonValue> {
	return {
		id: job.id,
		label: job.label,
		command: job.command,
		cwd: job.cwd,
		pid: job.pid,
		status: job.status,
		exitCode: job.exitCode,
		signal: job.signal,
		startedAt: job.startedAt,
		finishedAt: job.finishedAt,
		logPath: job.logPath,
		droppedBytes: job.droppedBytes,
		detached: job.detached,
		wake: job.wake,
		stdin: job.stdin,
		sessionId: job.sessionId,
		seen: job.seen,
		held: job.held,
		lastLine: job.lastLine,
		statusPath: job.statusPath,
		startToken: job.startToken,
	};
}

/** JSON-safe mirror of the details for `structuredContent`. */
export function toJobStructured(details: JobDetails): Record<string, JsonValue> {
	const content: Record<string, JsonValue> = { action: details.action };
	if (details.jobs !== undefined) content.jobs = details.jobs.map(recordContent);
	if (details.job !== undefined) content.job = recordContent(details.job);
	if (details.logs !== undefined) content.logs = details.logs;
	if (details.truncated !== undefined) content.truncated = details.truncated;
	if (details.cleared !== undefined) content.cleared = details.cleared;
	if (details.signalled !== undefined) content.signalled = details.signalled;
	if (details.signal !== undefined) content.signal = details.signal;
	if (details.sent !== undefined) content.sent = details.sent;
	if (details.stdinClosed !== undefined) content.stdinClosed = details.stdinClosed;
	if (details.timedOut !== undefined) content.timedOut = details.timedOut;
	if (details.cancelled !== undefined) content.cancelled = details.cancelled;
	if (details.capped !== undefined) {
		content.capped = { askedMs: details.capped.askedMs, usedMs: details.capped.usedMs };
	}
	if (details.sessionId !== undefined) content.sessionId = details.sessionId;
	if (details.error !== undefined) content.error = details.error;
	return content;
}
