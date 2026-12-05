/**
 * The plans a card in the round still waits on.
 *
 * The door is the subject: which pile counts, how a plan's two spellings settle to one name, and
 * what a card the round cannot answer for does. The store's own bound is `retention.test.ts`'s and
 * the sweeps that ask this are `prune.test.ts`'s, so nothing here reads a decision.
 */

import { describe, expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tempDir } from "../../../test/helpers/env.ts";
import { billingCard } from "../../../test/helpers/fixtures/board-cards.ts";
import { boardBesidePlanStore, livePlanPaths } from "./live-plans.ts";

/** One board beside a plan store, the way the layout files them: `repos/<id>/board` and `plans`. */
function layout(): { board: string; plans: string } {
	const root = join(tempDir("live-plans-"), "repos", "local-abc123");
	const board = join(root, "board");
	const plans = join(root, "plans");
	mkdirSync(plans, { recursive: true });
	return { board, plans };
}

/**
 * One card in one of the board's three piles, naming `planPath`.
 *
 * The id and the file name have to agree — the reader refuses a card that disagrees with its own
 * name — so a pile with two cards in it names the second one's id as well.
 */
function writeCard(board: string, pile: "cards" | "ended" | "archive", planPath: string, id = "4"): void {
	const dir = join(board, pile);
	mkdirSync(dir, { recursive: true });
	writeFileSync(join(dir, `${id.padStart(4, "0")}.json`), JSON.stringify(billingCard({ id, planPath })));
}

/** The names the door answers, sorted so the assertion reads as a set. */
async function namesOf(board: string, plans: string): Promise<string[]> {
	return [...(await livePlanPaths(board, plans))].sort();
}

describe("the plans a card waits on", () => {
	test("reads the round, and settles a legacy absolute spelling to the store's own name", async () => {
		const { board, plans } = layout();
		// A new record carries the store-relative name; an older one carries the path the tools
		// printed, and both are one plan rather than two.
		writeCard(board, "cards", "recorded.md");
		writeCard(board, "cards", join(plans, "asked.md"), "5");
		expect(await namesOf(board, plans)).toEqual(["asked.md", "recorded.md"]);
	});

	test("reads the home form as home, not as the store, so it spares nothing there", async () => {
		// `~/…` resolves from the home directory; a plan store is under the agent directory, so a
		// card spelled that way names a file outside this store and contributes no name.
		const { board, plans } = layout();
		writeCard(board, "cards", "~/somewhere/else.md");
		expect(await namesOf(board, plans)).toEqual([]);
	});

	test("leaves a finished card out: ended and archived piles are not the round", async () => {
		const { board, plans } = layout();
		writeCard(board, "cards", "live.md");
		writeCard(board, "ended", "dropped.md");
		writeCard(board, "archive", "finished.md");
		expect(await namesOf(board, plans)).toEqual(["live.md"]);
	});

	test("says nothing for a path outside the store, or a card that names none", async () => {
		const { board, plans } = layout();
		writeCard(board, "cards", "/etc/passwd");
		writeCard(board, "cards", "../outside.md", "5");
		writeCard(board, "cards", "", "6");
		expect(await namesOf(board, plans)).toEqual([]);
	});

	test("reads no board as nothing waiting, which is a repository whose board never opened", async () => {
		const { plans } = layout();
		expect(await namesOf(join(plans, "..", "absent"), plans)).toEqual([]);
	});

	test("names the board beside a plan store, which is arithmetic and not an identity", () => {
		// A machine-wide sweep has no working directory to ask git about, and the store id is the
		// only thing the two directories share — so the layout is where the pair is joined.
		expect(boardBesidePlanStore(join("/agent", "repos", "local-abc", "plans"))).toBe(
			join("/agent", "repos", "local-abc", "board"),
		);
	});
});
