/**
 * The sign's message and its record, as one transaction.
 *
 * The message goes first because it is the half a person acts on, and the record second because it
 * is the retry: a record that could not be written says so, since a repeat would otherwise send the
 * same message again. Both doors word that, and this is where the wording has one owner — a suite
 * that drove only one door could not see the two drift apart, which is the defect the card named.
 *
 * It is its own suite because `extensions/board/signs.test.ts` and `sign.test.ts` are at the 400-line
 * bar, and because the capability is the pair's rather than either door's.
 */

import { afterAll, describe, expect, test } from "bun:test";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { BoardStore } from "./card/door.ts";
import { seatedHarness } from "../../../../test/helpers/board.ts";
import {
	bench,
	claimedWithContract,
	flushFixture,
	PEER,
	seal,
	type Sent,
	signBus,
	signSession,
} from "../../../../test/helpers/board-signs.ts";
import { signingBoard } from "../../../../test/helpers/board-command.ts";
import { boardResultText } from "../../../../test/helpers/fixtures/board-cards.ts";

afterAll(flushFixture);

/** What a store that cannot write the record says, so a case names it once. */
const FAILED = "EACCES: the board is not writable";

/**
 * A board whose record cannot be written, and whose every other write lands.
 *
 * The record is the one thing that can fail after the message is already out, which is the case
 * both doors have to word — and the fixture is a real store with one op refused, not a mock of the
 * store's own rules.
 */
function failsRecord(store: BoardStore): BoardStore {
	return {
		...store,
		mutate: async (id, op, actor, now) =>
			op.kind === "announced" ? { ok: false as const, error: FAILED } : store.mutate(id, op, actor, now),
	};
}

describe("a record that could not be written", () => {
	test("is never reached by a presentation, because an ask tells nobody", async () => {
		// The failure this fixture manufactures is a *message* whose record would not land. A session
		// presenting a card sends no message, so the store's `announced` op is never asked for here —
		// and the line a presentation prints names the hand this board gives (`penHand`): the bench is a
		// `lead` board and the presenting session holds no seat, so it is told the seat.
		const sent: Sent[] = [];
		const who = bench({ notify: signBus({ sent }) }, { wrapStore: failsRecord });
		await claimedWithContract(who);
		sent.length = 0;
		const asked = await who.peer.callCard({ action: "present", id: "1" });
		expect(asked.isError).toBeFalsy();
		expect(sent).toEqual([]);
		expect(boardResultText(asked)).toContain("the seat signs it, and this session holds none");
		expect(asked.details.card?.contract?.request?.by).toBe(PEER);
	});

	test("is the sign's business, and a card nobody presented is refused before a message is owed", async () => {
		const sent: Sent[] = [];
		const next = await signingBoard({ notify: signBus({ sent }), wrapStore: failsRecord });
		await next.store.mutate(
			next.id,
			{
				kind: "contract",
				artifact: { record: next.plan },
				goal: "g",
				acceptance: "a",
				scopeOut: "s",
				verify: "bun run check",
			},
			next.me,
			1_000,
		);
		sent.length = 0;
		expect(await next.say("sign 1")).toContain("has nothing presented");
		expect(sent).toEqual([]);
	});
});

/**
 * The tool's own word for the same signature: `card sign`.
 *
 * It is one door onto the ops the keyboard writes, so it answers one rule: `signWord` picks the gate,
 * `penRefusal` decides the hand, and the run is the presentation's. The seat is the hand these cases
 * exercise — the half that had no door at all before this suite could drive it (#1271).
 */
describe("the tool's sign", () => {
	test("a seat approves a presented contract, and the record says which office answered", async () => {
		const sent: Sent[] = [];
		const who = bench({ notify: signBus({ sent }) });
		await claimedWithContract(who);
		await seatedHarness(who.lead.board);
		expect((await who.peer.callCard({ action: "present", id: "1" })).isError).toBeFalsy();
		const signed = await who.lead.callCard({ action: "sign", id: "1" });
		expect(signed.isError).toBeFalsy();
		expect(signed.details.card?.contract?.approved?.authority).toBe("lead");
		// The seat's mark, never the person's: a session did not look with a person's word.
		expect(signed.details.card?.contract?.approved?.person).toBeUndefined();
		expect(signed.details.card?.contract?.approved?.by).not.toBe("the person");
		// The approval is what opens `execute`, so the lane is the write's own fact.
		expect(signed.details.card?.lane).toBe("execute");
	});

	test("a seat spot-checks a presented run, and inherits the run rather than starting one", async () => {
		const who = bench();
		await claimedWithContract(who);
		await seatedHarness(who.lead.board);
		await who.peer.callCard({ action: "present", id: "1" });
		await who.lead.callCard({ action: "sign", id: "1" });
		const presented = await who.peer.callCard({ action: "present", id: "1" });
		expect(presented.isError).toBeFalsy();
		const signed = await who.lead.callCard({ action: "sign", id: "1" });
		expect(signed.isError).toBeFalsy();
		expect(signed.details.card?.review).toMatchObject({ authority: "lead" });
		// The evidence is the presentation's run, never a second command this call invented.
		expect(signed.details.card?.review?.verified?.cmd).toBe("bun run check");
		// The sign answers the ask, so the request went with the pen.
		expect(signed.details.card?.contract?.request).toBeUndefined();
	});

	test("an independent session signs a presented review as the reviewer office", async () => {
		const who = bench({ notify: signBus({ sent: [] }) });
		await claimedWithContract(who);
		await who.peer.callCard({ action: "present", id: "1" });
		await seal(who.peer, "1", "approve");
		await who.peer.callCard({ action: "present", id: "1" });
		const held = await who.peer.callCard({ action: "sign", id: "1" });
		expect(held.isError).toBe(true);
		expect(boardResultText(held)).toContain("spot-checked by somebody who does not hold it");
		const reviewer = signSession({
			cwd: who.peer.board.cwd,
			agentDir: who.peer.board.agentDir,
			sessionId: "s-reviewer",
		});
		const signed = await reviewer.callCard({ action: "sign", id: "1" });
		expect(signed.isError).toBeFalsy();
		expect(signed.details.card?.review).toMatchObject({ authority: "reviewer" });
		expect(signed.details.card?.review?.person).toBeUndefined();
		expect(signed.details.card?.review?.verified?.cmd).toBe("bun run check");
	});

	test("refuses a reason on an approval, because a contract is signed as read", async () => {
		const who = bench();
		await claimedWithContract(who);
		await seatedHarness(who.lead.board);
		await who.peer.callCard({ action: "present", id: "1" });
		const refused = await who.lead.callCard({ action: "sign", id: "1", waive: "it is fine" });
		expect(refused.isError).toBe(true);
		expect(boardResultText(refused)).toContain("signed as read");
	});

	test("is refused without the seat, and writes nothing", async () => {
		const sent: Sent[] = [];
		const who = bench({ notify: signBus({ sent }) }, { wrapStore: failsRecord });
		await claimedWithContract(who);
		await who.peer.callCard({ action: "present", id: "1" });
		sent.length = 0;
		const refused = await who.lead.callCard({ action: "sign", id: "1" });
		expect(refused.isError).toBe(true);
		expect(boardResultText(refused)).toContain("the pen is the seat's on this board");
		expect(sent).toEqual([]);
	});
});

/**
 * The waiver, through the door that writes it: a card closed with no spot-check.
 *
 * `team.pen.waiver` is the person's grant and the card's record is the lead's decision, so a case needs
 * both: the file states the word, and a seated session spends it with a reason. The presented run is
 * what the waiver leaves standing, which is why the person can still look afterwards.
 */
describe("a card a board lets the pen waive", () => {
	/** State the grant in the bench's own project file, the way a repository would. */
	function grantWaiver(cwd: string): void {
		const path = join(cwd, ".pi", "bytefly.json");
		const stated = JSON.parse(readFileSync(path, "utf8").toString()) as Record<string, unknown>;
		const team = (stated.team as Record<string, unknown> | undefined) ?? {};
		const pen = { ...((team.pen as Record<string, unknown> | undefined) ?? {}), waiver: "lead" };
		writeFileSync(path, JSON.stringify({ ...stated, team: { ...team, pen } }));
	}

	test("the seat closes a presented execution with a reason, and the ask is left standing", async () => {
		const who = bench();
		grantWaiver(who.lead.board.cwd);
		await claimedWithContract(who);
		await seatedHarness(who.lead.board);
		await who.peer.callCard({ action: "present", id: "1" });
		await who.lead.callCard({ action: "sign", id: "1" });
		expect((await who.peer.callCard({ action: "present", id: "1" })).isError).toBeFalsy();
		const waived = await who.lead.callCard({ action: "sign", id: "1", waive: "the merge is the proof" });
		expect(waived.isError).toBeFalsy();
		expect(waived.details.card?.review).toMatchObject({
			byInstruction: "the merge is the proof",
			authority: "lead",
		});
		// No run rides a waiver, and the ask survives it: the person's look can still answer.
		expect(waived.details.card?.review?.verified).toBeUndefined();
		expect(waived.details.card?.contract?.request).toBeDefined();
	});

	test("refuses the same call where the file grants nothing", async () => {
		const who = bench();
		await claimedWithContract(who);
		await seatedHarness(who.lead.board);
		await who.peer.callCard({ action: "present", id: "1" });
		await who.lead.callCard({ action: "sign", id: "1" });
		await who.peer.callCard({ action: "present", id: "1" });
		const refused = await who.lead.callCard({ action: "sign", id: "1", waive: "the merge is the proof" });
		expect(refused.isError).toBe(true);
		expect(boardResultText(refused)).toContain("`team.pen.waiver`");
	});
});
