/**
 * The one identity: the cap, the one-line flattening, and the comparison every surface asks.
 *
 * A label is displayed, sent to and recorded on a card, so a board and a bus that disagreed by one
 * character would name two sessions. #1100 put the comparison here once, and the cases below are the
 * orders it has to answer in: the id when both sides have one (#925), else a word without case.
 */

import { describe, expect, test } from "bun:test";
import { LABEL_KEY_JS, labelKey, MAX_LABEL, normalizeLabel, SAME_WHO_JS, sameWho, sameWord, shortId } from "./who.ts";

describe("normalizeLabel", () => {
	test("collapses whitespace and trims", () => {
		expect(normalizeLabel("  billing   core \n", "fallback")).toBe("billing core");
	});

	test("falls back when the name is empty or missing", () => {
		expect(normalizeLabel(undefined, "fallback")).toBe("fallback");
		expect(normalizeLabel("   ", "fallback")).toBe("fallback");
	});

	test("keeps one line, so a label cannot wrap a row or open a second line", () => {
		expect(normalizeLabel("a\r\nb", "fallback")).toBe("a b");
	});

	test("caps the label, and the cap is what a target may be", () => {
		const long = "x".repeat(MAX_LABEL + 20);
		expect(normalizeLabel(long, "fallback")).toHaveLength(MAX_LABEL);
	});
});

describe("shortId", () => {
	test("keeps the last six characters, punctuation and all", () => {
		expect(shortId("2026-10-25-abc123")).toBe("abc123");
		expect(shortId("s-core")).toBe("s-core");
	});

	test("survives an id with nothing alphanumeric in it", () => {
		expect(shortId("----")).toBe("----");
	});

	test("neutralizes a tail that carries an escape", () => {
		expect(shortId("abcde\u001bzzzzz")).toBe("zzzzz");
	});
});

describe("sameWord", () => {
	test("reads one name in either case, because a label is a send target", () => {
		// `/team join Billing-Core` and a record's `billing-core` are one peer; a comparison that
		// said otherwise would record an owner no `session send` resolves.
		expect(sameWord("billing-core", "Billing-Core")).toBe(true);
		expect(sameWord("billing-core", "billing-core")).toBe(true);
	});

	test("keeps two different names apart, near spellings included", () => {
		expect(sameWord("billing-core", "billing-core-2")).toBe(false);
		expect(sameWord("billing core", "billing-core")).toBe(false);
	});

	test("keys a label the same way whichever spelling a map was written with", () => {
		// The comparison's other half: a map keyed by one spelling and looked up by another is the
		// same drift, so both sides ask this module for the key.
		const held = new Map([[labelKey("Billing-Core"), "cards"]]);
		expect(labelKey("billing-core")).toBe(labelKey("Billing-Core"));
		expect(held.get(labelKey("billing-core"))).toBe("cards");
	});

	test("crosses to the page as the same bodies, safe to splice into a script", () => {
		// The Team tab's history row calls the word comparison (`HISTORY_OWNER_JS` is spliced beside
		// it), and `sameWho` calls it too — a fragment has no import graph, so both ship, and the
		// splice is the whole module the page needs.
		expect(SAME_WHO_JS).toContain(String(sameWord));
		expect(SAME_WHO_JS).toContain("function sameWho(");
		const browser = new Function(`${SAME_WHO_JS}; return sameWord;`)() as typeof sameWord;
		for (const [a, b] of [
			["billing-core", "BILLING-CORE"],
			["billing-core", "billing-core-2"],
		] as const) {
			expect(browser(a, b)).toBe(sameWord(a, b));
		}
	});

	test("carries the key half to the page too, because a fragment keys its own maps", () => {
		// The roster and active fragments write `owners[<key>]` and look it up with a label the
		// snapshot produced, so the key a page uses has to be this module's, not a third spelling.
		expect(LABEL_KEY_JS).toBe(String(labelKey));
		const browser = new Function(`return (${LABEL_KEY_JS});`)() as typeof labelKey;
		expect(browser("Billing-Core")).toBe(labelKey("Billing-Core"));
	});
});

describe("sameWho", () => {
	test("answers by id, even when the two words disagree", () => {
		// A record keeps the id it was filed under, and a rename moves the word rather than the row.
		expect(sameWho({ id: "s-tom", label: "billing-old" }, { id: "s-tom", label: "tom" })).toBe(true);
		expect(sameWho({ id: "s-other", label: "tom" }, { id: "s-tom", label: "tom" })).toBe(false);
	});

	test("answers by the word without case when only one side has an id", () => {
		expect(sameWho({ label: "Tom" }, { id: "s-tom", label: "tom" })).toBe(true);
		expect(sameWho({ label: "sam" }, { id: "s-tom", label: "tom" })).toBe(false);
	});

	test("is false when either side carries no word and the ids do not decide", () => {
		expect(sameWho({}, { label: "tom" })).toBe(false);
		expect(sameWho({ label: "tom" }, {})).toBe(false);
		expect(sameWho({}, {})).toBe(false);
	});

	test("crosses to the page with the word primitive it calls", () => {
		// A page has no import graph, so the fragment holds `sameWord` and `sameWho` in that order.
		const browser = new Function(`return (function(){ ${SAME_WHO_JS}; return sameWho; })();`)() as typeof sameWho;
		for (const pair of [
			[{ label: "Tom" }, { label: "tom" }],
			[
				{ id: "a", label: "x" },
				{ id: "b", label: "x" },
			],
			[{}, { label: "tom" }],
		] as const) {
			expect(browser(pair[0], pair[1])).toBe(sameWho(pair[0], pair[1]));
		}
	});
});

describe("a row's two words", () => {
	/** A row as the page is handed one: the name it wears, the word it was filed under, and the id. */
	const row = { id: "s-tom", name: "tom", label: "billing-core" };

	/** The join every surface makes: `sameWho` compares one word a side, so a row's two are asked. */
	const owned = (owner: { id?: string; label?: string }) =>
		sameWho(owner, { id: row.id, label: row.name }) || sameWho(owner, { id: row.id, label: row.label });

	test("answers by id, even when the two words disagree", () => {
		expect(owned({ id: "s-tom", label: "billing-old" })).toBe(true);
		expect(owned({ id: "s-other", label: "tom" })).toBe(false);
	});

	test("matches an owner that recorded the team's name, which is the card #1081 is about", () => {
		// The comparison that never matched: the row's filed word against the card's name.
		expect(owned({ label: "tom" })).toBe(true);
	});

	test("matches an owner that recorded the word the bus filed, as a resolved handoff does", () => {
		expect(owned({ label: "billing-core" })).toBe(true);
	});

	test("keeps two sessions apart whose words merely meet", () => {
		expect(owned({ label: "sam" })).toBe(false);
	});
});
