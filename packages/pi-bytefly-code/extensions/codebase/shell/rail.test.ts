/**
 * The one rail: two shapes, four cells, one head.
 *
 * The suite pins the things a shared row can get wrong — a cell that only one shape fills, an
 * attribute a shape is read by going missing, and a head whose two controls share an id — rather
 * than the exact markup, which the browser suites read in a real document.
 */

import { describe, expect, test } from "bun:test";
import { RAIL_CSS, railHead, railList, railRow, statusWord } from "./rail.ts";

describe("the page's one rail row", () => {
	test("draws the tree's shape: a glyph mark, a name, and one line a reader can read", () => {
		const html = String(
			railRow({
				path: "src/deep",
				kind: "dir",
				mark: "▸",
				name: "deep/",
				href: "/code/browse/src/deep",
				open: true,
			}),
		);
		expect(html).toContain('class="cb-rail-row"');
		expect(html).toContain('data-kind="dir"');
		expect(html).toContain('data-open="true"');
		// The caret is the list item's, beside this row and not in it: a cell for it is what pushed every
		// folder's name to the rail's right edge (#1640).
		expect(html).not.toContain("cb-rail-row__tw");
		expect(html).toContain('<span class="cb-rail-row__name">deep/</span>');
		// A tree row has no state, no totals and no second line: the indent is the nested list's.
		expect(html).not.toContain("data-state");
		expect(html).not.toContain("cb-rail-row__meta");
		expect(html).not.toContain("cb-rail-row__sub");
	});

	test("draws the diff's shape: a status mark, a state, and its totals", () => {
		const html = String(
			railRow({
				path: "src/a.ts",
				kind: "change",
				state: "reviewed",
				mark: "M",
				name: "a.ts",
				dir: "src",
				meta: { add: 3, del: 1 },
				href: "#rv-file-0",
				current: true,
				note: "a.ts — reviewed",
			}),
		);
		expect(html).toContain('data-kind="change"');
		expect(html).toContain('data-state="reviewed"');
		expect(html).toContain('aria-current="true"');
		expect(html).toContain('<span class="cb-rail-row__dir" dir="rtl"><bdi>src</bdi></span>');
		expect(html).toContain('<span class="cb-rail-row__add">+3</span>');
		expect(html).toContain('<span class="cb-rail-row__del">−1</span>');
		// The totals ride the directory's line, so the name owns the first one; and there is no third
		// column and no depth for a flat list to fill.
		expect(html).toMatch(/cb-rail-row__sub"><span class="cb-rail-row__dir".*cb-rail-row__meta/);
		expect(html).not.toContain("data-depth");
		expect(html).not.toContain("cb-rail-row__tw");
	});

	test("prints only a non-zero side of the totals, and both zeros for a mode-only change", () => {
		const added = String(
			railRow({
				path: "a.ts",
				kind: "change",
				mark: "A",
				name: "a.ts",
				meta: { add: 4, del: 0 },
				href: "#rv-file-0",
			}),
		);
		expect(added).toContain('<span class="cb-rail-row__add">+4</span>');
		expect(added).not.toContain("cb-rail-row__del");
		const deleted = String(
			railRow({
				path: "b.ts",
				kind: "change",
				mark: "D",
				name: "b.ts",
				meta: { add: 0, del: 3 },
				href: "#rv-file-1",
			}),
		);
		expect(deleted).not.toContain("cb-rail-row__add");
		expect(deleted).toContain('<span class="cb-rail-row__del">−3</span>');
		// A mode-only change has neither side, and says so explicitly rather than leaving the cell empty.
		const mode = String(
			railRow({
				path: "c.ts",
				kind: "change",
				mark: "M",
				name: "c.ts",
				meta: { add: 0, del: 0 },
				href: "#rv-file-2",
			}),
		);
		expect(mode).toContain('<span class="cb-rail-row__add">+0</span>');
		expect(mode).toContain('<span class="cb-rail-row__del">−0</span>');
	});

	test("escapes every value a path can carry, because a path is a reader's text", () => {
		const html = String(
			railRow({
				path: 'a"b<c>.ts',
				kind: "file",
				mark: "·",
				name: 'a"b<c>.ts',
				href: "/code/view/a%22b%3Cc%3E.ts",
			}),
		);
		expect(html).toContain("a&quot;b&lt;c&gt;.ts");
		expect(html).not.toContain('data-path="a"b');
	});

	test("says the mark's kind to a reader, and a row given no word is the row it already was", () => {
		const plain = String(railRow({ path: "a.ts", kind: "change", mark: "M", name: "a.ts", href: "#rv-file-0" }));
		// A row that passes no word spends no span on one, so every caller that predates the field is unmoved.
		expect(plain).not.toContain("sr-only");
		const said = String(
			railRow({
				path: "limits.ts",
				kind: "change",
				mark: "A",
				markLabel: "added",
				name: "limits.ts",
				href: "#rv-file-0",
			}),
		);
		// The word sits beside the hidden mark, so the link's own name opens with the kind: "added limits.ts".
		expect(said).toContain(
			'<span class="cb-rail-row__mark" aria-hidden="true">A</span><span class="sr-only">added</span>',
		);
	});

	test("words every letter git can give, and never guesses at one it does not know", () => {
		expect(["M", "A", "D", "R", "C", "T", "U", "?"].map(statusWord)).toEqual([
			"modified",
			"added",
			"deleted",
			"renamed",
			"copied",
			"type changed",
			"unmerged",
			"untracked",
		]);
		expect(statusWord("X")).toBe("changed");
	});

	test("lists the rows under one name, in the order the shape gave them", () => {
		const list = String(
			railList(
				[
					{ path: "a", kind: "file", mark: "·", name: "a", href: "/a" },
					{ path: "b", kind: "file", mark: "·", name: "b", href: "/b" },
				],
				"Files",
			),
		);
		expect(list).toContain('<nav class="cb-rail-list" aria-label="Files">');
		expect(list.indexOf("/a")).toBeLessThan(list.indexOf("/b"));
	});
});

describe("the rail's one head", () => {
	test("gives the field and the strip different ids, so neither control steers the other", () => {
		const html = String(railHead({ count: "3 of 7 files" }));
		expect(html).toContain('id="cb-filter"');
		expect(html).toContain('id="cb-filter-mode"');
		// All | Changed | Commented, from the kit's filter mode: a group of pressed buttons.
		expect(html).toContain('id="cb-filter-mode-all"');
		expect(html).toContain('id="cb-filter-mode-changed"');
		expect(html).toContain('id="cb-filter-mode-commented"');
		expect(html).toContain('aria-pressed="true"');
	});

	test("states the count, and the progress only where a view has one", () => {
		const tree = String(railHead({ count: "24 entries" }));
		expect(tree).toContain("24 entries");
		expect(tree).not.toContain("cb-progress");
		const diff = String(railHead({ count: "3 of 7 files", progress: "2 of 7 reviewed" }));
		expect(diff).toContain('id="cb-progress"');
		expect(diff).toContain("2 of 7 reviewed");
	});

	test("announces the progress when it changes, and never the count the filter rewrites", () => {
		const html = String(railHead({ count: "3 of 7 files", progress: "2 of 7 reviewed" }));
		expect(html).toContain(
			'<span class="cb-rail-head__facts"><span class="cb-rail-head__progress" id="cb-progress" aria-live="polite">2 of 7 reviewed</span><span class="cb-rail-head__count" id="cb-count">3 of 7 files</span></span>',
		);
		// The count still updates for a reader who navigates to it; only the live region goes, because the
		// filter rewrites it on every keystroke (#1761).
		expect(html).not.toContain('id="cb-count" aria-live');
		// Both facts sit on one row so the summary does not spend a line per number.
		expect(html).toContain('<span class="cb-rail-head__facts">');
		expect(RAIL_CSS).toContain(
			".cb-rail-head__facts{display:flex;align-items:baseline;flex-wrap:wrap;gap:var(--space-3)}",
		);
	});

	test("keeps a tree's count in the same facts row, without a progress", () => {
		const html = String(railHead({ count: "24 entries" }));
		expect(html).toContain(
			'<span class="cb-rail-head__facts"><span class="cb-rail-head__count" id="cb-count">24 entries</span></span>',
		);
	});
});
