/**
 * The token table: who a review's bearer token names.
 *
 * A review has two roles, and the role travels with the token. Everything that decides
 * "may this caller approve, save, or close" reads this table, so the rules live here
 * rather than in the session that mints them:
 *
 * - two roles may never share one token, or a viewer token could displace the owner's
 *   and hand a viewer the approval route;
 * - a removed token is forgotten rather than tombstoned, so a relaunched page mints a
 *   fresh credential without carrying the old one.
 */

import { mintToken } from "@gavin-hu/pi-bytefly/lib/surface/http/index.ts";
import { tokenMatches } from "@gavin-hu/pi-bytefly/lib/surface/http/token.ts";
import type { ReviewCaller, ReviewRole } from "../types.ts";

/** The token → caller table one running review holds. */
export interface TokenTable {
	/** Mint a token for `role`, replacing a colliding one until it is unique. */
	mint(role: ReviewRole): string;
	/** The caller a token names, or undefined when it is not one of this review's. */
	get(token: string): ReviewCaller | undefined;
	/** Forget a token, so the page that used it stops answering. */
	revoke(token: string): void;
}

/** How many times a colliding generator is retried before the table names it itself. */
const COLLISION_ATTEMPTS = 8;

/** A 128-bit token; the one credential a page holds. */
const defaultToken = (): string => mintToken();

/** Build the table for one review. `mint` is the generator a test replaces. */
export function createTokens(mint: () => string = defaultToken): TokenTable {
	const callers = new Map<string, ReviewCaller>();
	return {
		mint(role) {
			// A role is keyed by its token, so two roles may never share one: a
			// generator that repeats would otherwise let a viewer token displace the
			// owner's and hand a viewer the approval route.
			let value = mint();
			for (let attempt = 0; callers.has(value) && attempt < COLLISION_ATTEMPTS; attempt++) value = mint();
			if (callers.has(value)) value = `${value}-${callers.size}`;
			callers.set(value, { role });
			return value;
		},
		get: (token) => {
			// Every entry is compared, in constant time, and the loop never returns early: a
			// `Map.get` would find the owner's token faster than a viewer's, and this table's
			// whole job is that one role cannot be told from another by timing. Two entries
			// per review, so the walk costs nothing (docs/security.md promises `tokenMatches`).
			let found: ReviewCaller | undefined;
			for (const [key, caller] of callers) {
				if (tokenMatches(token, key)) found = caller;
			}
			return found;
		},
		revoke: (token) => {
			callers.delete(token);
		},
	};
}
