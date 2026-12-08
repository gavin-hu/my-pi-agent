/**
 * The posting cards: the split, the box, and the page.
 *
 * A card is arithmetic before it is a picture — its height is a row count and its width is a
 * column count — so everything here is checked without a browser. What the picture itself has to
 * prove (legible text, a real 4:5 image) is read back from `assets/tool-posts/` by hand, because a
 * PNG's glyphs are not a fact a suite can assert.
 */

import { describe, expect, test } from "bun:test";
import { FIXTURES, GALLERY_GROUPS } from "./fixtures/index.ts";
import { renderings, type Rendering } from "./index.ts";
import {
	POST_CAP,
	POST_COLUMNS,
	POST_HEAD_ROWS,
	POST_PAD_PX,
	POST_ROW_PX,
	blockRows,
	cardHtml,
	cardRows,
	cardWidthPx,
	postCards,
} from "./tool-post.ts";

/** The rows a card spends: its padding, its head, and its blocks. */
function rowsOf(card: { items: readonly Rendering[] }, width = POST_COLUMNS): number {
	return 4 + POST_HEAD_ROWS + card.items.reduce((rows, item) => rows + blockRows(item, width), 0);
}

/** A rendering of `rows` lines, for a block no card can hold. */
function tall(rows: number): Rendering {
	return { name: "tall", group: "package", label: "a block taller than a card", lines: () => Array(rows).fill("x") };
}

describe("the split", () => {
	test("every rendering lands on exactly one card, in gallery order", () => {
		const cards = postCards(renderings());
		const drawn = cards.flatMap((card) => card.items.map((item) => item.name));
		expect(drawn).toEqual(FIXTURES.map((fixture) => fixture.name));
		expect(new Set(drawn).size).toBe(drawn.length);
	});

	test("no card is empty, and each names its group and its part", () => {
		const cards = postCards(renderings());
		for (const card of cards) {
			expect(card.items.length, card.name).toBeGreaterThan(0);
			expect(GALLERY_GROUPS.map((group) => group.key)).toContain(card.group.key);
			expect(card.part).toBeGreaterThan(0);
			expect(card.part).toBeLessThanOrEqual(card.parts);
		}
		// A group's parts count the cards it took, so the last part is the count.
		for (const group of GALLERY_GROUPS) {
			const parts = cards.filter((card) => card.group.key === group.key);
			for (const card of parts) expect(card.parts, card.name).toBe(parts.length);
		}
	});

	test("a card is filled without passing its budget, and a block is never cut", () => {
		const cards = postCards(renderings());
		const budget = cardRows();
		for (const card of cards) {
			if (card.oversize.length > 0) continue;
			expect(rowsOf(card) - 4 - POST_HEAD_ROWS, card.name).toBeLessThanOrEqual(budget);
		}
	});

	test("a block taller than a card takes a card of its own, and is named", () => {
		const cards = postCards([tall(cardRows() + 1)]);
		expect(cards).toHaveLength(1);
		expect(cards[0]?.items).toHaveLength(1);
		expect(cards[0]?.oversize).toEqual([{ name: "tall", rows: cardRows() + 3 }]);
	});

	test("the same renderings split the same way twice", () => {
		const once = postCards(renderings()).map((card) => `${card.name}:${card.items.map((item) => item.name).join(",")}`);
		const twice = postCards(renderings()).map(
			(card) => `${card.name}:${card.items.map((item) => item.name).join(",")}`,
		);
		expect(twice).toEqual(once);
	});
});

describe("the box", () => {
	test("the default card is the width X shows an image at, and stops at 4:5", () => {
		// 100 columns of 20px monospace, plus the page's padding: the width the text is read at.
		expect(cardWidthPx()).toBe(1312);
		expect(POST_PAD_PX).toBe(2 * POST_ROW_PX);
		for (const width of [46, 80, POST_COLUMNS, 120]) {
			const height = (4 + POST_HEAD_ROWS + cardRows(width)) * POST_ROW_PX;
			expect(height, `${width} columns`).toBeLessThanOrEqual(POST_CAP * cardWidthPx(width));
		}
	});

	test("a full card is a real 4:5 image at 2x", () => {
		// The capture is 2x, so a full card is 2624 px wide and at most 3280 px tall: taller than
		// that is the crop a timeline takes, and the split is what keeps a card under it.
		const rows = 4 + POST_HEAD_ROWS + cardRows();
		const height = rows * POST_ROW_PX;
		expect(cardWidthPx() * 2).toBe(2624);
		expect(height).toBe(1624);
		expect(height * 2).toBeLessThanOrEqual(3280);
	});

	test("every card a set draws is inside the cap", () => {
		for (const card of postCards(renderings())) {
			expect(rowsOf(card) * POST_ROW_PX, card.name).toBeLessThanOrEqual(POST_CAP * cardWidthPx());
		}
	});
});

describe("the page", () => {
	const cards = postCards(renderings());

	test("a card heads its group, names its part, and carries its note", () => {
		const card = cards.find((item) => item.parts > 1);
		expect(card, "no group took more than one card").toBeDefined();
		if (card === undefined) return;
		const html = cardHtml(card);
		expect(html).toContain(`${card.group.title} · ${card.part} / ${card.parts}`);
		expect(html).toContain(card.group.note);
		expect(html).toContain(`<title>${card.name}</title>`);
	});

	test("a card draws one block per rendering it holds, and nothing else", () => {
		const html = cardHtml(cards[0] as (typeof cards)[number]);
		expect(html.match(/<figure class="block">/g)).toHaveLength(cards[0]?.items.length ?? 0);
		for (const item of cards[0]?.items ?? []) expect(html).toContain(item.name);
	});

	test("every vertical measure is the row the split was computed from", () => {
		const html = cardHtml(cards[0] as (typeof cards)[number]);
		expect(html).toContain(`padding: ${POST_PAD_PX}px`);
		expect(html).toContain(`padding-top: ${POST_ROW_PX}px`);
		expect(html).toContain(`height: ${POST_ROW_PX}px`);
		expect(html).toContain(`height: ${2 * POST_ROW_PX}px`);
		expect(html).toContain(`font: 20px/${POST_ROW_PX}px`);
		expect(html).toContain(`width: ${POST_COLUMNS}ch`);
	});
});
