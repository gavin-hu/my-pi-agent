/**
 * Structured output for the `watch` tool.
 *
 * `structuredContent` mirrors `details` for codemode callers: watcher records, the matched or raw
 * line tail, and the action's own facts.
 */

import type { JsonValue } from "@earendil-works/pi-ai";
import { Type } from "typebox";
import { StringEnum } from "@gavin-hu/pi-bytefly/lib/host/tool-schema.ts";
import { WATCH_ACTIONS, WATCH_STATUSES, type WatchDetails, type WatchRecord, type WatchSource } from "./types.ts";

const WatchSourceResult = Type.Object({
	kind: StringEnum(["file", "command"] as const),
	path: Type.Optional(Type.String()),
	command: Type.Optional(Type.String()),
	cwd: Type.Optional(Type.String()),
});

const WatchRecordResult = Type.Object({
	id: Type.String(),
	label: Type.String(),
	source: WatchSourceResult,
	pattern: Type.String(),
	exclude: Type.Array(Type.String()),
	caseSensitive: Type.Boolean(),
	wake: Type.Boolean(),
	fromStart: Type.Boolean(),
	status: StringEnum(WATCH_STATUSES),
	startedAt: Type.Integer(),
	endedAt: Type.Optional(Type.Integer()),
	error: Type.Optional(Type.String()),
	linesRead: Type.Integer(),
	matchCount: Type.Integer(),
	lastMatchAt: Type.Optional(Type.Integer()),
	pid: Type.Optional(Type.Integer()),
	exitCode: Type.Optional(Type.Union([Type.Integer(), Type.Null()])),
	signal: Type.Optional(Type.Union([Type.String(), Type.Null()])),
});

/** Structured result returned as `structuredContent`, mirroring `details`. */
export const WatchToolResult = Type.Object({
	action: StringEnum(WATCH_ACTIONS),
	watch: Type.Optional(WatchRecordResult),
	watches: Type.Optional(Type.Array(WatchRecordResult)),
	matches: Type.Optional(Type.String()),
	logs: Type.Optional(Type.String()),
	truncated: Type.Optional(Type.Boolean()),
	stopped: Type.Optional(Type.Boolean()),
	cleared: Type.Optional(Type.Integer()),
	error: Type.Optional(Type.String()),
});

function sourceContent(source: WatchSource): Record<string, JsonValue> {
	const content: Record<string, JsonValue> = { kind: source.kind };
	if (source.path !== undefined) content.path = source.path;
	if (source.command !== undefined) content.command = source.command;
	if (source.cwd !== undefined) content.cwd = source.cwd;
	return content;
}

function recordContent(watch: WatchRecord): Record<string, JsonValue> {
	const content: Record<string, JsonValue> = {
		id: watch.id,
		label: watch.label,
		source: sourceContent(watch.source),
		pattern: watch.pattern,
		exclude: watch.exclude,
		caseSensitive: watch.caseSensitive,
		wake: watch.wake,
		fromStart: watch.fromStart,
		status: watch.status,
		startedAt: watch.startedAt,
		linesRead: watch.linesRead,
		matchCount: watch.matchCount,
	};
	if (watch.endedAt !== undefined) content.endedAt = watch.endedAt;
	if (watch.error !== undefined) content.error = watch.error;
	if (watch.lastMatchAt !== undefined) content.lastMatchAt = watch.lastMatchAt;
	if (watch.pid !== undefined) content.pid = watch.pid;
	if (watch.exitCode !== undefined) content.exitCode = watch.exitCode;
	if (watch.signal !== undefined) content.signal = watch.signal;
	return content;
}

/** JSON-safe mirror of the details for `structuredContent`. */
export function toWatchStructured(details: WatchDetails): Record<string, JsonValue> {
	const content: Record<string, JsonValue> = { action: details.action };
	if (details.watch !== undefined) content.watch = recordContent(details.watch);
	if (details.watches !== undefined) content.watches = details.watches.map(recordContent);
	if (details.matches !== undefined) content.matches = details.matches;
	if (details.logs !== undefined) content.logs = details.logs;
	if (details.truncated !== undefined) content.truncated = details.truncated;
	if (details.stopped !== undefined) content.stopped = details.stopped;
	if (details.cleared !== undefined) content.cleared = details.cleared;
	if (details.error !== undefined) content.error = details.error;
	return content;
}
