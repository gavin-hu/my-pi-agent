/**
 * Which schema a plan file is in, and the one reader that says so (pure).
 *
 * Two schemas are readable and only one is written. A schema-2 file is markdown that ends in a
 * ledger; a schema-1 file opens with the promise block that `record.ts` owns. Every caller that
 * needs a plan — the store, the tools, the review — asks here rather than testing for a fence
 * itself, because a second test for "which schema is this" is a second answer to a question a
 * file already answers once.
 *
 * A file carrying both is refused instead of resolved. No writer produces one, so seeing one means
 * a hand edit or a half-finished migration, and reading the ledger while leaving a stale promise
 * block above it would let two records agree until they disagree.
 */

import { hasLedger, type LedgerError, readLedger, type PlanLedger } from "./ledger.ts";
import { parseRecord, type PlanRecord, opensPromiseBlock } from "./record.ts";

/** A file this build reads, with the schema that says which half is which. */
export type PlanFile =
	| { schema: 1; body: string; record: PlanRecord }
	| { schema: 2; body: string; ledger: PlanLedger };

/** Reading a file: the plan, or the line to fix. */
export type PlanFileRead = { ok: true; file: PlanFile } | { ok: false; error: LedgerError };

/**
 * A body with the blank lines that border it removed, so both schemas hand a caller one shape.
 *
 * A caller that had to remember which schema it holds to know whether a leading or trailing blank
 * is there would be the trap this module exists to avoid.
 */
function trimBody(text: string): string {
	return text.replace(/^\n+/, "").replace(/\s+$/, "");
}

/** The body of a schema-2 file: the lines above the ledger's marker, trimmed like any body. */
function bodyBefore(content: string, marker: number): string {
	return trimBody(content.split("\n").slice(0, marker).join("\n"));
}

/**
 * A plan file as this build reads it.
 *
 * The ledger is the discriminator, not the fence: a schema-2 plan may hold a `---` line in its
 * prose or its code, and a file that ends in a ledger is a schema-2 plan whatever its body says.
 */
export function readPlanFile(content: string): PlanFileRead {
	if (hasLedger(content)) {
		if (opensPromiseBlock(content)) {
			return {
				ok: false,
				error: {
					line: 1,
					message: "this file carries both a schema-1 promise block and a schema-2 ledger; a plan is one or the other",
				},
			};
		}
		const read = readLedger(content);
		if (!read.ok) return { ok: false, error: read.error };
		return { ok: true, file: { schema: 2, body: bodyBefore(content, read.marker), ledger: read.ledger } };
	}
	if (!opensPromiseBlock(content)) {
		return {
			ok: false,
			error: {
				line: 1,
				message:
					"a plan is markdown that ends in a ledger, or the schema-1 promise block that opens with `---`; this file is neither",
			},
		};
	}
	const read = parseRecord(content);
	if (!read.ok) return { ok: false, error: read.error };
	return { ok: true, file: { schema: 1, body: trimBody(read.body), record: read.record } };
}
