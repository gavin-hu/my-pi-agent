/**
 * The pure debt rules: which debts exist, who may take them, what is recorded and how it reads.
 */

import { afterAll, describe, expect, test } from "bun:test";
import { boardCard } from "../../../../../test/helpers/fixtures/board-cards.ts";
import { rosterSession } from "../../../../../test/helpers/fixtures/session-roster.ts";
import { makeTempTracker } from "../../../../../test/helpers/git.ts";
import { landMessage, mailBusDir } from "../../../../../test/helpers/session-mail.ts";
import { storedName } from "@gavin-hu/pi-bytefly/lib/record/session/layout.ts";
import {
	type MailRecord,
	type WaitingMail,
	readMailLedger,
} from "@gavin-hu/pi-bytefly/lib/record/session/ledger.ts";
import {
	type CandidateFacts,
	type DispatchEntry,
	type DispatchFile,
	chooseTarget,
	debtsOf,
	dispatchFacts,
	emptyDispatch,
	escalationText,
	owedAsks,
	parseDispatchFile,
	pruneResolved,
	wakeText,
} from "./dispatch-rules.ts";

const NOW = 1_000_000;

function ask(overrides: Partial<WaitingMail> = {}): WaitingMail {
	return {
		id: "m-1",
		from: "s-asker",
		fromLabel: "asker",
		kind: "ask",
		text: "is this free?",
		to: [{ id: "s-one", label: "one", held: true }],
		at: NOW - 1_000,
		...overrides,
	};
}

function facts(overrides: Partial<CandidateFacts> = {}): CandidateFacts {
	return {
		rows: [
			rosterSession(NOW, "s-one", "one", { startedAt: 1, watching: { armed: true, wake: true } }),
			rosterSession(NOW, "s-two", "two", { startedAt: 2, watching: { armed: true, wake: true } }),
		],
		cards: [],
		now: NOW,
		actingBusy: true,
		...overrides,
	};
}

const readyCard = boardCard("12", { title: "Ready work" });
const reviewCard = boardCard("13", {
	title: "Review work",
	lane: "execute",
	owner: { id: "s-holder", label: "holder" },
	contract: { goal: "G", acceptance: "A", scopeOut: "S", verify: "x", request: { by: "holder", at: 900 } },
});

describe("debtsOf", () => {
	test("derives the three debts in one fixed order and leaves answered or person asks out", () => {
		const debts = debtsOf({
			ready: [readyCard],
			unreviewed: [reviewCard],
			asks: [
				ask({ id: "m-1" }),
				ask({ id: "m-2", key: "k-2" }),
				ask({ id: "m-4" }),
				ask({ id: "m-3", toRole: "person", to: [{ id: "person", label: "human queue" }] }),
			],
			replies: new Set(["m-1", "k-2"]),
		});
		expect(debts.map((debt) => debt.key)).toEqual(["ready:12", "review:13:900", "ask:m-4"]);
		// An answered ask is gone; an unanswered one is keyed by its message id.
		expect(debts[0]?.ref).toBe("#12");
		expect(debts[1]).toMatchObject({ ref: "#13", holderId: "s-holder" });
		expect(debts[2]).toMatchObject({ askId: "m-4", askRecipients: [{ id: "s-one", label: "one", held: true }] });
	});

	test("treats a reply naming an ask's key as an answer", () => {
		const debts = debtsOf({
			ready: [],
			unreviewed: [],
			asks: [ask({ id: "m-9", key: "k-9" })],
			replies: new Set(["k-9"]),
		});
		expect(debts).toEqual([]);
	});

	test("names a parked role ask and leaves person addressed asks to the human queue", () => {
		const debts = debtsOf({
			ready: [],
			unreviewed: [],
			asks: [
				ask({
					id: "m-role",
					toRole: "reviewer",
					to: [{ id: "role:reviewer", label: "vacant (Unheld)", held: false }],
					about: "#13",
				}),
				ask({ id: "m-person", toRole: "person", to: [{ id: "person", label: "human queue" }] }),
			],
			replies: new Set(),
		});
		expect(debts.map((debt) => debt.key)).toEqual(["ask:m-role"]);
		expect(debts[0]).toMatchObject({ askRole: "reviewer", cardId: "13" });
	});
});

describe("chooseTarget", () => {
	test("picks the earliest started idle wake-armed session, by codepoint on a tie", () => {
		const rows = [
			rosterSession(NOW, "s-b", "b", { startedAt: 2, watching: { armed: true, wake: true } }),
			rosterSession(NOW, "s-a", "a", { startedAt: 2, watching: { armed: true, wake: true } }),
			rosterSession(NOW, "s-early", "early", { startedAt: 1, watching: { armed: true, wake: true } }),
		];
		const debt = debtsOf({ ready: [readyCard], unreviewed: [], asks: [], replies: new Set() })[0];
		expect(debt).toBeDefined();
		expect(chooseTarget(debt!, facts({ rows }))).toEqual({ id: "s-early", channel: "wake" });
		expect(chooseTarget(debt!, facts({ rows: rows.slice(0, 2) }))).toEqual({ id: "s-a", channel: "wake" });
	});

	test("excludes a busy, disarmed, quiet or gone session, and a session holding an open card", () => {
		const rows = [
			rosterSession(NOW, "s-busy", "busy", { startedAt: 0, turnAt: NOW - 1, watching: { armed: true, wake: true } }),
			rosterSession(NOW, "s-off", "off", { startedAt: 1, watching: { armed: true, wake: false } }),
			rosterSession(NOW, "s-quiet", "quiet", {
				startedAt: 2,
				lastSeen: NOW - 20 * 60_000,
				watching: { armed: true, wake: true },
			}),
			rosterSession(NOW, "s-gone", "gone", { startedAt: 3, pid: 999_999_999, watching: { armed: true, wake: true } }),
			rosterSession(NOW, "s-holding", "holding", { startedAt: 4, watching: { armed: true, wake: true } }),
			rosterSession(NOW, "s-free", "free", { startedAt: 5, watching: { armed: true, wake: true } }),
		];
		const cards = [boardCard("20", { lane: "plan", owner: { id: "s-holding", label: "holding" } })];
		const debt = debtsOf({ ready: [readyCard], unreviewed: [], asks: [], replies: new Set() })[0];
		expect(chooseTarget(debt!, facts({ rows, cards }))).toEqual({ id: "s-free", channel: "wake" });
	});

	test("keeps the seat holder off a ready card but lets them review", () => {
		const rows = [rosterSession(NOW, "s-seat", "seat", { startedAt: 1, watching: { armed: true, wake: true } })];
		const ready = debtsOf({ ready: [readyCard], unreviewed: [], asks: [], replies: new Set() })[0]!;
		const review = debtsOf({ ready: [], unreviewed: [reviewCard], asks: [], replies: new Set() })[0]!;
		expect(chooseTarget(ready, facts({ rows, seatHolder: "s-seat" }))).toBeUndefined();
		expect(chooseTarget(review, facts({ rows, seatHolder: "s-seat" }))).toEqual({
			id: "s-seat",
			channel: "wake",
		});
	});

	test("excludes the card holder from a review and the sender and holder from a parked reviewer ask", () => {
		const rows = [
			rosterSession(NOW, "s-holder", "holder", { startedAt: 1, watching: { armed: true, wake: true } }),
			rosterSession(NOW, "s-asker", "asker", { startedAt: 2, watching: { armed: true, wake: true } }),
			rosterSession(NOW, "s-reviewer", "reviewer", { startedAt: 3, watching: { armed: true, wake: true } }),
		];
		const review = debtsOf({ ready: [], unreviewed: [reviewCard], asks: [], replies: new Set() })[0]!;
		expect(chooseTarget(review, facts({ rows, cards: [reviewCard] }))).toEqual({
			id: "s-asker",
			channel: "wake",
		});
		const askDebt = debtsOf({
			ready: [],
			unreviewed: [],
			asks: [
				ask({
					id: "m-role",
					from: "s-asker",
					toRole: "reviewer",
					to: [{ id: "role:reviewer", label: "vacant (Unheld)", held: false }],
					about: "#13",
				}),
			],
			replies: new Set(),
		})[0]!;
		expect(chooseTarget(askDebt, facts({ rows, cards: [reviewCard] }))).toEqual({
			id: "s-reviewer",
			channel: "ask",
		});
	});

	test("routes a direct ask to its live recipient's inbox and a parked lead ask only to the seat", () => {
		const rows = [
			rosterSession(NOW, "s-one", "one", { startedAt: 1, turnAt: NOW - 1, watching: { armed: true, wake: true } }),
			rosterSession(NOW, "s-seat", "seat", { startedAt: 2, watching: { armed: true, wake: true } }),
		];
		const direct = debtsOf({ ready: [], unreviewed: [], asks: [ask({ id: "m-direct" })], replies: new Set() })[0]!;
		expect(chooseTarget(direct, facts({ rows }))).toEqual({ id: "s-one", channel: "inbox" });
		const lead = debtsOf({
			ready: [],
			unreviewed: [],
			asks: [
				ask({
					id: "m-lead",
					toRole: "lead",
					to: [{ id: "role:lead", label: "vacant (Unheld)", held: false }],
				}),
			],
			replies: new Set(),
		})[0]!;
		expect(chooseTarget(lead, facts({ rows }))).toBeUndefined();
		expect(chooseTarget(lead, facts({ rows, seatHolder: "s-seat" }))).toEqual({ id: "s-seat", channel: "ask" });
	});
});

describe("ledger shape and texts", () => {
	test("parses only valid entries and returns an empty ledger for debris", () => {
		const parsed = parseDispatchFile({
			v: 1,
			entries: {
				"ready:12": { key: "ready:12", kind: "ready", ref: "#12", at: 10, channel: "wake", target: "s-one" },
				bad: { key: "bad", kind: "other", ref: "#1", at: 10, channel: "wake" },
				mismatch: { key: "other", kind: "ready", ref: "#1", at: 10, channel: "wake" },
			},
		});
		expect(Object.keys(parsed.entries)).toEqual(["ready:12"]);
		expect(parseDispatchFile(undefined)).toEqual(emptyDispatch());
		expect(parseDispatchFile({ v: 2, entries: {} })).toEqual(emptyDispatch());
	});

	test("prunes resolved entries and keeps active ones in time order", () => {
		const entries: Record<string, DispatchEntry> = {
			"ready:12": { key: "ready:12", kind: "ready", ref: "#12", at: 20, channel: "wake", target: "s-one" },
			"ask:m-1": { key: "ask:m-1", kind: "ask", ref: "m-1", at: 10, channel: "person", humanId: "h-1" },
		};
		const pruned = pruneResolved(entries, new Set(["ready:12"]));
		expect(pruned.kept.map((entry) => entry.key)).toEqual(["ready:12"]);
		expect(pruned.dropped.map((entry) => entry.humanId)).toEqual(["h-1"]);
	});

	test("words a wake, an escalation and the state/view projection", () => {
		const ready = debtsOf({ ready: [readyCard], unreviewed: [], asks: [], replies: new Set() })[0]!;
		const review = debtsOf({ ready: [], unreviewed: [reviewCard], asks: [], replies: new Set() })[0]!;
		const askDebt = debtsOf({ ready: [], unreviewed: [], asks: [ask({ id: "m-1" })], replies: new Set() })[0]!;
		expect(wakeText(ready)).toContain("card take 12");
		expect(wakeText(review)).toContain("card sign 13");
		expect(wakeText(askDebt)).toBeUndefined();
		expect(escalationText(ready)).toContain("no idle session");
		expect(escalationText(review)).toContain("no idle reviewer");
		expect(escalationText(askDebt)).toContain("team read");
		const file: DispatchFile = {
			v: 1,
			entries: {
				"ask:m-1": { key: "ask:m-1", kind: "ask", ref: "m-1", at: 20, channel: "person", humanId: "h-1" },
				"ready:12": { key: "ready:12", kind: "ready", ref: "#12", at: 10, channel: "wake", target: "s-one" },
			},
		};
		expect(dispatchFacts(Object.values(file.entries), () => "one")).toEqual([
			{ key: "ready:12", kind: "ready", ref: "#12", channel: "wake", at: 10, target: "one" },
			{ key: "ask:m-1", kind: "ask", ref: "m-1", channel: "person", at: 20 },
		]);
	});
});

const temps = makeTempTracker();
afterAll(() => temps.flush());

const busDir = (): string => mailBusDir(temps);
const ledgerRecord = (id: string): MailRecord => ({ id, label: id, told: [] });

describe("the answers one peer owes another", () => {
	test("counts the asks one session sent that peer, and nothing else on the bus", async () => {
		const dir = busDir();
		landMessage(dir, storedName("s-2"), { id: "a-1", from: "s-1", kind: "ask" }, NOW);
		landMessage(dir, storedName("s-2"), { id: "a-2", from: "s-1", kind: "ask" }, NOW + 1);
		// A notice from the same sender is not a debt, and an ask from someone else is that
		// sender's: the edge is one pair, which is what a row draws.
		landMessage(dir, storedName("s-2"), { id: "m-1", from: "s-1" }, NOW + 2);
		landMessage(dir, storedName("s-2"), { id: "a-3", from: "s-3", kind: "ask" }, NOW + 3);
		const ledger = await readMailLedger(dir, [ledgerRecord("s-2")]);
		expect(owedAsks(ledger, "s-1", "s-2")).toBe(2);
		expect(owedAsks(ledger, "s-3", "s-2")).toBe(1);
		expect(owedAsks(ledger, "s-1", "s-3")).toBe(0);
	});

	test("is settled by a reply naming its id, or the key its asker minted", async () => {
		const dir = busDir();
		landMessage(dir, storedName("s-2"), { id: "a-by-id", from: "s-1", kind: "ask" }, NOW);
		landMessage(dir, storedName("s-2"), { id: "a-by-key", from: "s-1", key: "k-1", kind: "ask" }, NOW);
		// The answer is filed in the asker's inbox: the whole bus judges, as `overdue` does.
		landMessage(dir, storedName("s-1"), { id: "r-1", from: "s-2", replyTo: "a-by-id" }, NOW + 10);
		landMessage(dir, storedName("s-1"), { id: "r-2", from: "s-2", replyTo: "k-1" }, NOW + 11);
		const ledger = await readMailLedger(dir, [ledgerRecord("s-1"), ledgerRecord("s-2")]);
		expect(owedAsks(ledger, "s-1", "s-2")).toBe(0);
	});
});
