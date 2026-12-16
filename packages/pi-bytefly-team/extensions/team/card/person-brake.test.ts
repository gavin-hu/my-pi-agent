/**
 * The person's brake: a hold a session can neither move nor clear, and the one door that lifts it.
 *
 * `mayMove` refuses every session actor on a person's hold, and both release and reclaim used to clear
 * `waiting` as they pooled the card — erasing the brake on the way out. This suite pins the refusal at all
 * three doors, the person's own lift through `decide` and `/board lift`, and the session park it leaves
 * unchanged.
 */

import { describe, expect, test } from "bun:test";
import type { Actor } from "@gavin-hu/pi-bytefly/lib/record/board/contract.ts";
import { personActor } from "@gavin-hu/pi-bytefly/lib/record/board/sign.ts";
import { executableWith, signingBoard } from "../../../../../test/helpers/board-command.ts";
import {
	accepted,
	applyOp,
	boardOf,
	CORE,
	executing,
	LEAD,
	NOW,
	PERSON,
	provedFor,
	refusal,
} from "../../../../../test/helpers/fixtures/board-rules.ts";

/** The session holding the seat, labelled apart from any card owner in this suite. */
const SEAT: Actor = { id: "s-seat", label: "billing-seat", seat: "held" };

describe("a person's brake on release and reclaim", () => {
	test("refuses the holder's release and keeps the card held and parked", async () => {
		const board = await signingBoard();
		expect(await board.say("hold 1 --why waiting on legal")).toBe(
			"board: #1 is held — a person parked it, and only a person lifts that.",
		);
		const released = await board.store.mutate(board.id, { kind: "release" }, board.me, 1_000);
		expect(released.ok).toBe(false);
		if (!released.ok) expect(released.error).toContain("/board lift 1");
		const after = await board.store.read(board.id);
		expect(after?.lane).toBe("blocked");
		expect(after?.waiting).toMatchObject({ person: true, why: "waiting on legal" });
		board.temps.flush();
	});

	test("refuses the holder's and the seat's reclaim, and the person's too", async () => {
		const board = await signingBoard();
		await board.say("hold 1 --why waiting on legal");
		for (const actor of [board.me, SEAT, personActor()]) {
			const reclaimed = await board.store.mutate(board.id, { kind: "reclaim" }, actor, 1_000);
			expect(reclaimed.ok).toBe(false);
			if (!reclaimed.ok) expect(reclaimed.error).toContain("/board lift 1");
		}
		const after = await board.store.read(board.id);
		expect(after?.lane).toBe("blocked");
		expect(after?.waiting?.person).toBe(true);
		board.temps.flush();
	});
});

describe("a person's lift", () => {
	test("a person moves the hold through decide, while sessions are still refused", () => {
		const card = executing();
		const held = accepted(
			applyOp(card, { kind: "move", lane: "blocked", why: "legal" }, PERSON, NOW, boardOf(card)),
		).card;
		for (const actor of [CORE, LEAD]) {
			expect(refusal(applyOp(held, { kind: "decide", why: "go" }, actor, NOW, boardOf(held)))).toContain(
				"parked by a person",
			);
		}
		const lifted = accepted(
			applyOp(held, { kind: "decide", why: "go", artifact: provedFor(held) }, PERSON, NOW, boardOf(held)),
		).card;
		expect(lifted.lane).toBe("execute");
		expect(lifted.waiting).toBeUndefined();
	});

	test("/board lift returns a held plan card to plan and records the ruling", async () => {
		const board = await signingBoard();
		await board.say("hold 1 --why waiting on legal");
		expect(await board.say("lift 1 --why keep the old schema")).toBe("board: #1 is lifted — back in plan.");
		const after = await board.store.read(board.id);
		expect(after?.lane).toBe("plan");
		expect(after?.waiting).toBeUndefined();
		expect(after?.notes.at(-1)).toMatchObject({ by: "you", text: "decided: keep the old schema" });
		board.temps.flush();
	});

	test("/board lift re-enters execute with the plan proof it owes", async () => {
		const board = await signingBoard();
		await executableWith(board);
		await board.say("hold 1 --why waiting on legal");
		expect(await board.say("lift 1")).toBe("board: #1 is lifted — back in execute.");
		const after = await board.store.read(board.id);
		expect(after?.lane).toBe("execute");
		expect(after?.waiting).toBeUndefined();
		board.temps.flush();
	});

	test("says the card is needed, or is not on this board", async () => {
		const board = await signingBoard();
		expect(await board.say("lift")).toBe(
			'board: lift needs a card id — e.g. /board lift 4 --why "keep the old schema"',
		);
		expect(await board.say("lift 99")).toBe("board: #99 is not on this board");
		board.temps.flush();
	});
});

describe("a session's park stays unchanged", () => {
	test("release still clears it, and its own session still resumes it", () => {
		const card = executing();
		const parked = accepted(
			applyOp(card, { kind: "move", lane: "blocked", why: "waiting" }, CORE, NOW, boardOf(card)),
		).card;
		expect(parked.waiting?.person).toBeUndefined();
		const released = accepted(applyOp(parked, { kind: "release" }, CORE, NOW, boardOf(parked))).card;
		expect(released.lane).toBe("backlog");
		expect(released.waiting).toBeUndefined();
		const resumed = accepted(
			applyOp(parked, { kind: "decide", why: "go", artifact: provedFor(parked) }, CORE, NOW, boardOf(parked)),
		).card;
		expect(resumed.lane).toBe("execute");
		expect(resumed.waiting).toBeUndefined();
	});

	test("a session-parked card is still reclaimable and releaseable through the store", async () => {
		const board = await signingBoard();
		const parked = await board.store.mutate(
			board.id,
			{ kind: "move", lane: "blocked", why: "waiting" },
			board.me,
			1_000,
		);
		expect(parked.ok).toBe(true);
		const reclaimed = await board.store.mutate(board.id, { kind: "reclaim" }, SEAT, 1_000);
		expect(reclaimed.ok).toBe(true);
		const after = await board.store.read(board.id);
		expect(after?.lane).toBe("backlog");
		expect(after?.waiting).toBeUndefined();
		board.temps.flush();
	});
});
