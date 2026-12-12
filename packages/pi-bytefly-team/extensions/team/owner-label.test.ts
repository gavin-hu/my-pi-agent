/**
 * The name a card shows for its owner: the record the session's id carries now, not the label
 * the write left behind — and the name that write leaves when the bus holds no record, which is
 * the first free name the project's team lists before the id-derived one.
 *
 * `tools.test.ts` is named at its height in `test/gates/rules/suite-sizes.ts`, so what a `list` says
 * about a holder after that session renamed is proved here. The rule itself — and the page's
 * half of it — is `lib/record/workflow/round-text.test.ts`; these cases are the tool's reads and the one
 * fact a read must not quietly write.
 */

import { afterAll, describe, expect, test } from "bun:test";
import { shortId } from "@gavin-hu/pi-bytefly/lib/record/session/who.ts";
import { boardTool } from "../../../../test/helpers/board.ts";
import { advance } from "../../../../test/helpers/board-flow.ts";
import { writeBusRecord } from "../../../../test/helpers/bus.ts";
import { boardResultText } from "../../../../test/helpers/fixtures/board-cards.ts";
import { makeTempTracker } from "../../../../test/helpers/git.ts";

const temps = makeTempTracker();
afterAll(() => temps.flush());

const NOW = 100_000;
const PEER_ID = "s-peer";
/** The name the claim writes: what this session's id derives while the bus holds no record. */
const DERIVED = shortId(PEER_ID);

/** A board worked as `s-peer`, and the bus record that renames it afterwards. */
function peerBoard() {
	const { board, call, callCard } = boardTool({ now: NOW, sessionId: PEER_ID, track: temps.track });
	/** `/team join core-claims`: the record's name moves, and no card does. */
	const rename = async (name: string) => {
		writeBusRecord(await board.runtime.busDir(board.ctx.cwd), {
			id: PEER_ID,
			label: name,
			lastSeen: NOW,
			details: { team: { name } },
		});
	};
	return { board, call, callCard, rename };
}

describe("a listing's owner label", () => {
	test("is the record's name, while the card keeps the label its claim wrote", async () => {
		const { board, call, callCard, rename } = peerBoard();
		const store = await board.runtime.store(board.ctx.cwd);
		await call({ action: "add", title: "One" });
		const claimed = await callCard({ action: "take", id: "1" });
		expect(claimed.details.card?.owner).toEqual({ id: PEER_ID, label: DERIVED });
		await rename("core-claims");
		const listed = await call({ action: "list" });
		expect(boardResultText(listed)).toContain("· core-claims");
		expect(boardResultText(listed)).not.toContain(`· ${DERIVED}`);
		expect(listed.details.cards?.[0]?.owner).toEqual({ id: PEER_ID, label: "core-claims" });
		// A read resolves the name and nothing writes it: the file holds the label the claim wrote,
		// at the revision the claim left, so a rename never touches a card.
		const stored = await store.read("1");
		expect(stored?.owner).toEqual({ id: PEER_ID, label: DERIVED });
		expect(stored?.rev).toBe(claimed.details.card?.rev);
	});

	test("is the card's own label when the bus holds no record of the owner", async () => {
		const { call, callCard } = boardTool({ now: NOW, sessionId: PEER_ID, track: temps.track });
		await call({ action: "add", title: "One" });
		await callCard({ action: "take", id: "1" });
		expect(boardResultText(await call({ action: "list" }))).toContain(`· ${DERIVED}`);
	});

	test("matches a query against the name that answers, so the dead one matches nothing", async () => {
		const { call, callCard, rename } = peerBoard();
		await call({ action: "add", title: "One" });
		await callCard({ action: "take", id: "1" });
		await rename("core-claims");
		expect(boardResultText(await call({ action: "list", query: "core-claims" }))).toContain("#1 plan");
		// The rename is the board saying it no longer answers to that name: a listing that matched the
		// old one would quote a name a send refuses.
		expect(boardResultText(await call({ action: "list", query: DERIVED }))).toContain("No cards match.");
	});

	test("prints the team's word when a slot holds the owner", async () => {
		// Since #1077 a record's label is the session's title or its id verbatim, so a listing handed the
		// records alone prints a machine's word. The slot is the name a reader is owed (#1083), read where
		// the listing is; the card still records the word its claim wrote.
		const { board, call, callCard, rename } = peerBoard();
		const store = await board.runtime.store(board.ctx.cwd);
		await call({ action: "add", title: "One" });
		const claimed = await callCard({ action: "take", id: "1" });
		// A session the team can name is one the bus holds under a name: the record carries it since #1099.
		await rename("kate");
		const listed = await call({ action: "list" });
		expect(boardResultText(listed)).toContain("· kate");
		expect(boardResultText(listed)).not.toContain(`· ${DERIVED}`);
		// Read, never written: the name is the reader's copy of the record, at the claim's revision.
		expect((await store.read("1"))?.owner).toEqual({ id: PEER_ID, label: DERIVED });
		expect((await store.read("1"))?.rev).toBe(claimed.details.card?.rev);
	});

	test("names an archived card's owner the same way", async () => {
		const { board, call, rename } = peerBoard();
		const store = await board.runtime.store(board.ctx.cwd);
		const card = await store.create({ title: "Shipped", paths: [] }, { id: PEER_ID, label: DERIVED }, NOW);
		await advance(store, card.id, "done", { owner: { id: PEER_ID, label: DERIVED } }, NOW);
		await store.mutate(card.id, { kind: "archive" }, { id: PEER_ID, label: DERIVED }, NOW);
		await rename("core-claims");
		// The pile is read by the same person asking the same question about a name.
		expect(boardResultText(await call({ action: "list", archived: true }))).toContain("core-claims");
	});
});
