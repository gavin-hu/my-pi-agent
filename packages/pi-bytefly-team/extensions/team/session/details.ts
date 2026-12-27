/**
 * The extensions' half of a session record: one opaque block, and the two rules a write needs.
 *
 * The bus stores this and never reads inside it — a key belongs to the extension that writes it, so
 * `team`'s word or a board's cursor rides a session without the file layer learning either one's
 * vocabulary. What is left here is the envelope's own rule: a plain object of bounded keys and bytes,
 * merged by key with `null` as the delete (#1098).
 *
 * Beside `session-files.ts` rather than in it: the record's shape and the block's rules are two jobs,
 * and the file layer already carries the directory layout, every document's parser and the atomic
 * write. No I/O here at all — `withDetails` answers a block or a sentence, and the caller that owns a
 * record decides what to do with either.
 */

import { messageOf } from "@gavin-hu/pi-bytefly/lib/base/errors.ts";

/** What the extensions that own a surface put on one session: one key per owner. */
export type SessionDetails = Readonly<Record<string, unknown>>;

/** The most keys one block may carry, and the point a reader drops it instead. */
export const MAX_DETAIL_KEYS = 16;

/**
 * The most characters a merged block may take, and the point a write is refused.
 *
 * Four kilobytes is a word, a cursor and a claim, with room. Past it the write is refused rather than
 * truncated: half of an owner's fact is a fact it never wrote.
 */
export const MAX_DETAIL_CHARS = 4_000;

/** What one details write did: the block as it now stands, or why nothing was written. */
export type DetailsWrite = { ok: true; details?: SessionDetails } | { ok: false; error: string };

/**
 * One patch applied to a block: merge by top-level key, a `null` value deletes the key.
 *
 * Two owners share one record without either reading the other's value: a patch replaces the keys it
 * names and leaves every other key alone, and `null` — or a spread's `undefined` — is the delete, so
 * a caller never rebuilds a block to give its own fact up. A block with nothing left is no block.
 *
 * Pure, and refused rather than partial: the limits are checked against the merged block before the
 * caller touches its record, so a write that fails is a record that never changed. The whole block is
 * measured, not the patch, so a hand-edited one already past the limit is refused at its next write
 * instead of being carried for ever.
 */
export function withDetails(current: SessionDetails | undefined, patch: SessionDetails): DetailsWrite {
	const merged: Record<string, unknown> = { ...current };
	for (const [key, value] of Object.entries(patch)) {
		if (value === undefined || value === null) delete merged[key];
		else merged[key] = value;
	}
	const keys = Object.keys(merged);
	if (keys.length === 0) return { ok: true };
	// A refusal is where the caller's edit is made, so each names the move and not only the cap: the
	// same shape `overLimit` prints for a field (`lib/core/copy.ts`), where a limit with no route sends
	// the next attempt back to guessing at it.
	if (keys.length > MAX_DETAIL_KEYS) {
		const excess = keys.length - MAX_DETAIL_KEYS;
		return {
			ok: false,
			error: `details would carry ${keys.length} keys, and a record holds ${MAX_DETAIL_KEYS} — drop ${excess}, then retry.`,
		};
	}
	let encoded: string;
	try {
		encoded = JSON.stringify(merged);
	} catch (error) {
		return { ok: false, error: `details is not JSON: ${messageOf(error)}` };
	}
	if (encoded.length > MAX_DETAIL_CHARS) {
		return {
			ok: false,
			error: `details would be ${encoded.length} characters, and a record holds ${MAX_DETAIL_CHARS} — drop a key or shorten one, then retry.`,
		};
	}
	return { ok: true, details: merged };
}
