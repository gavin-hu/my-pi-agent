/**
 * The tool renderings as posting cards (dev tooling).
 *
 * The full-page gallery is one 1:8.7 strip, and a feed crops an image of that shape at 4:5, so
 * most of it never renders in-feed and a reader cannot zoom it. A card is the same blocks split
 * into a page a post can attach: the text drawn at 20px on a card 1312 px wide — the width X
 * shows a single image at — so nothing is scaled down on the way, and the height capped at 4:5,
 * the tallest portrait a timeline shows uncropped.
 *
 * Every vertical measure of a card is a whole row, so a card's height *is* its row count: the
 * split is computed from `Rendering["lines"]` in no browser at all, and `cardHtml` builds the
 * page from the same constants. Pure — this module draws and splits; `index.ts` captures.
 */

import { ansiLinesToHtml } from "../ansi-html.ts";
import { escapeHtml } from "../../lib/kernel/core/escape.ts";
import { pageColors } from "../theme.ts";
import { GALLERY_GROUPS, type GalleryGroup } from "./fixtures/index.ts";
import type { Rendering } from "./index.ts";

/** The text size a card draws at, against the gallery's 13px. */
export const POST_FONT_PX = 20;
/** One text row: `POST_FONT_PX` on 28px leading. */
export const POST_ROW_PX = 28;
/** Padding: exactly two rows at the top and two at the bottom. */
export const POST_PAD_PX = 2 * POST_ROW_PX;
/** The head: a two-row title, a two-row note, and a one-row rule. */
export const POST_HEAD_ROWS = 5;
/** Height over width: 5/4 is the tallest portrait a timeline shows uncropped. */
export const POST_CAP = 5 / 4;
/** One column of the card's monospace, which is what a card's width is measured in. */
export const POST_COLUMN_PX = 12;
/** The columns a card wraps at. */
export const POST_COLUMNS = 100;

/** The pixel width of a card wrapping `width` columns: the text, then the padding. */
export function cardWidthPx(width = POST_COLUMNS): number {
	return width * POST_COLUMN_PX + 2 * POST_PAD_PX;
}

/**
 * The rows a card may spend on blocks: the 4:5 cap, less the page's padding and its head.
 *
 * At the default 100 columns that is 49 rows — a 1312 px card capped at 1640 px of height.
 */
export function cardRows(width = POST_COLUMNS): number {
	return Math.floor((POST_CAP * cardWidthPx(width)) / POST_ROW_PX) - 4 - POST_HEAD_ROWS;
}

/**
 * The rows one block costs: the gap above it, its caption, and its body.
 *
 * The gap is part of the block rather than a margin on the one before it, so a card's height is
 * the sum of its blocks and nothing else — which is what lets a split be arithmetic.
 */
export function blockRows(rendering: Rendering, width: number): number {
	return 2 + rendering.lines(width).length;
}

/** One card: the blocks it draws, and where it sits in its group. */
export interface PostCard {
	/** The file stem, for example `01-transcript` or `03-package-2`. */
	name: string;
	/** The section it belongs to, whose title and note head the card. */
	group: GalleryGroup;
	/** The 1-based part, and how many parts the group takes. */
	part: number;
	parts: number;
	items: readonly Rendering[];
	/** A block too tall for a card on its own: a split never cuts one, so the run names it. */
	oversize: readonly { name: string; rows: number }[];
}

/** One row set the split produced, before it is numbered. */
interface Packed {
	group: GalleryGroup;
	items: Rendering[];
	rows: number;
	oversize: { name: string; rows: number }[];
}

/**
 * The gallery split into cards, in gallery order, one image per part of a group.
 *
 * A block is never cut in two: a page is filled until the next block would pass `cardRows`, and a
 * block that cannot fit alone still gets a card of its own and is recorded as `oversize`, so the
 * set covers every block exactly once whatever the fixtures do.
 */
export function postCards(items: readonly Rendering[], width = POST_COLUMNS): PostCard[] {
	const budget = cardRows(width);
	const packed: Packed[] = [];
	for (const group of GALLERY_GROUPS) {
		let current: Packed = { group, items: [], rows: 0, oversize: [] };
		packed.push(current);
		for (const item of items.filter((rendering) => rendering.group === group.key)) {
			const rows = blockRows(item, width);
			if (current.items.length > 0 && current.rows + rows > budget) {
				current = { group, items: [], rows: 0, oversize: [] };
				packed.push(current);
			}
			if (rows > budget) current.oversize.push({ name: item.name, rows });
			current.items.push(item);
			current.rows += rows;
		}
	}
	const cards = packed.filter((page) => page.items.length > 0);
	const totals = new Map<GalleryGroup["key"], number>();
	for (const card of cards) totals.set(card.group.key, (totals.get(card.group.key) ?? 0) + 1);
	const seen = new Map<GalleryGroup["key"], number>();
	return cards.map((card, index) => {
		const part = (seen.get(card.group.key) ?? 0) + 1;
		seen.set(card.group.key, part);
		const parts = totals.get(card.group.key) ?? 1;
		// The numbering runs over the whole set, so a reader attaching four of them has an order.
		const suffix = parts > 1 ? `-${part}` : "";
		return {
			name: `${String(index + 1).padStart(2, "0")}-${card.group.key}${suffix}`,
			group: card.group,
			part,
			parts,
			items: card.items,
			oversize: card.oversize,
		};
	});
}

/** One labelled block: the gallery's figure, which a card draws unchanged. */
export function figureHtml(rendering: Rendering, width: number): string {
	const body = ansiLinesToHtml(rendering.lines(width));
	return `<figure class="block"><figcaption>${escapeHtml(rendering.name)}<span>${escapeHtml(rendering.label)}</span></figcaption><pre>${body}</pre></figure>`;
}

/**
 * One card as a page: its group and part, its note, and its blocks.
 *
 * Every measure below is a multiple of `POST_ROW_PX` and carries no margin outside its own box,
 * so the document's height is `(4 + POST_HEAD_ROWS + sum of blockRows) * POST_ROW_PX` — the row
 * count the split was computed from.
 */
export function cardHtml(card: PostCard, width = POST_COLUMNS): string {
	const part = card.parts > 1 ? ` · ${card.part} / ${card.parts}` : "";
	const head = [
		`<h1>${escapeHtml(card.group.title)}${part}</h1>`,
		`<p class="note">${escapeHtml(card.group.note)}</p>`,
		'<div class="rule"></div>',
	].join("\n");
	const blocks = card.items.map((item) => figureHtml(item, width)).join("\n");
	return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>${escapeHtml(card.name)}</title>
<style>
	:root { color-scheme: dark; }
	html, body { margin: 0; background: ${pageColors.background}; color: ${pageColors.text}; }
	body { font: ${POST_FONT_PX}px/${POST_ROW_PX}px ui-monospace, "SF Mono", Menlo, Consolas, monospace; }
	main { padding: ${POST_PAD_PX}px; }
	h1 { margin: 0; height: ${2 * POST_ROW_PX}px; line-height: ${2 * POST_ROW_PX}px;
		font-size: ${Math.round(POST_FONT_PX * 1.3)}px; font-weight: 600; color: #58a6ff; }
	.note { margin: 0; height: ${2 * POST_ROW_PX}px; line-height: ${POST_ROW_PX}px;
		font-size: ${Math.round(POST_FONT_PX * 0.8)}px; color: #8b949e; }
	.rule { height: ${POST_ROW_PX}px; border-bottom: 1px solid #484f58; box-sizing: border-box; }
	.block { margin: 0; padding-top: ${POST_ROW_PX}px; }
	figcaption { height: ${POST_ROW_PX}px; line-height: ${POST_ROW_PX}px;
		font-size: ${Math.round(POST_FONT_PX * 0.8)}px; color: #58a6ff; }
	figcaption span { color: #6e7681; margin-left: 8px; }
	pre { margin: 0; white-space: pre; font: inherit; width: ${width}ch; }
</style></head>
<body><main>${head}
${blocks}
</main></body></html>`;
}
