/**
 * The table the whole page is built from: one row per view, and the one path rule.
 *
 * Two things are worth a case and a third is worth a sentence. The rows are literals — no
 * imports — because both routers read them and neither may pull a drawing in with them; a row
 * states where a view *is* and never where it used to be, because the page mounts one address and
 * keeps no alias; and `viewHref` is the only place a view's path meets the page's prefix, so no
 * router spells a path of its own.
 */

import { describe, expect, test } from "bun:test";
import {
	BROWSE,
	clientHref,
	CODEBASE,
	CODEBASE_NARROW_PX,
	diffHref,
	REVIEW,
	switchHref,
	VIEWS,
	viewHref,
} from "./views.ts";

describe("the codebase page and its views", () => {
	test("names one page and two views, each with its own path and its own script", () => {
		expect(CODEBASE.prefix).toBe("/code");
		expect(VIEWS.map((view) => view.id)).toEqual(["browse", "review"]);
		// The tree is the page's root, so its path is empty rather than "/" — a prefix joined by
		// hand would spell `//` the moment a caller appended a slash.
		expect(BROWSE.path).toBe("");
		expect(REVIEW.path).toBe("review");
		expect([BROWSE.client, REVIEW.client]).toEqual(["/browse.js", "/review.js"]);
	});

	test("keeps no second address for a view, because the page mounts one", () => {
		// The retired prefixes were a compatibility layer, and the page has none: a row that named
		// one would be a mount nothing serves.
		for (const view of VIEWS) expect(Object.keys(view)).not.toContain("legacy");
	});

	test("puts a view's path under the page's one prefix, with or without a rest", () => {
		expect(viewHref(BROWSE)).toBe("/code");
		expect(viewHref(REVIEW)).toBe("/code/review");
		expect(viewHref(BROWSE, "browse/src")).toBe("/code/browse/src");
		// A caller may hand in a leading slash; the rule is the join, not the caller's spelling.
		expect(viewHref(REVIEW, "/7")).toBe("/code/review/7");
		expect(viewHref(REVIEW, "")).toBe("/code/review");
	});

	test("answers the switch at each view's own door, not the page's root", () => {
		// `/code` is the landing: the one address that re-applies the view a reader last chose. A
		// switch pointed at it could be undone by the page it landed on, so each view is named by
		// its own id — the tree at `/code/browse`, the diff at `/code/review`.
		expect(switchHref(BROWSE)).toBe("/code/browse");
		expect(switchHref(REVIEW)).toBe("/code/review");
		// The tree's route stays the page's root: `viewHref` is what a route is built from.
		expect(viewHref(BROWSE)).toBe("/code");
	});

	test("puts each view's script on the page mount base, not inside a view namespace", () => {
		expect(clientHref(REVIEW)).toBe("/code/review.js");
		expect(clientHref(REVIEW, "/files")).toBe("/files/review.js");
		expect(clientHref(BROWSE)).toBe("/code/browse.js");
	});

	test("answers a file's diff at the review page, narrowed to that file", () => {
		// The crossing from the tree to the drawing that reads it: a query, because a review's page is
		// one page for the comparison and `file=` is how it narrows without minting a second review.
		expect(diffHref("src/a b.ts")).toBe("/code/review/new?file=src%2Fa+b.ts");
		expect(diffHref("src/a b.ts", 12)).toBe("/code/review/new?file=src%2Fa+b.ts&line=12");
		// A line that is not a line is dropped rather than sent as zero.
		expect(diffHref("a.ts", 0)).toBe("/code/review/new?file=a.ts");
	});

	test("folds the rail at one width, the wider of the two the drawings had", () => {
		// A diff is read across, so the review's 900 wins over the tree's 860: the rail folds once.
		expect(CODEBASE_NARROW_PX).toBe(900);
	});
});
