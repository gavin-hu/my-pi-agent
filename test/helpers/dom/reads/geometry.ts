/**
 * Where a glyph sits in its row, and how much of the row the text needs.
 *
 * A box is the one assertion a string cannot make: an rtl row moved a leading `/` to the visual end
 * while every `toContain` in the layer stayed green, so the reads below are the whole reason a
 * browser is spent at all. Each one is a single Playwright predicate with no free variables — the
 * predicate is serialized into the page, so a read that closed over a helper would arrive as
 * `undefined` — and each returns a plain value, never a node.
 *
 * The bound is not here. A tolerance belongs to the case that judges with it, where it is a named
 * constant beside the reason it holds; a read that decided what counts as "close enough" would be
 * asserting rather than measuring.
 */

import type { Page } from "playwright-core";

/** A box a reader sees, in CSS pixels. */
export interface Box {
	left: number;
	right: number;
	width: number;
	height: number;
}

/** The element's own slice, declared at the call site because this project has no DOM lib. */
interface Measurable {
	scrollWidth: number;
	clientWidth: number;
	getBoundingClientRect(): Box;
}

/** A row's box, and how far its content overflows it: a positive number is a clipped row. */
export async function rowBox(page: Page, selector: string): Promise<Box & { clipped: number }> {
	return page.$eval(selector, (node) => {
		const element = node as unknown as Measurable;
		const box = element.getBoundingClientRect();
		return {
			left: box.left,
			right: box.right,
			width: box.width,
			height: box.height,
			clipped: element.scrollWidth - element.clientWidth,
		};
	});
}

/**
 * The left edge of the glyph at `index` in the element's first text node.
 *
 * A range over one character is the only way to ask where that character was painted: the element's
 * own box says nothing about the order its text was laid out in, which is exactly what a `direction:
 * rtl` row changes.
 */
export async function glyphLeft(page: Page, selector: string, index: number): Promise<number> {
	return page.$eval(
		selector,
		(node, at) => {
			const element = node as unknown as {
				firstChild: { textContent: string } | null;
				ownerDocument: {
					createRange(): {
						setStart(node: unknown, offset: number): void;
						setEnd(node: unknown, offset: number): void;
						getBoundingClientRect(): { left: number };
					};
				};
			};
			const text = element.firstChild;
			if (text === null) throw new Error("glyphLeft needs an element with a text node");
			const range = element.ownerDocument.createRange();
			range.setStart(text, at);
			range.setEnd(text, at + 1);
			return range.getBoundingClientRect().left;
		},
		index,
	);
}

/**
 * The left edge of each line box the element's text laid out — one number per folded row.
 *
 * A row that folds into three visual lines has three line boxes, and where each one starts is the
 * only way to ask whether the continuation resumed on the column the row began on: the element's own
 * box says nothing about its inner line boxes, and `contentLeft` returns the union's left edge, which
 * a row that hangs into a gutter reports as the gutter's.
 *
 * A range over the row's contents answers in inline fragments, not line boxes — one rect per
 * highlighted span per line, in the order the spans were painted — so the rects are grouped by their
 * top edge and each group's leftmost is the line box's start.
 */
export async function lineLefts(page: Page, selector: string): Promise<number[]> {
	return page.$eval(selector, (node) => {
		const element = node as unknown as {
			ownerDocument: {
				createRange(): {
					selectNodeContents(node: unknown): void;
					getClientRects(): ArrayLike<{ left: number; top: number }>;
				};
			};
		};
		const range = element.ownerDocument.createRange();
		range.selectNodeContents(element);
		const rows = new Map<number, number>();
		Array.prototype.forEach.call(range.getClientRects(), (rect: { left: number; top: number }) => {
			const top = Math.round(rect.top);
			const left = rows.get(top);
			if (left === undefined || rect.left < left) rows.set(top, rect.left);
		});
		return [...rows.entries()].sort((a, b) => a[0] - b[0]).map((entry) => entry[1]);
	});
}

/** The left edge of everything the element laid out, which a clipped row puts outside its box. */
export async function contentLeft(page: Page, selector: string): Promise<number> {
	return page.$eval(selector, (node) => {
		const element = node as unknown as {
			ownerDocument: {
				createRange(): { selectNodeContents(node: unknown): void; getBoundingClientRect(): { left: number } };
			};
		};
		const range = element.ownerDocument.createRange();
		range.selectNodeContents(element);
		return range.getBoundingClientRect().left;
	});
}

/**
 * The left edge of the element's own box: the plane it paints, where `contentLeft` reads its ink.
 *
 * A box that bleeds and content that does not are one element apart, which is why the pair exists:
 * a fence hangs its plane into the gutter so its code starts on the column's edge.
 */
export async function boxLeft(page: Page, selector: string): Promise<number> {
	return page.$eval(selector, (node) => (node as unknown as Measurable).getBoundingClientRect().left);
}

/** One row's subject: what it says, and where its first and last glyph landed in the row. */
export interface Reading {
	text: string;
	title: string;
	first: number;
	last: number;
	/** The left edge of everything the row laid out, which a clipped row puts outside its box. */
	run: number;
	box: Box;
	clipped: number;
}

/**
 * Where a row's subject was painted, in one read.
 *
 * The fallback from the isolate to the element carrying it is here rather than in the case for the
 * reason the case exists: a page that lost its `bdi` must fail on where the glyph *is*, not on a
 * missing element. A suite that asked the page for the wrapper first would turn the defect this
 * file was written for into a null-check.
 */
export async function subjectReading(page: Page, selector: string): Promise<Reading> {
	return page.$eval(selector, (node) => {
		const span = node as unknown as {
			textContent: string | null;
			scrollWidth: number;
			clientWidth: number;
			firstChild: { textContent: string } | null;
			ownerDocument: {
				createRange(): {
					setStart(node: unknown, offset: number): void;
					setEnd(node: unknown, offset: number): void;
					selectNodeContents(node: unknown): void;
					getBoundingClientRect(): { left: number };
				};
			};
			querySelector(selector: string): unknown;
			getBoundingClientRect(): Box;
			getAttribute(name: string): string | null;
		};
		const label = (span.querySelector("bdi") ?? span) as typeof span;
		const text = label.firstChild === null ? "" : label.firstChild.textContent;
		const draft = span.ownerDocument.createRange();
		const glyph = (at: number): number => {
			draft.setStart(label.firstChild, at);
			draft.setEnd(label.firstChild, at + 1);
			return draft.getBoundingClientRect().left;
		};
		const run = span.ownerDocument.createRange();
		run.selectNodeContents(span);
		return {
			text,
			title: span.getAttribute("title") ?? "",
			first: glyph(0),
			last: glyph(text.length - 1),
			run: run.getBoundingClientRect().left,
			box: span.getBoundingClientRect(),
			clipped: span.scrollWidth - span.clientWidth,
		};
	});
}
