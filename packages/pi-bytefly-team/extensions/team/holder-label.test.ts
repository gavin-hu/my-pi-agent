/**
 * Whose name a holder's sentence prints: the bus's, not the one the card's record kept.
 *
 * One session id can answer to more than one name over its life — a card recorded `billing-core`
 * when it was claimed, the bus shows the same id as `renamed-core` now — and the sentences that
 * name a holder are where a reader decides whether the holder is alive. #847 was refused a `done`
 * with *"held by mike"* for a session the bus called `bob`, and the door had admitted it: the id was
 * right and the name was history.
 *
 * The mismatched pair is the fixture, and what a case asserts is which of the two names a reader
 * sees. Nothing stored is rewritten, so the record keeps its label as the fallback for an id the bus
 * has dropped.
 */

import { afterAll, describe, expect, test } from "bun:test";
import { shortId } from "@gavin-hu/pi-bytefly/lib/record/session/who.ts";
import { heldBy } from "./card/lead.ts";
import { actorOf } from "./card/session.ts";
import { boardHarness } from "../../../../test/helpers/board.ts";
import { writeJoinedRecord } from "../../../../test/helpers/bus.ts";
import { mutate } from "./card/writes.ts";
import { registerTools } from "./tools.ts";
import type { BoardDetails } from "./card/answer.ts";
import { stubDeferred } from "../../../../test/helpers/board.ts";

const NOW = 100_000;
const CORE = "s-core";
const CORE_NAME = shortId(CORE);

/** A registered pair of tools, its board, and the reads a case makes: `call`, `callCard`, and the store behind them. */
function harness() {
	const board = boardHarness({ now: NOW });
	registerTools(board.fake.pi, board.runtime, {
		defer: stubDeferred(),
		verify: async () => ({ exit: 0, output: "", killed: false }),
	});
	const tool = board.fake.pi.tools.get("card");
	const cardTool = board.fake.pi.tools.get("card");
	if (!tool) throw new Error("the card tool was not registered");
	if (!cardTool) throw new Error("the card tool was not registered");
	/** One call, against whichever tool's verbs the case names. */
	const caller = (definition: typeof tool) => async (args: Record<string, unknown>) =>
		(await definition.execute("call-1", args, undefined, undefined, board.ctx)) as {
			content: Array<{ text: string }>;
			details: BoardDetails;
			isError?: boolean;
		};
	return {
		ctx: board.ctx,
		runtime: board.runtime,
		call: caller(tool),
		callCard: caller(cardTool),
		/** The bus's record for one id, under a name the card's record does not know. */
		async rename(id: string, label: string) {
			await writeJoinedRecord(await board.runtime.busDir(board.ctx.cwd), { id, label, lastSeen: NOW });
		},
	};
}

const temps = { flush: () => undefined };
afterAll(() => temps.flush());

describe("a holder's name", () => {
	/** The card is claimed by `billing-core`, and the bus calls that id `renamed-core`. */
	test("a refusal names the bus's label for the id, not the record's", async () => {
		const board = harness();
		const store = await board.runtime.store(board.ctx.cwd);
		const core = { id: CORE, label: CORE_NAME };
		const card = await store.create(
			{ title: "a card", paths: [], type: "bug", breaking: false, priority: "normal" },
			core,
			NOW,
		);
		await store.mutate(card.id, { kind: "claim" }, core, NOW);
		await board.rename(CORE, "renamed-core");

		// The lead may not move another session's card anywhere but the two doors it owns, so this is
		// the sentence #847 met: the holder is alive under a name the record has never heard.
		const refused = await board.callCard({ action: "park", why: "parked", id: card.id });
		expect(refused.isError).toBe(true);
		expect(refused.content[0].text).toContain("is held by renamed-core.");
		// And nothing was rewritten: the record keeps the name its claim captured.
		expect((await store.read(card.id))?.owner).toEqual(core);
	});

	test("falls back to the record's label when the bus has no record of the id", async () => {
		const board = harness();
		const store = await board.runtime.store(board.ctx.cwd);
		const core = { id: CORE, label: CORE_NAME };
		const card = await store.create(
			{ title: "a card", paths: [], type: "bug", breaking: false, priority: "normal" },
			core,
			NOW,
		);
		await store.mutate(card.id, { kind: "claim" }, core, NOW);
		const refused = await board.callCard({ action: "park", why: "parked", id: card.id });
		expect(refused.content[0].text).toContain(`is held by ${CORE_NAME}.`);
	});

	/** The row a write returns is a reading too: it prints the name it is handed. */
	test("the row a write returns names the holder the caller resolved, and stores nothing", async () => {
		const board = harness();
		const store = await board.runtime.store(board.ctx.cwd);
		const me = actorOf(await board.runtime.who(board.ctx, board.ctx.cwd));
		const card = await store.create(
			{ title: "a card", paths: [], type: "bug", breaking: false, priority: "normal" },
			me,
			NOW,
		);
		await store.mutate(card.id, { kind: "claim" }, me, NOW);
		const written = await mutate(
			store,
			"note",
			me,
			NOW,
			card.id,
			{ kind: "note", text: "one line" },
			async () => undefined,
			{ ownerLabel: "renamed-lead" },
		);
		expect(written.content[0].text).toContain("owner: renamed-lead");
		expect((await store.read(card.id))?.owner?.label).toBe(me.label);
	});

	/**
	 * The folded half: one mismatched pair drives two of the refusals #850 listed, not only the `move`
	 * a `done` costs. Both read the same id, so both must print the same name — the point is that the
	 * sentences agree.
	 */
	test("a refused note and a refused claim print the bus's name from one pair", async () => {
		const board = harness();
		const store = await board.runtime.store(board.ctx.cwd);
		const core = { id: CORE, label: CORE_NAME };
		const card = await store.create(
			{ title: "a card", paths: [], type: "bug", breaking: false, priority: "normal" },
			core,
			NOW,
		);
		await store.mutate(card.id, { kind: "claim" }, core, NOW);
		await board.rename(CORE, "renamed-core");

		// `note` refuses a card the caller does not hold, and `claim` refuses one somebody already holds:
		// two of the ten sites, neither of them the `move` the first tests read.
		const refusedNote = await board.callCard({ action: "note", id: card.id, note: "one line" });
		expect(refusedNote.isError).toBe(true);
		expect(refusedNote.content[0].text).toContain("is held by renamed-core. Only its owner can add a note.");
		const refusedClaim = await board.callCard({ action: "take", id: card.id });
		expect(refusedClaim.isError).toBe(true);
		expect(refusedClaim.content[0].text).toContain("is held by renamed-core.");
		expect((await store.read(card.id))?.owner).toEqual(core);
	});

	/**
	 * The far end of the chain: a holder whose record carries no label at all.
	 *
	 * No readable card reaches it — `readCard` refuses an owner with an empty label (`card.ts:558`), so a
	 * record cannot hold one — which is why this is the sentence itself rather than a call through the
	 * tool: `heldBy`'s third step is the id, and "another session" is the answer for nobody at all.
	 */
	test('a holder with no label prints its id, never "another session"', () => {
		const card = { id: "1", owner: { id: CORE, label: "" } } as unknown as Parameters<typeof heldBy>[0];
		expect(heldBy(card)).toBe(`#1 is held by ${CORE}.`);
		expect(heldBy(card)).not.toContain("another session");
	});
});
