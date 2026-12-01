/**
 * The two verb tables: the verbs each tool publishes, the three answers each verb carries — the
 * read/write kind plan mode and rewind ask about, the state/work effect the todo nudge asks about,
 * and the one-sentence doc and field list the tool publishes — the refusal sentence built from the
 * kind, and the answers for a value the tool has not normalized yet.
 *
 * A table is only worth having if its halves cannot disagree, so what is pinned here is the shape:
 * one kind and one effect per verb, the reads being exactly the verbs plan mode admits, `land` and a
 * review's `present` being the two that can change a tree, an unknown string never counting as
 * either, and a phrase that reads correctly for however many reads a table holds.
 */

import { describe, expect, test } from "bun:test";
import {
	BOARD_ACTIONS,
	BOARD_VERBS,
	CARD_ACTIONS,
	CARD_VERBS,
	isPresentedRun,
	isReadAction,
	isWorkAction,
	normalize,
	readActions,
	readActionsText,
	type Verbs,
	writeRefusal,
} from "./actions.ts";

/** Both tables, so a case over "the verbs" walks both tools' surfaces. */
const TABLES: readonly Verbs<string>[] = [BOARD_VERBS, CARD_VERBS];

describe("the verb tables", () => {
	test("classifies every verb it lists, and lists nothing it does not classify", () => {
		for (const verbs of TABLES) {
			expect(Object.keys(verbs.kind).sort()).toEqual([...verbs.actions].sort());
			expect(Object.keys(verbs.effect).sort()).toEqual([...verbs.actions].sort());
			expect(Object.keys(verbs.docs).sort()).toEqual([...verbs.actions].sort());
			expect(Object.keys(verbs.fields).sort()).toEqual([...verbs.actions].sort());
			for (const verb of verbs.actions) expect(["read", "write"]).toContain(verbs.kind[verb]);
		}
	});

	test("names the reads each table holds, and admits exactly them in plan mode", () => {
		// The board reads the collection; the card reads one card, and `show` is that read.
		expect(readActions(BOARD_VERBS)).toEqual(["read", "state"]);
		expect(readActions(CARD_VERBS)).toEqual(["show"]);
		expect(isReadAction(BOARD_VERBS, "read")).toBe(true);
		expect(isReadAction(CARD_VERBS, "show")).toBe(true);
		expect(isReadAction(CARD_VERBS, "take")).toBe(false);
	});

	test("counts every other verb as a write, so none of them slips past plan mode", () => {
		for (const verbs of TABLES) {
			const reads = readActions(verbs);
			const writes = verbs.actions.filter((verb) => !reads.includes(verb));
			expect(writes).toHaveLength(verbs.actions.length - reads.length);
			for (const verb of writes) expect(isReadAction(verbs, verb), verb).toBe(false);
		}
	});

	test("works a tree only for the verbs that run something in it", () => {
		// `land` fetches, merges and pushes; `present` is the one verb whose effect the lane decides, so
		// its answer is read off the result rather than the table.
		for (const verb of BOARD_ACTIONS) expect(isWorkAction(BOARD_VERBS, verb), verb).toBe(false);
		for (const verb of CARD_ACTIONS) expect(isWorkAction(CARD_VERBS, verb), verb).toBe(verb === "land");
		expect(isWorkAction(CARD_VERBS, "present", { sign: "review" })).toBe(true);
		expect(isWorkAction(CARD_VERBS, "present", { sign: "approve" })).toBe(false);
		expect(isPresentedRun({ sign: "review" })).toBe(true);
		expect(isPresentedRun({ sign: "approve" })).toBe(false);
		expect(isPresentedRun(undefined)).toBe(false);
	});

	test("answers nothing for a value the tool has not normalized", () => {
		// A call's verb is whatever the model sent, and a result recorded before the fold may carry none:
		// an unknown string is never a read and never work, because the miss is the cheaper failure.
		for (const verbs of TABLES) {
			expect(normalize(verbs, "nonesuch")).toBeUndefined();
			expect(normalize(verbs, undefined)).toBeUndefined();
			expect(isReadAction(verbs, "nonesuch")).toBe(false);
			expect(isWorkAction(verbs, "nonesuch")).toBe(false);
			expect(isWorkAction(verbs, undefined)).toBe(false);
		}
	});

	test("refuses a write in plan mode by naming the reads it still has", () => {
		const refusal = writeRefusal(CARD_VERBS, "take", "Exit plan mode first.");
		expect(refusal).toContain("`take` changes the card");
		expect(refusal).toContain("only `show` reads it");
		expect(refusal).toContain("Exit plan mode first.");
		// The board's two reads are named as a pair, in the table's own order.
		expect(writeRefusal(BOARD_VERBS, "add", "")).toContain("only `read` or `state` read it");
		// An unknown verb names the tool, because there is no verb to name.
		expect(writeRefusal(CARD_VERBS, "nonesuch", "")).toContain("`card` changes the card");
	});

	test("phrases the reads for however many a table holds", () => {
		expect(readActionsText(BOARD_VERBS)).toBe("`read` or `state` read");
		expect(readActionsText(CARD_VERBS)).toBe("`show` reads");
		expect(readActionsText(BOARD_VERBS, [])).toBe(" read");
	});
});
