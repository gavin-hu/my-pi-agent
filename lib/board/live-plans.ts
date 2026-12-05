/**
 * The plans a card in the round still waits on, read from the board's own pile (one job).
 *
 * A plan store bounds itself by count and age, and a plan is also a card's artifact: a card records
 * one by name, so a sweep that took it leaves the card pointing at a file nothing can restore. This
 * is the read that answers, in the store's own words: the names in a plan store that a card still
 * names.
 *
 * What counts as waiting is the pile, not the lane: `cards/` is the round, while `ended/` and
 * `archive/` are the piles a finished card is set aside in, and a finished card must not spare its
 * plan for ever — a board nobody ever closed would otherwise keep every plan it ever wrote.
 *
 * A card names its plan in either spelling the ledger allows: the store-relative name a new record
 * carries, or the absolute/`~/…` path an older one does. Both settle through the resolver the store
 * itself uses, so one plan cannot be spared under one spelling and swept under the other; a card
 * naming a path outside the store contributes nothing rather than throwing, which is the same
 * tolerance the board's own gone-plan check has.
 *
 * Names only, no decision: the bound (`planRemovals`) takes this set as an input, which is what
 * keeps the plan store from importing a board rule to ask its question.
 */

import { dirname, join, relative } from "node:path";
import { isContainedPlan, resolvePlanArg } from "../plans/paths.ts";
import { boardPaths } from "./path.ts";
import { scanPile } from "./pile.ts";

/**
 * The names in `planDir` that a card in this board's round still waits on.
 *
 * A board directory that is not there reads as no cards, which is what a repository whose Board
 * has never been opened on this machine looks like: nothing is waiting, and the store's own bound
 * is the only thing that decides.
 */
export async function livePlanPaths(boardDir: string, planDir: string): Promise<Set<string>> {
	const { cards } = await scanPile(boardPaths(boardDir).cards);
	const names = new Set<string>();
	for (const card of cards) {
		const spelled = card.planPath?.trim();
		if (spelled === undefined || spelled === "") continue;
		const settled = resolvePlanArg(planDir, spelled);
		if (isContainedPlan(planDir, settled)) names.add(relative(planDir, settled));
	}
	return names;
}

/**
 * The board that belongs to a plan store, from the store's own directory.
 *
 * Every per-repository store is filed as `<agent-dir>/repos/<id>/<concept>`, so a plan store's board
 * is the sibling `board/` — one directory up and across, which is arithmetic rather than an
 * identity: a machine-wide sweep has no working directory to ask git about, and the store's own id
 * is the only thing it and the board are guaranteed to share.
 */
export function boardBesidePlanStore(planDir: string): string {
	return join(dirname(planDir), "board");
}
