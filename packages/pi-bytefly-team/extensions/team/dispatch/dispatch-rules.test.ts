/**
 * The pure dispatch rules: capacity, entry verdicts and target exclusion.
 */

import { describe, expect, test } from "bun:test";
import { CARD_VERSION, type Card } from "../board/card.ts";
import type { RosterSession } from "../session/roster.ts";
import {
	type CandidateFacts,
	DISPATCH_RETRY_MS,
	type Debt,
	type DispatchEntry,
	chooseTarget,
	entryVerdict,
} from "./dispatch-rules.ts";

const NOW = 1_000_000;

function row(id: string, over: Partial<RosterSession> = {}): RosterSession {
	return {
		id,
		label: id,
		mode: "tui",
		lastSeen: NOW,
		startedAt: 1,
		mail: 0,
		watching: { armed: true, wake: true },
		...over,
	};
}

function card(id: string, lane: Card["lane"], owner?: Card["owner"]): Card {
	return {
		v: CARD_VERSION,
		id,
		title: `card ${id}`,
		lane,
		paths: [],
		notes: [],
		notesDropped: 0,
		rev: 1,
		createdAt: 1,
		updatedAt: 1,
		by: "s-test",
		...(owner === undefined ? {} : { owner }),
	};
}

const readyDebt: Debt = { key: "ready:4", kind: "ready", ref: "#4", title: "card 4", cardId: "4" };

function facts(over: Partial<CandidateFacts> = {}): CandidateFacts {
	return { rows: [], cards: [], now: NOW, actingBusy: false, perOwner: 1, ...over };
}

function wakeEntry(target: string, at = NOW): DispatchEntry {
	return { key: "ready:4", kind: "ready", ref: "#4", at, channel: "wake", target, tried: [target] };
}

describe("chooseTarget capacity and exclusions", () => {
	test("honours team.wip.perOwner and still refuses the seat", () => {
		const held = card("9", "plan", { id: "s-1", label: "s-1" });
		expect(chooseTarget(readyDebt, facts({ rows: [row("s-1")], cards: [held], perOwner: 1 }))).toBeUndefined();
		expect(chooseTarget(readyDebt, facts({ rows: [row("s-1")], cards: [held], perOwner: 2 }))).toEqual({
			id: "s-1",
			channel: "wake",
		});
		expect(chooseTarget(readyDebt, facts({ rows: [row("s-1")], seatHolder: "s-1", perOwner: 2 }))).toBeUndefined();
	});

	test("skips a target already tried and picks the next eligible session", () => {
		const rows = [row("s-1", { startedAt: 1 }), row("s-2", { startedAt: 2 })];
		expect(chooseTarget(readyDebt, facts({ rows }))).toEqual({ id: "s-1", channel: "wake" });
		expect(chooseTarget(readyDebt, facts({ rows }), new Set(["s-1"]))).toEqual({ id: "s-2", channel: "wake" });
	});
});

describe("entryVerdict", () => {
	test("keeps a viable target until the grace window, then retries an idle one", () => {
		const factsNow = facts({ rows: [row("s-1")] });
		expect(entryVerdict(wakeEntry("s-1", NOW), readyDebt, factsNow)).toBe("keep");
		expect(entryVerdict(wakeEntry("s-1", NOW - DISPATCH_RETRY_MS), readyDebt, factsNow)).toBe("retry");
		const busy = facts({ rows: [row("s-1", { turnAt: NOW - 1_000 })] });
		expect(entryVerdict(wakeEntry("s-1", NOW - DISPATCH_RETRY_MS), readyDebt, busy)).toBe("keep");
	});

	test("retargets a gone, quiet or unarmed target", () => {
		expect(entryVerdict(wakeEntry("s-1"), readyDebt, facts())).toBe("retarget");
		expect(
			entryVerdict(
				wakeEntry("s-1"),
				readyDebt,
				facts({ rows: [row("s-1", { watching: { armed: false, wake: true } })] }),
			),
		).toBe("retarget");
		expect(
			entryVerdict(wakeEntry("s-1"), readyDebt, facts({ rows: [row("s-1", { lastSeen: NOW - 11 * 60_000 })] })),
		).toBe("retarget");
	});

	test("keeps a person escalation and retargets an inbox whose recipient ended", () => {
		const person: DispatchEntry = {
			key: "ready:4",
			kind: "ready",
			ref: "#4",
			at: NOW,
			channel: "person",
			humanId: "m1",
		};
		expect(entryVerdict(person, readyDebt, facts())).toBe("keep");
		const inbox: DispatchEntry = {
			key: "ask:m1",
			kind: "ask",
			ref: "m1",
			at: NOW,
			channel: "inbox",
			target: "s-1",
		};
		const ask: Debt = {
			key: "ask:m1",
			kind: "ask",
			ref: "m1",
			askId: "m1",
			askRecipients: [{ id: "s-1", label: "s-1", held: true }],
		};
		expect(entryVerdict(inbox, ask, facts({ rows: [row("s-1")] }))).toBe("keep");
		expect(entryVerdict(inbox, ask, facts())).toBe("retarget");
	});
});
