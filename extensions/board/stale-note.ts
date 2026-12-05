/**
 * The board's rules against the ones this process holds, said where a session can hear it.
 *
 * `lib/shared/workflow/stale-rule.ts` answers this for a write, and its timing was the defect (#1172): a peer
 * landed main while a pane was mid-card, and the sentence arrived at `card take` — twenty turns of
 * design after the tree moved. Two things put it earlier. A session takes the baseline at
 * `session_start` ({@link prime}) rather than at its first write, where a tree that had already moved
 * read as unchanged; and the same answer rides the turn's own line as one clause, once, in the words a
 * reader acts on rather than the refusal's, which names every source and every path.
 *
 * Both asks are the session's — `primeRules` and `rules` — so the clause and the write's refusal are one
 * seam: `BoardSessionOptions.fingerprint`. A module holding a seam of its own would let a board say
 * "restart Pi" on the turn and write the card anyway (#1173).
 *
 * What a suite cannot pin, and why. The baseline is the guard module's own evaluation, so any suite that
 * compares digests has already evaluated it: this file's own import of `stale-rule.ts` in a case would be
 * the thing a prime call is supposed to do, and deleting the call would fail nothing. What a case can
 * pin, and `stale-note.test.ts` does, is that the start *asks* — a session wrapper's `primeRules` is a
 * call a case can count. Nor can a suite make a module load fail, so "a rejected preload is not
 * remembered" is `lib/kernel/core/lazy.ts`'s rule (tested there) rather than a case here.
 *
 * `index.ts` loads this module with `lazy()`, so the entry's static graph — `test/dependencies.test.ts`'s
 * budget — does not move, and one failed load is not every later turn's.
 */

import type { BoardSession } from "./domain/session.ts";

/** The clause a turn start carries: the fact, the consequence, and the one door — a restart. */
export const STALE_RULE_NOTE =
	"restart Pi: the board's rule files are not the ones this process holds, so a write would apply the old rules.";

/**
 * Take the baseline: the one call `session_start` makes, and the whole reason this module exists.
 *
 * A start that could not take it says nothing rather than failing the start: the write's own refusal is
 * the guarantee, a failed load is not remembered by `lazy()`, and the next turn asks again.
 */
export async function prime(session: Pick<BoardSession, "primeRules">): Promise<void> {
	await session.primeRules().catch(() => undefined);
}

/**
 * The clause a turn start should carry now, or `undefined` when the rules this process holds are the
 * ones on disk.
 *
 * No seam of its own: the session answers for the guard the write would run. A failure is raised rather
 * than swallowed — a turn that could not answer says so once, and the next turn asks again.
 */
export async function staleNote(session: Pick<BoardSession, "rules">): Promise<string | undefined> {
	return (await session.rules()) === undefined ? undefined : STALE_RULE_NOTE;
}
