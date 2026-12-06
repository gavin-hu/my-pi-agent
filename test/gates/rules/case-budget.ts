/**
 * The run's one case budget, held to a range rather than merely declared.
 *
 * `CASE_BUDGET_MS` is the number every case and every hook is budgeted by: `preload.ts` hands it to a
 * bare `bun test <path>` through `setDefaultTimeout`, and `scripts/check.ts` rides it on the command
 * as `--timeout`, which is the only form that reaches a hook. The tree had a gate on *agreement* —
 * `test/wait-budget.test.ts` holds the flag to the constant — and none on the number itself: raise it
 * to 900_000 and every assertion stayed green while a stuck case held a parallel sweep for a quarter
 * of an hour, which is the failure this law exists to refuse.
 *
 * Both bounds are reasons rather than tastes. A minute is ~2.3x the worst case measured with the
 * machine-wide gate lock in place (25.6 s), so the ceiling is a hang detector and not a speed target;
 * it would have refused the 90 s the constant carried before this card. Thirty seconds is the browser
 * layer's own hook budget — a case budget under it would starve exactly the suites that asked for
 * room. The flag half is deliberately not checked here: the suite that already owns it is pinned by
 * `test/ledger/`, and a second copy of one fact is a second answer.
 */

import type { Law } from "../law.ts";
import { type Tree, withFiles } from "../tree.ts";

/** The most a case may be given: a minute, ~2.3x the worst case measured with the lock in place. */
export const MAX_CASE_BUDGET_MS = 60_000;

/** The least: the browser layer states 30 s hooks, so a case budget under it would starve them. */
export const MIN_CASE_BUDGET_MS = 30_000;

/** The helper that states the number, and the shape its statement has. */
const HELPER = "test/helpers/budget.ts";
const CONSTANT = /export const CASE_BUDGET_MS = ([0-9_]+);/;

/** The budget the helper states, or `undefined` when it states none this law can read. */
function budgetIn(tree: Tree): number | undefined {
	const stated = CONSTANT.exec(tree.text(HELPER) ?? "")?.[1];
	if (stated === undefined) return undefined;
	const value = Number(stated.replaceAll("_", ""));
	return Number.isFinite(value) ? value : undefined;
}

export const caseBudget: Law = {
	id: "case-budget",
	why: "the run's one case budget stays inside a range a hang can pay for and the browser layer's hooks can meet",
	check(tree: Tree): string[] {
		const budget = budgetIn(tree);
		// A constant this law cannot read is a budget nothing holds: silence would be the failure.
		if (budget === undefined) {
			return [`${HELPER}: states no CASE_BUDGET_MS this law can read, so the budget is unchecked`];
		}
		const problems: string[] = [];
		if (budget > MAX_CASE_BUDGET_MS) {
			problems.push(
				`${HELPER}: budgets a case ${budget} ms against a ${MAX_CASE_BUDGET_MS} ms ceiling; a stuck case holds the run for that long, so lower the number rather than raise this bar`,
			);
		}
		if (budget < MIN_CASE_BUDGET_MS) {
			problems.push(
				`${HELPER}: budgets a case ${budget} ms, under the ${MIN_CASE_BUDGET_MS} ms the browser layer's own hooks ask for`,
			);
		}
		return problems;
	},
	broken(tree: Tree): Tree {
		// The number this law exists to refuse: a quarter of an hour, with every other gate green.
		return withFiles(tree, { [HELPER]: "export const CASE_BUDGET_MS = 900_000;\n" });
	},
};
