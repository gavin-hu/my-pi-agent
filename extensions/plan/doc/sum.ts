/**
 * The one hash the plan's document area cuts, and the short width a claim keeps.
 *
 * A floor, and it exists for one reason: `projections.ts` reads a document into ledger entries and
 * `digest.ts` computes what changed, and each needed the other's value — `claimDigest` one way and
 * `readPlanDocument` the other — so the pair were a static cycle. The digest primitive is the half both
 * sides actually share, so it lives here, below them, with the claim digest cut from it. Nothing here
 * reads a document, a heading or a ledger entry: one text in, one hex string out.
 */

import { createHash } from "node:crypto";

/** The width a claim digest keeps: the ledger's one width for a value it validates as a digest. */
export const CLAIM_DIGEST_LENGTH = 7;

/** One text's sha256, hex. Trimmed first, so a trailing newline is not a change. */
export function digestOf(text: string): string {
	return createHash("sha256").update(text.trim()).digest("hex");
}

/**
 * A short, stable digest of one claim's words.
 *
 * A close records these rather than positions, because a position re-points when the list is
 * reordered or a claim is inserted above it, and a digest that matches nothing names a claim the
 * plan no longer holds — the honest reading.
 */
export function claimDigest(claim: string): string {
	return digestOf(claim.trim()).slice(0, CLAIM_DIGEST_LENGTH);
}
