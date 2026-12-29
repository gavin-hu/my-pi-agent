/**
 * The typed state one tool row shares between its call and result renderers.
 *
 * Pi creates one `state` object per tool row and hands it to both renderers; the base
 * components live there so the row can keep them while `lastComponent` points at this
 * frame instead. The pack's own facts sit in one namespaced, typed record rather than a
 * flat bag of prefix-named fields on the host object.
 */

import type { Component } from "@earendil-works/pi-tui";
import type { ListSummary, ShellOutcome, WriteOutcome } from "./outcome.ts";

/** The host components the base renderers reuse in place. */
export interface RowBase {
	call?: Component;
	result?: Component;
	/** The host call text before the pack appended a suffix, so a repaint cannot double it. */
	callText?: string;
}

/** The `edit` handoff: the host-call preview settles into the call frame's own body. */
export interface RowEdit {
	/** The diff an `edit` result carried, as the host wrote it. */
	diff?: string;
	/** The settled edit failure, folded in the block's body. */
	error?: string;
	/** The file that diff belongs to, so a frame drawn without args still names it. */
	path?: string;
}

/** One tool row's state. */
export interface RowState {
	base: RowBase;
	list?: ListSummary;
	shell?: ShellOutcome;
	write?: WriteOutcome;
	edit: RowEdit;
}

const ROW_STATE = Symbol("bytefly.tool-block.row-state");

function createRowState(): RowState {
	return { base: {}, edit: {} };
}

function isRowState(value: unknown): value is RowState {
	if (typeof value !== "object" || value === null || !("base" in value) || !("edit" in value)) return false;
	const candidate = value as { base?: unknown; edit?: unknown };
	return (
		typeof candidate.base === "object" &&
		candidate.base !== null &&
		typeof candidate.edit === "object" &&
		candidate.edit !== null
	);
}

/** The row's typed state, attached to Pi's shared state object once. */
export function rowStateOf(state: unknown): RowState {
	if (typeof state !== "object" || state === null) return createRowState();
	const host = state as Record<PropertyKey, unknown>;
	const existing = host[ROW_STATE];
	if (isRowState(existing)) return existing;
	const created = createRowState();
	host[ROW_STATE] = created;
	return created;
}
