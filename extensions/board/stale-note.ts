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
 * Its own module rather than `context.ts`, which is one line under the module bar, and it imports
 * nothing at the top: `index.ts` reaches it with `import()`, so the board entry's static graph — and
 * its budget in `test/dependencies.test.ts` — does not move.
 */

/** The clause a turn start carries: the fact, the consequence, and the one door — a restart. */
export const STALE_RULE_NOTE =
	"restart Pi: the board's rule files are not the ones this process holds, so a write would apply the old rules.";

/**
 * Load the guard, so the rules this process holds are the ones on disk as the session starts.
 *
 * The baseline is taken as `stale-rule.ts` evaluates, so when this import runs is the whole of the
 * fact: loaded later, a tree that had already moved would be accepted as the one in hand.
 */
export function prime(): Promise<unknown> {
	return import("../../lib/workflow/stale-rule.ts");
}

/**
 * The clause a turn start should carry now, or `undefined` when the rules this process holds are the
 * ones on disk.
 *
 * `seam` is the door's own `fingerprint` option (`lib/workflow/door.ts`): the digest a suite stands a
 * stale tree behind without touching a file, and the product passes nothing.
 */
export async function staleNote(seam?: () => string | undefined): Promise<string | undefined> {
	const { staleRule } = await import("../../lib/workflow/stale-rule.ts");
	return staleRule(seam) === undefined ? undefined : STALE_RULE_NOTE;
}
