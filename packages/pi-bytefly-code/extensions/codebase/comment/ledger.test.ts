import { describe, expect, test } from "bun:test";
import { CODE_REVIEW_ENTRY, createReviewLedger, type ReviewLedgerEntry } from "./ledger.ts";
import type { ReviewComment } from "./types.ts";

const sent = (overrides: Partial<ReviewComment> = {}): ReviewComment => ({
	id: "c1",
	rel: "a.ts",
	line: 2,
	side: "new",
	body: "look here",
	state: "sent",
	at: 10,
	...overrides,
});

const branchEntry = (data: unknown, customType = CODE_REVIEW_ENTRY): unknown => ({
	type: "custom",
	customType,
	data,
});

function recorded(): { entries: ReviewLedgerEntry[]; append: (type: string, data?: unknown) => void } {
	const entries: ReviewLedgerEntry[] = [];
	return {
		entries,
		append: (type, data) => {
			if (type !== CODE_REVIEW_ENTRY) throw new Error("the ledger appended another entry type");
			entries.push(data as ReviewLedgerEntry);
		},
	};
}

describe("the review ledger", () => {
	test("records a send, its slim notice and its settle, then folds them back", () => {
		const { entries, append } = recorded();
		const ledger = createReviewLedger({ append });
		const comment = sent({ endLine: 4, side: "old", at: 21 });
		ledger.recordSend("review-1", [comment], 21);

		expect(ledger.sent()).toEqual([comment]);
		expect(ledger.pending()).toEqual([
			{
				id: "review-1",
				comments: [{ rel: "a.ts", line: 2, endLine: 4, side: "old", body: "look here" }],
				at: 21,
			},
		]);
		expect(entries).toHaveLength(1);

		ledger.settle(["review-1"]);
		expect(ledger.pending()).toEqual([]);
		expect(ledger.sent()).toEqual([comment]);
		expect(entries.map((entry) => entry.kind)).toEqual(["send", "settle"]);

		const resumed = createReviewLedger();
		resumed.rebuild(entries.map((entry) => branchEntry(entry)));
		expect(resumed.sent()).toEqual([comment]);
		expect(resumed.pending()).toEqual([]);
	});

	test("keeps an unsettled send pending across a rebuild so the notice arrives once", () => {
		const { entries, append } = recorded();
		const first = createReviewLedger({ append });
		first.recordSend("review-1", [sent({ id: "c1" })], 10);
		first.recordSend("review-2", [sent({ id: "c2", body: "later" })], 20);

		const resumed = createReviewLedger();
		resumed.rebuild(entries.map((entry) => branchEntry(entry)));
		expect(resumed.sent().map((comment) => comment.id)).toEqual(["c1", "c2"]);
		expect(resumed.pending().map((send) => send.id)).toEqual(["review-1", "review-2"]);
	});

	test("settles every pending send of one review and writes nothing when none matched", () => {
		const { entries, append } = recorded();
		const ledger = createReviewLedger({ append });
		ledger.recordSend("review-1", [sent({ id: "c1" })], 10);
		ledger.recordSend("review-1", [sent({ id: "c2" })], 20);
		ledger.settle(["review-1"]);
		expect(ledger.pending()).toEqual([]);

		const before = entries.length;
		ledger.settle(["review-1"]);
		expect(entries).toHaveLength(before);
	});

	test("drops a malformed branch payload without touching the state around it", () => {
		const good = branchEntry({ kind: "send", id: "review-1", comments: [sent()], at: 10 });
		const bad = [
			branchEntry({ kind: "send", id: "", comments: [sent()], at: 10 }),
			branchEntry({ kind: "send", id: "review-2", comments: [], at: 10 }),
			branchEntry({ kind: "send", id: "review-2", comments: [sent({ line: 0 })], at: 10 }),
			branchEntry({ kind: "send", id: "review-2", comments: [sent({ state: "draft" })], at: 10 }),
			branchEntry({ kind: "send", id: "review-2", comments: [sent({ endLine: 2 })], at: 10 }),
			branchEntry({ kind: "send", id: "review-2", comments: [sent({ body: "" })], at: 10 }),
			branchEntry({ kind: "send", id: "review-2", comments: [sent()], at: Number.NaN }),
			branchEntry({ kind: "settle", ids: [] }),
			branchEntry({ kind: "settle", ids: [""] }),
			branchEntry({ kind: "send", id: "review-2", comments: [sent()], at: 10 }, "another-extension"),
			{ type: "message", customType: CODE_REVIEW_ENTRY, data: { kind: "send", id: "review-3" } },
			null,
		];
		const ledger = createReviewLedger();
		ledger.rebuild([...bad, good]);
		expect(ledger.sent()).toEqual([sent()]);
		expect(ledger.pending().map((send) => send.id)).toEqual(["review-1"]);
	});

	test("refuses a send the store would not have written and keeps the ledger unchanged", () => {
		const { entries, append } = recorded();
		const ledger = createReviewLedger({ append });
		ledger.recordSend("review-1", [sent({ state: "draft" })], 10);
		ledger.recordSend("", [sent()], 10);
		expect(ledger.sent()).toEqual([]);
		expect(ledger.pending()).toEqual([]);
		expect(entries).toEqual([]);
	});

	test("holds its state in memory when no branch seam is handed in", () => {
		const ledger = createReviewLedger();
		ledger.recordSend("review-1", [sent()], 10);
		expect(ledger.sent()).toHaveLength(1);
		expect(ledger.pending()).toHaveLength(1);
	});

	test("rebuild replaces the previous branch's state instead of adding to it", () => {
		const ledger = createReviewLedger();
		ledger.recordSend("review-1", [sent({ id: "c1" })], 10);
		ledger.rebuild([]);
		expect(ledger.sent()).toEqual([]);
		expect(ledger.pending()).toEqual([]);
	});
});
