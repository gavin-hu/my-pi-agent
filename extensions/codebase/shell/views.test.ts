/**
 * The table the whole page is built from: one row per view, and the one path rule.
 *
 * Two things are worth a case and a third is worth a sentence. The rows are literals — no
 * imports — because both routers read them and neither may pull a drawing in with them; the
 * legacy prefixes are what every old link still arrives on, so they may not be tidied away; and
 * `viewHref` is the only place a view's path meets the page's prefix, which is what lets the
 * aliases translate against the same rule instead of a second copy of it.
 */

import { describe, expect, test } from "bun:test";
import { BROWSE, CODEBASE, CODEBASE_NARROW_PX, diffHref, REVIEW, VIEWS, viewHref } from "./views.ts";

describe("the codebase page and its views", () => {
	test("names one page and two views, each with its own path and its own script", () => {
		expect(CODEBASE.prefix).toBe("/codebase");
		expect(VIEWS.map((view) => view.id)).toEqual(["browse", "review"]);
		// The tree is the page's root, so its path is empty rather than "/" — a prefix joined by
		// hand would spell `//` the moment a caller appended a slash.
		expect(BROWSE.path).toBe("");
		expect(REVIEW.path).toBe("review");
		expect([BROWSE.client, REVIEW.client]).toEqual(["/browse.js", "/review.js"]);
	});

	test("keeps the prefix each view used to be served on, because links still arrive on it", () => {
		expect(VIEWS.map((view) => view.legacy)).toEqual(["/files", "/review"]);
	});

	test("puts a view's path under the page's one prefix, with or without a rest", () => {
		expect(viewHref(BROWSE)).toBe("/codebase");
		expect(viewHref(REVIEW)).toBe("/codebase/review");
		expect(viewHref(BROWSE, "browse/src")).toBe("/codebase/browse/src");
		// A caller may hand in a leading slash; the rule is the join, not the caller's spelling.
		expect(viewHref(REVIEW, "/7")).toBe("/codebase/review/7");
		expect(viewHref(REVIEW, "")).toBe("/codebase/review");
	});

	test("answers a file's diff at the review page, narrowed to that file", () => {
		// The crossing from the tree to the drawing that reads it: a query, because a review's page is
		// one page for the comparison and `file=` is how it narrows without minting a second review.
		expect(diffHref("src/a b.ts")).toBe("/codebase/review/new?file=src%2Fa+b.ts");
		expect(diffHref("src/a b.ts", 12)).toBe("/codebase/review/new?file=src%2Fa+b.ts&line=12");
		// A line that is not a line is dropped rather than sent as zero.
		expect(diffHref("a.ts", 0)).toBe("/codebase/review/new?file=a.ts");
	});

	test("folds the rail at one width, the wider of the two the drawings had", () => {
		// A diff is read across, so the review's 900 wins over the tree's 860: the rail folds once.
		expect(CODEBASE_NARROW_PX).toBe(900);
	});
});
