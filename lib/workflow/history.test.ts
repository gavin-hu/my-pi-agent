/**
 * The fold's history half, as text and as the body the page receives.
 *
 * Split out of `round-text.test.ts`, which sits at the suite bar: a browser body that must equal its
 * source is a capability of its own, and `isHistoryOwner` grew the id beside the label (#925) while
 * the others kept their shape.
 */

import { describe, expect, test } from "bun:test";
import { PLURAL_JS, plural } from "../core/format.ts";
import { sameWord, SAME_WHO_JS } from "../session/who.ts";
import { HISTORY_LINE_JS, HISTORY_OWNER_JS, historyLine, isHistoryOwner, type RosterLabel } from "./round-text.ts";

describe("the history owner", () => {
	test("is counted once, whatever it finished", () => {
		expect(isHistoryOwner(undefined, "billing-old", 0, [])).toBe(true);
		expect(isHistoryOwner(undefined, "Billing-Old", 0, [{ label: "billing-old" }])).toBe(false);
		expect(isHistoryOwner(undefined, "billing-core", 1, [])).toBe(false);
		expect(isHistoryOwner(undefined, "billing-old", 0, undefined)).toBe(false);
	});

	test("pairs by the id when both sides carry one, because a name may repeat", () => {
		// An owner whose id the bus still holds is nobody's history, whatever word the row draws; and
		// an owner whose id it dropped is history even when a stranger's row holds the same name.
		expect(isHistoryOwner("s-core", "billing-old", 0, [{ id: "s-core", label: "renamed" }])).toBe(false);
		expect(isHistoryOwner("s-gone", "billing-core", 0, [{ id: "s-core", label: "billing-core" }])).toBe(true);
	});
});

describe("the history line the browser receives", () => {
	test("is the same body, safe to splice into a script", () => {
		// The page's history row and this line are one sentence, so the count of owners and the
		// work they finished cannot read two ways.
		expect(HISTORY_LINE_JS).toBe(String(historyLine));
		expect(HISTORY_OWNER_JS).toBe(String(isHistoryOwner));
		// The history row compares two labels through the shared helper, which the page must then
		// hold too: a body calling a name its fragment lacks is a `ReferenceError` on the Team tab,
		// and no static check over the bundle knows a string is a function.
		expect(HISTORY_OWNER_JS).toContain("sameWord(");
		// The page holds the word comparison and the identity join together: `sameWho` calls `sameWord`.
		expect(SAME_WHO_JS).toContain(String(sameWord));
	});

	test("answers what the module answers, with `plural` and `sameWord` in the fragment's scope", () => {
		// The body calls `plural` rather than carrying a second wording for `1 owner`, the same
		// way the fragment it is spliced into holds one `plural` for the whole page.
		const browserLine = new Function("plural", `return (${HISTORY_LINE_JS});`)(plural) as (
			owners: number,
			done: number,
		) => string;
		const browserPlural = new Function(`return (${PLURAL_JS});`)() as (count: number, noun: string) => string;
		expect(browserLine(1, 1)).toBe(historyLine(1, 1));
		expect(browserLine(2, 3)).toBe("2 owners with no record · 3 done");
		expect(historyLine(1, 1)).toContain(browserPlural(1, "owner"));
		const browserHistory = new Function("sameWord", `return (${HISTORY_OWNER_JS});`)(sameWord) as (
			id: string | undefined,
			label: string,
			held: number,
			roster: readonly RosterLabel[] | undefined,
		) => boolean;
		for (const [id, label, held, roster] of [
			[undefined, "billing-old", 0, []],
			[undefined, "billing-core", 0, [{ label: "billing-core" }]],
			["s-core", "billing-old", 0, [{ id: "s-core", label: "renamed" }]],
			[undefined, "billing-old", 2, []],
			[undefined, "billing-old", 0, undefined],
		] as const) {
			expect(browserHistory(id, label, held, roster)).toBe(isHistoryOwner(id, label, held, roster));
		}
	});
});
