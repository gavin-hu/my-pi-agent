/**
 * The one plan file this build reads, and the one reader that says so (pure).
 *
 * A plan is markdown that ends in a ledger, and this build reads one schema of each: a body it writes
 * and the `LEDGER_SCHEMA` machine half. Every caller asks here rather than testing for a fence itself,
 * because a second test for "which shape is this" is a second answer to a question a file answers once.
 *
 * Two older shapes are refused, by name and with the rewrite in the sentence: the schema-1 promise
 * block a v1 build opened with, and any ledger whose schema this build does not read. Neither is
 * migrated. A signature over an older schema cannot be made to mean the same thing over the current
 * section identities, so an older approval would be a claim nobody could check — the plan is written
 * again, and this reader says so on line 1.
 */

import { hasLedger, LEDGER_SCHEMA, type LedgerError, type PlanLedger, type PlanState, readLedger } from "./ledger.ts";

/** A file this build reads: one shape, whichever dialect it was written in. */
export type PlanFile = { body: string; ledger: PlanLedger };

/** Reading a file: the plan, or the line to fix. */
export type PlanFileRead = { ok: true; file: PlanFile } | { ok: false; error: LedgerError };

/** A file's state, and — for `unrecorded` — the line that says why. */
export interface PlanStateRead {
	state: PlanState;
	record?: { line: number; message: string };
	/** What the landing answered, when the record carries a close: the merge, and the claims it left open. */
	close?: { merge?: string; unproven: number };
}

/** The schema-1 promise block's opening fence: a `---` that is a file's first line. */
const BLOCK_OPEN = /^---\s*$/;

/** The refusal a schema-1 promise block earns, naming the one schema this build reads and writes. */
export const PROMISE_BLOCK_REFUSAL = `a schema-1 promise block is no longer read: this build reads schema ${LEDGER_SCHEMA}, so write the plan again with \`plan write\` — its sections are the document now`;

/** Whether a file opens with the schema-1 promise block's fence. */
export function opensPromiseBlock(content: string): boolean {
	return BLOCK_OPEN.test(content.split("\n")[0] ?? "");
}

/** A body with the blank lines that border it removed, so every caller gets one shape. */
function trimBody(text: string): string {
	return text.replace(/^\n+/, "").replace(/\s+$/, "");
}

/** The body of a ledger file: every line above the frame's opener, trimmed like any body. */
function bodyBefore(content: string, marker: number): string {
	return trimBody(content.split("\n").slice(0, marker).join("\n"));
}

/**
 * A plan file as this build reads it.
 *
 * The fence is asked first, so the refusal a v1 file earns is the one that names what to do about it,
 * rather than "this file is neither" from a reader that only knows the shape it writes.
 */
export function readPlanFile(content: string): PlanFileRead {
	if (opensPromiseBlock(content)) {
		return {
			ok: false,
			error: {
				line: 1,
				message: PROMISE_BLOCK_REFUSAL,
			},
		};
	}
	if (hasLedger(content)) {
		const read = readLedger(content);
		if (!read.ok) return { ok: false, error: read.error };
		return { ok: true, file: { body: bodyBefore(content, read.marker), ledger: read.ledger } };
	}
	return {
		ok: false,
		error: {
			line: 1,
			message: "a plan is markdown that ends in a ledger; this file holds none",
		},
	};
}

/**
 * Which state a plan file is in, from its bytes: the one reader's answer, not a second parser.
 *
 * A close outranks an approval because a closed plan also carries the approval that opened its run,
 * and a reader asking what is left wants the end of the story. Pure: no I/O, no clock, so a caller
 * that already read a plan pays only the parse.
 */
export function stateOf(content: string): PlanStateRead {
	const read = readPlanFile(content);
	if (!read.ok) return { state: "unrecorded", record: read.error };
	const { ledger } = read.file;
	if (ledger.closed !== undefined) {
		return {
			state: "closed",
			close: {
				unproven: ledger.closed.unproven.length,
				...(ledger.closed.merge === undefined ? {} : { merge: ledger.closed.merge }),
			},
		};
	}
	if (ledger.approved !== undefined) return { state: "approved" };
	return { state: "unsigned" };
}
