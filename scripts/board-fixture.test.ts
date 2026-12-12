/**
 * The board a capture seeds.
 *
 * `seedStore` goes through the shipped gates — plans written where the records name them,
 * `contract`/`approve`/`move` handed the proof the doors hand them, `announced` after every
 * sign — so this is the one check that the fixture's specs are a board the tools would accept.
 * It used to be nobody's job: the seed ignored a refusal and the page photographed seven
 * unassigned cards after the plan gate learned to prove the file.
 *
 * The specs are a snapshot of this repository's board, so the expectations below are the
 * snapshot's own facts rather than a shape: two cards in the pool, three approved, four landed,
 * under five owners. Both stores are temp directories, so a red here is a fact about the fixture
 * and never about this machine's board or plan store.
 */

import { describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { formatCard } from "@gavin-hu/pi-bytefly-team/extensions/team/card/row.ts";
import { createStore } from "@gavin-hu/pi-bytefly-team/extensions/team/card/door.ts";
import { isInside } from "@gavin-hu/pi-bytefly/lib/base/path.ts";
import { resolvePlanArg } from "@gavin-hu/pi-bytefly/lib/record/plans/paths.ts";
import { fixturePlanDir } from "./tools/fixtures/board.ts";
import { seedStore } from "./tools/fixtures/board-store.ts";

/** A fixed clock, so two seeds of one board are the same board. */
const NOW = 1_760_000_000_000;

/** A board and a plan store of the fixture's own, both under the temp directory. */
function tempDirs(): { board: string; plans: string } {
	return {
		board: mkdtempSync(join(tmpdir(), "pi-board-seed-")),
		plans: join(mkdtempSync(join(tmpdir(), "pi-board-seed-plans-")), "plans", basename(fixturePlanDir())),
	};
}

describe("the board fixture's seed", () => {
	test("seeds every lane, owner, plan and sign the specs name", async () => {
		const { board, plans } = tempDirs();
		try {
			const seeded = await seedStore(board, plans, NOW);
			const cards = await createStore(board, {}).list();
			// The trays, as counts: the snapshot holds two in the pool, three approved, four landed.
			// Per lane the order is entry time, which is the page's own order and not the id's.
			const lanes = cards.map((card) => card.lane);
			expect({
				backlog: lanes.filter((lane) => lane === "backlog").length,
				execute: lanes.filter((lane) => lane === "execute").length,
				done: lanes.filter((lane) => lane === "done").length,
			}).toEqual({ backlog: 2, execute: 3, done: 4 });
			// The owners are the team's own names, and two of them hold two cards each.
			expect(Object.fromEntries(cards.map((card) => [card.id, card.owner?.label ?? null]))).toEqual({
				"1": null,
				"2": null,
				"3": "tom",
				"4": "mike",
				"5": "lily",
				"6": "jack",
				"7": "jack",
				"8": "mike",
				"9": "sam",
			});
			// Seven plans, each written where its record says and nowhere else.
			expect(seeded.plans.length).toBe(7);
			for (const file of seeded.plans) expect(isInside(plans, file), file).toBe(true);
			const recorded = cards.flatMap((card) => (card.planPath === undefined ? [] : [card.planPath]));
			expect(recorded.length).toBe(7);
			expect(new Set(recorded).size, "every card names its own plan").toBe(7);
			for (const path of recorded) expect(isInside(plans, resolvePlanArg(plans, path)), path).toBe(true);
			// Every sign the seed makes was announced, so no face carries the `not told` advice.
			expect(cards.filter((card) => formatCard(card).includes("not told")).map((card) => card.id)).toEqual([]);
		} finally {
			rmSync(board, { recursive: true, force: true });
			rmSync(join(plans, "..", ".."), { recursive: true, force: true });
		}
	});
});
