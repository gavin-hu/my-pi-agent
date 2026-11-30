/**
 * The lead's name, written as the board's standing (#1059).
 *
 * A slot names its holder the way the bus does — the **address** — so one body builds it: a writer
 * that used the team's word instead wrote a slot nothing could find again. These cases prove the
 * write through the readers that would break, because the file is the implementation and the lookup
 * is the rule: the name a session wears (`slotNameOf`), the slot `/team exit` drops, and the liveness
 * a take is judged by all read the same record.
 *
 * The release case is the other half: a session that fits two records draws no name at all, so taking
 * the lead's name has to let go of the one it had.
 */

import { describe, expect, test } from "bun:test";
import { takeStanding, type StandingFile } from "../../lib/workflow/standing.ts";
import { holderOf, readStanding, readSlots, sameHolder, slotNameOf } from "../../lib/session-slots.ts";
import { busActorOf } from "../../lib/workflow/session.ts";
import { boardHarness } from "../../test/helpers/board.ts";
import { takeName } from "./lead-slot.ts";

const LEAD = "gavin";

/** The board a case works on, with the holder the one body builds and the roster a take reads. */
async function aCase() {
	const harness = boardHarness({ lead: LEAD, teammates: [LEAD, "tom"] });
	const store = await harness.runtime.store(harness.ctx.cwd);
	const who = await harness.runtime.who(harness.ctx, harness.ctx.cwd);
	return {
		harness,
		store,
		file: { dir: store.dir, lockDir: store.lockDir(), now: harness.now } satisfies StandingFile,
		who,
		holder: holderOf(busActorOf(who)),
		roster: await harness.runtime.roster(harness.ctx.cwd),
	};
}

describe("taking the lead's name", () => {
	test("writes the holder as the address, so the lookup every reader uses finds it", async () => {
		const { harness, store, who, holder } = await aCase();

		expect(await takeName({ session: harness.runtime, ctx: harness.ctx, name: LEAD })).toEqual({});

		const read = await readStanding(store.dir, LEAD);
		expect(read.kind).toBe("standing");
		const written = read.kind === "standing" ? read.standing.holder : undefined;
		// The address, which is what a standing records and what `slotNameOf` compares — never the
		// team's word, which no roster row answers to.
		expect(written?.label).toBe(busActorOf(who).label);
		// The two readers that would have missed it: the name a session wears, and the slot an exit drops.
		expect(slotNameOf((await readSlots(store.dir)).slots, holder)).toBe(LEAD);
	});

	test("releases the name it held, because two slots draw no name at all", async () => {
		const { harness, store, file, holder, roster } = await aCase();
		// The slot a `/team join tom` would have left: this session's, under the other name.
		expect((await takeStanding({ ...file, label: "tom", holder, roster })).ok).toBe(true);

		expect(await takeName({ session: harness.runtime, ctx: harness.ctx, name: LEAD })).toEqual({});

		const held = (await readSlots(store.dir)).slots.filter(
			(slot) => slot.holder !== undefined && sameHolder(slot.holder, holder),
		);
		expect(held.map((slot) => slot.label)).toEqual([LEAD]);
	});
});
