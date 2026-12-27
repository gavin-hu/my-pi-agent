/**
 * The plan facts a card's record holds, read from the board's own pile (one job).
 *
 * A plan store bounds itself by count and age, and a plan is also a card's artifact: a card records
 * one by name, so a sweep that took it leaves the card pointing at a file nothing can restore. This
 * is the read that answers, in the store's own words: the names in a plan store that a card still
 * names.
 *
 * The same record answers the other end of that story: a landed card names the merge that closed
 * it, so a plan the landing left open — a pane built before the close seam existed cannot write
 * one — is found here too, and `plan` closes it from the card's own `landed` rather than from an
 * event no pane of that build ever heard. Both reads are names and facts; neither decides anything,
 * which is what keeps this module below the rule that writes a close.
 *
 * What counts as waiting is the pile, not the lane: `cards/` is the round, while `ended/` and
 * `archive/` are the piles a finished card is set aside in, and a finished card must not spare its
 * plan for ever — a board nobody ever closed would otherwise keep every plan it ever wrote. A close
 * is the one read that looks in `archive/` as well, because a card archived before any session
 * caught up still names the merge its plan is owed.
 *
 * A card names its plan in either spelling the ledger allows: the store-relative name a new record
 * carries, or the absolute/`~/…` path an older one does. Both settle through the resolver the store
 * itself uses, so one plan cannot be spared under one spelling and swept under the other; a card
 * naming a path outside the store contributes nothing rather than throwing, which is the same
 * tolerance the board's own gone-plan check has.
 *
 * Names only, no decision: the bound (`planRemovals`) takes the waiting set as an input and the
 * close takes the landed one, which is what keeps the plan store from importing a board rule to ask
 * its question.
 *
 * It is plan's one board adapter: the held names a sweep may not take and the landed plans a start
 * closes both come from here, so `prune.ts` and the start pass never reach for board/team record
 * paths themselves.
 */

import { stat } from "node:fs/promises";
import { dirname, join, relative } from "node:path";
import { isContainedPlan, resolvePlanArg } from "@gavin-hu/pi-bytefly/lib/record/plans/paths.ts";
import { BOARD_DIR_NAME, boardPaths } from "@gavin-hu/pi-bytefly/lib/record/board/path.ts";
import { scanPile } from "@gavin-hu/pi-bytefly/lib/record/board/pile.ts";
import { roundDirBesidePlans } from "@gavin-hu/pi-bytefly/lib/record/team/root.ts";
import type { HeldAnswer } from "../retention.ts";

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
 * The names one store's pass may not take: what a card still waits on, and the plan a review is
 * serving.
 *
 * The board is read as the store's sibling (`repos/<id>/board`), which is arithmetic rather than an
 * identity: a machine-wide pass has no working directory to ask git about, and the id is the only
 * thing the two directories are guaranteed to share. A review's plan is the same set, spelled as
 * the path the session holds rather than as a card's record.
 */
export async function heldNames(storeDir: string, reviewPath?: string): Promise<HeldAnswer> {
	const round = roundDirBesidePlans(storeDir);
	// A round that is not where the arithmetic says is not an empty round: a pane of the build that
	// filed it at the old spelling would still be naming plans this pass cannot see, and sparing
	// nothing is every plan in the store. So the old name is looked for, and the pass refuses by name
	// rather than deleting what it cannot read.
	const stale = join(dirname(round), BOARD_DIR_NAME);
	const roundThere = (await stat(round).catch(() => undefined)) !== undefined;
	if (!roundThere && (await stat(join(stale, "cards")).catch(() => undefined)) !== undefined) {
		return { refused: `the round is not at ${round} but its cards are at ${stale}` };
	}
	const names = new Set(await livePlanPaths(round, storeDir));
	if (reviewPath !== undefined) {
		const settled = resolvePlanArg(storeDir, reviewPath);
		if (isContainedPlan(storeDir, settled)) names.add(relative(storeDir, settled));
	}
	return names;
}

/** A plan a landed card records, and the merge that closed the card. */
export interface LandedPlan {
	/** The plan's name in the store, which is how the store reads it back. */
	name: string;
	/** The card that landed, so a notice names the one that closed it. */
	card: string;
	/** The merge the board recorded: the close's `merge`. */
	sha: string;
	/** When the board recorded the landing, on the board's clock: the close's `at`, in ms. */
	at: number;
	/** The hand the card's last `done` transition names, when its log kept one. */
	by?: string;
}

/**
 * The plans this board's landed cards record, with the merge each was landed by, newest landing last.
 *
 * Two piles are read, and both for the same reason: a finished card sits in `cards/` until somebody
 * archives it, and archiving is a hand's step that can come before any session has started over the
 * merge — #1303's did, and its plan is the record this read exists for. `ended/` is the third pile
 * and is not read: a dropped card's tombstone keeps the id, the lane and why it ended, so a landing
 * cannot be written there to find.
 *
 * A card that landed by instruction names no merge, and one that names no plan has nothing to
 * close: both are skipped rather than guessed at. A hand-written close is the caller's to spare;
 * this read says only what the card recorded.
 */
export async function landedPlanPaths(boardDir: string, planDir: string): Promise<LandedPlan[]> {
	const piles = boardPaths(boardDir);
	// Two scans rather than one: the round is small, and the archive is every card the board has
	// ever finished. Measured on the busiest board here — 1164 archived cards, 9 MB — the pair costs
	// about 50 ms, in the background at a start rather than in anyone's way.
	const scanned = await Promise.all([scanPile(piles.cards), scanPile(piles.archive)]);
	const cards = scanned.flatMap((pile) => pile.cards);
	const landed = new Map<string, LandedPlan>();
	for (const card of cards) {
		const merge = card.landed;
		const spelled = card.planPath?.trim();
		if (merge === undefined || spelled === undefined || spelled === "") continue;
		const settled = resolvePlanArg(planDir, spelled);
		if (!isContainedPlan(planDir, settled)) continue;
		const name = relative(planDir, settled);
		const last = card.log?.at(-1);
		// The transition that moved the card to done is the hand that landed it; a log that dropped
		// that row leaves the card's own writer rather than a guess.
		const by = last !== undefined && last.lane === "done" ? last.by : card.by;
		const found: LandedPlan = {
			name,
			card: card.id,
			sha: merge.sha,
			at: merge.at,
			...(by === "" ? {} : { by }),
		};
		// One plan, two landed cards: the later landing is the answer, as a close is one landing's.
		const previous = landed.get(name);
		if (previous === undefined || found.at >= previous.at) landed.set(name, found);
	}
	return [...landed.values()].sort((left, right) => left.name.localeCompare(right.name));
}

/** The plans a repository's landed cards record, read from the round beside its store. */
export async function landedPlans(storeDir: string): Promise<LandedPlan[]> {
	return landedPlanPaths(roundDirBesidePlans(storeDir), storeDir);
}
