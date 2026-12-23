/**
 * Structured output for the `worktree` tool.
 *
 * `structuredContent` mirrors `details` for codemode callers, including the cancelled answer an
 * `enter` or `exit` returns when the person declines the confirmation.
 */

import type { JsonValue } from "@earendil-works/pi-ai";
import { Type } from "typebox";
import { StringEnum } from "@gavin-hu/pi-bytefly/lib/host/tool-schema.ts";
import type { Handoff } from "./handoff.ts";
import type { WorktreeState } from "./state.ts";
import type { WorktreeAction, WorktreeActive, WorktreeDetails, WorktreeRow } from "./tools.ts";

const WorktreeStateResult = Type.Object({
	active: Type.Boolean(),
	name: Type.Optional(Type.String()),
	path: Type.String(),
	branch: Type.Optional(Type.String()),
	repoRoot: Type.String(),
	baseRef: Type.String(),
	baseCommit: Type.Optional(Type.String()),
	baseRefMode: StringEnum(["fresh", "head"] as const),
	createdByUs: Type.Boolean(),
	borrowed: Type.Optional(Type.Boolean()),
	lockReason: Type.Optional(Type.String()),
});

const HandoffResult = Type.Object({
	branch: Type.Union([Type.String(), Type.Null()]),
	base: Type.Union([Type.String(), Type.Null()]),
	ref: Type.Optional(Type.String()),
	ahead: Type.Optional(Type.Integer()),
	commits: Type.Optional(Type.Integer()),
	merged: Type.Boolean(),
});

const WorktreeActiveResult = Type.Object({
	path: Type.String(),
	branch: Type.Union([Type.String(), Type.Null()]),
	borrowed: Type.Boolean(),
});

const WorktreeRowResult = Type.Object({
	name: Type.String(),
	path: Type.String(),
	branch: Type.Union([Type.String(), Type.Null()]),
	marks: Type.Array(Type.String()),
});

/** Structured result returned as `structuredContent`, mirroring `details`. */
export const WorktreeResult = Type.Union([
	Type.Object({ action: StringEnum(["enter"] as const), state: WorktreeStateResult }),
	Type.Object({
		action: StringEnum(["exit"] as const),
		state: WorktreeStateResult,
		removed: Type.Optional(Type.Boolean()),
		handoff: Type.Optional(HandoffResult),
	}),
	Type.Object({
		action: StringEnum(["list"] as const),
		active: Type.Union([WorktreeActiveResult, Type.Null()]),
		inactiveOverrides: Type.Array(Type.String()),
		managed: Type.Array(WorktreeRowResult),
	}),
	Type.Object({
		action: StringEnum(["prune"] as const),
		removed: Type.Array(Type.String()),
		kept: Type.Array(Type.String()),
	}),
	Type.Object({ cancelled: Type.Boolean() }),
	Type.Object({
		action: StringEnum(["enter", "exit", "list", "prune", "unknown"] as const),
		error: Type.String(),
	}),
]);

/** A cancelled enter or exit: the person declined and nothing changed. */
export interface WorktreeCancelledDetails {
	cancelled: true;
}

/** A refused or failed call: the verb stays published, and nothing changed. */
export interface WorktreeFailureDetails {
	action: WorktreeAction | "unknown";
	error: string;
}

function stateContent(state: WorktreeState): Record<string, JsonValue> {
	const content: Record<string, JsonValue> = {
		active: state.active,
		path: state.path,
		repoRoot: state.repoRoot,
		baseRef: state.baseRef,
		baseRefMode: state.baseRefMode,
		createdByUs: state.createdByUs,
	};
	if (state.name !== undefined) content.name = state.name;
	if (state.branch !== undefined) content.branch = state.branch;
	if (state.baseCommit !== undefined) content.baseCommit = state.baseCommit;
	if (state.borrowed !== undefined) content.borrowed = state.borrowed;
	if (state.lockReason !== undefined) content.lockReason = state.lockReason;
	return content;
}

function handoffContent(handoff: Handoff): Record<string, JsonValue> {
	const content: Record<string, JsonValue> = {
		branch: handoff.branch,
		base: handoff.base,
		merged: handoff.merged,
	};
	if (handoff.ref !== undefined) content.ref = handoff.ref;
	if (handoff.ahead !== undefined) content.ahead = handoff.ahead;
	if (handoff.commits !== undefined) content.commits = handoff.commits;
	return content;
}

function activeContent(active: WorktreeActive): Record<string, JsonValue> {
	return { path: active.path, branch: active.branch, borrowed: active.borrowed };
}

function rowContent(row: WorktreeRow): Record<string, JsonValue> {
	return { name: row.name, path: row.path, branch: row.branch, marks: row.marks };
}

/** JSON-safe mirror of the details for `structuredContent`. */
export function toWorktreeStructured(
	details: WorktreeDetails | WorktreeCancelledDetails | WorktreeFailureDetails,
): Record<string, JsonValue> {
	if ("cancelled" in details) return { cancelled: true };
	if ("error" in details) return { action: details.action, error: details.error };
	switch (details.action) {
		case "enter":
			return { action: "enter", state: stateContent(details.state) };
		case "exit": {
			const content: Record<string, JsonValue> = {
				action: "exit",
				state: stateContent(details.state),
			};
			if (details.removed !== undefined) content.removed = details.removed;
			if (details.handoff !== undefined) content.handoff = handoffContent(details.handoff);
			return content;
		}
		case "list":
			return {
				action: "list",
				active: details.active === null ? null : activeContent(details.active),
				inactiveOverrides: details.inactiveOverrides,
				managed: details.managed.map(rowContent),
			};
		case "prune":
			return { action: "prune", removed: details.removed, kept: details.kept };
	}
}
