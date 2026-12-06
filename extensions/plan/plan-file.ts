/**
 * The one plan file this build reads, and the one reader that says so (pure).
 *
 * A plan is markdown that ends in a ledger. A file a previous build wrote opens with the v1 promise
 * block instead, and it is migrated here — on read, in memory — into the same shape, so nothing above
 * this module ever holds two dialects (#1298). Every caller asks here rather than testing for a fence
 * itself, because a second test for "which shape is this" is a second answer to a question a file
 * answers once.
 *
 * A file carrying both a promise block and a ledger is refused instead of resolved. No writer
 * produces one, and reading the ledger while leaving a stale block above it would let two records
 * agree until they disagree.
 */

import { hasLedger, type LedgerError, type PlanLedger, type PlanState, readLedger } from "./ledger.ts";
import { opensPromiseBlock } from "./migrate.ts";
import { migrateV1 } from "./migrate.ts";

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

/**
 * A body with the blank lines that border it removed, so a migrated file and a stored one hand a
 * caller one shape.
 */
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
 * The fence is asked first: a v1 file's body may spell the ledger's opener, and only `migrateV1` can
 * say so in the words that lands on the line to fix. A ledger file whose body spells one is a writer's
 * mistake, refused at write rather than read.
 */
export function readPlanFile(content: string): PlanFileRead {
	const v1 = opensPromiseBlock(content);
	if (v1 && hasLedger(content)) {
		return {
			ok: false,
			error: {
				line: 1,
				message: "this file carries both a promise block and a ledger; a plan is one or the other",
			},
		};
	}
	if (v1) return migrateV1(content);
	if (hasLedger(content)) {
		const read = readLedger(content);
		if (!read.ok) return { ok: false, error: read.error };
		return { ok: true, file: { body: bodyBefore(content, read.marker), ledger: read.ledger } };
	}
	return {
		ok: false,
		error: {
			line: 1,
			message:
				"a plan is markdown that ends in a ledger, or the schema-1 promise block that opens with `---`; this file is neither",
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
