/**
 * The board's rules against the ones this process holds, said where a session can hear it.
 *
 * `lib/workflow/stale-rule.ts` answers this for a write, and its timing was the defect (#1172): a peer
 * landed main while a pane was mid-card, and the sentence arrived at `card take` — twenty turns of
 * design after the tree moved. Two things put it earlier. The baseline is taken at `session_start`
 * ({@link prime}) rather than at the first write, where a tree that had already moved read as
 * unchanged; and the same answer rides the turn's own line as one clause, once, in the words a reader
 * acts on rather than the refusal's, which names every source and every path.
 *
 * The guard is reached through `lib/workflow/door.ts`, the module that applies it on the write path: a
 * rule is not something a surface imports (`test/layering.test.ts`), and the store is where a surface
 * asks what a write would say. This module is its own rather than a corner of `context.ts`, which is
 * one line under the module bar, and `index.ts` loads it with `import()` so the entry's static graph —
 * `test/dependencies.test.ts`'s budget — does not move.
 */

import { primeRuleGuard, staleRuleOn } from "../../lib/workflow/door.ts";

/** The clause a turn start carries: the fact, the consequence, and the one door — a restart. */
export const STALE_RULE_NOTE =
	"restart Pi: the board's rule files are not the ones this process holds, so a write would apply the old rules.";

/**
 * Take the baseline: the one call `session_start` makes, and the whole reason this module exists.
 *
 * The digest is `stale-rule.ts`'s, taken as that module evaluates, so an import after a landing
 * measures the landed tree and calls it what the process holds — see {@link primeRuleGuard}.
 */
export function prime(): Promise<unknown> {
	return primeRuleGuard();
}

/**
 * The clause a turn start should carry now, or `undefined` when the rules this process holds are the
 * ones on disk.
 *
 * `seam` is `createStore`'s `fingerprint` option through {@link staleRuleOn}: the digest a suite stands
 * a stale tree behind without touching a file, and the product passes nothing.
 */
export async function staleNote(seam?: () => string | undefined): Promise<string | undefined> {
	return (await staleRuleOn(seam)) === undefined ? undefined : STALE_RULE_NOTE;
}
