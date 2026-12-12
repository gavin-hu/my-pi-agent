/**
 * The burst a review send becomes: a count for the model, the rows for the drawer.
 *
 * The text the model reads is assembled by the drain now, from this count and the
 * command that expands it, so what is left here is what only this source knows —
 * how many notes came back, which rows they are, and which sends a settle removes.
 */

import { describe, expect, test } from "bun:test";
import { NOTICE_ROWS, NOTICE_ROW_CHARS, reviewBurst } from "./report.ts";

describe("the burst a send becomes", () => {
	test("counts the comments, not the sends, and anchors one row each", () => {
		const burst = reviewBurst([
			{ id: "r1", at: 1, comments: [{ rel: "a.ts", line: 4, body: "guard this" }] },
			{ id: "r2", at: 2, comments: [{ rel: "b.ts", line: 9, body: "and this" }] },
		]);
		expect(burst.source).toBe("code-review");
		expect(burst.count).toBe(2);
		expect(burst.headline).toBe("2 review comments sent");
		expect(burst.expand).toBe('`code_review` action "comments"');
		expect(burst.rows.map((row) => row.label)).toEqual(["a.ts:4", "b.ts:9"]);
		// The sends are what a settle removes, so those are the ids.
		expect(burst.ids).toEqual(["r1", "r2"]);
		// Never a wake: the page's dialog promises "at its next turn".
		expect(burst.wake).toBeUndefined();
	});

	test("names a span where the comment names one", () => {
		const burst = reviewBurst([{ id: "r1", at: 1, comments: [{ rel: "a.ts", line: 4, endLine: 9, body: "x" }] }]);
		expect(burst.rows[0]?.label).toBe("a.ts:4-9");
	});

	test("names the side a comment was written on, and only the old one", () => {
		// The tool prints both sides and a row only the old: the page anchors to the new
		// side unless the line was deleted, so `(new)` on every row is a word a reader
		// stops seeing.
		const burst = reviewBurst([
			{
				id: "r1",
				at: 1,
				comments: [
					{ rel: "a.ts", line: 4, side: "old", body: "gone" },
					{ rel: "a.ts", line: 9, side: "new", body: "kept" },
				],
			},
		]);
		expect(burst.rows.map((row) => row.label)).toEqual(["a.ts:4 (old)", "a.ts:9"]);
	});

	test("caps the rows at the drawer's budget and keeps the count whole", () => {
		const comments = Array.from({ length: NOTICE_ROWS + 3 }, (_, index) => ({
			rel: "a.ts",
			line: index + 1,
			body: `note ${index}`,
		}));
		const burst = reviewBurst([{ id: "r1", at: 1, comments }]);
		expect(burst.rows).toHaveLength(NOTICE_ROWS);
		expect(burst.count).toBe(NOTICE_ROWS + 3);
	});

	test("clips a long body and keeps a path to one line", () => {
		const burst = reviewBurst([
			{ id: "r1", at: 1, comments: [{ rel: "src/a b.ts", line: 1, body: `${"x".repeat(200)}\nsecond line` }] },
		]);
		const row = burst.rows[0];
		expect(row?.label).toBe("src/a b.ts:1");
		expect(row?.detail).not.toContain("\n");
		expect((row?.detail ?? "").length).toBeLessThanOrEqual(NOTICE_ROW_CHARS);
	});

	test("a single comment reads as one, not one comment's plural", () => {
		expect(reviewBurst([{ id: "r1", at: 1, comments: [{ rel: "a.ts", line: 1, body: "x" }] }]).headline).toBe(
			"1 review comment sent",
		);
	});

	test("the oldest send is the burst's age, so two sources order by what they owe", () => {
		expect(
			reviewBurst([
				{ id: "r1", at: 40, comments: [{ rel: "a.ts", line: 1, body: "x" }] },
				{ id: "r2", at: 10, comments: [{ rel: "b.ts", line: 1, body: "y" }] },
			]).at,
		).toBe(10);
	});
});
