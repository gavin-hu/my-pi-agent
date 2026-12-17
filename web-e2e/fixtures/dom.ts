/**
 * The DOM a team e2e suite reads the shipped page through, and the two page gestures the suites
 * share. The project's TypeScript has no DOM lib, so a predicate handed to Playwright reaches the
 * document through these declared shapes rather than a global DOM type.
 */

import type { Page } from "@playwright/test";

/** The sliver of the document a predicate reads, reached by name inside its own body. */
export interface Doc {
	querySelector(selector: string): ElementLike | null;
	querySelectorAll(selector: string): ArrayLike<ElementLike>;
	getElementById(id: string): ElementLike | null;
	/** What the tab strip shows: the page's own name, once a frame has painted it. */
	title: string;
}

export interface ElementLike {
	textContent: string | null;
	hidden: boolean;
	scrollWidth: number;
	clientWidth: number;
	getAttribute(name: string): string | null;
	lastElementChild: ElementLike | null;
}

/** Whether an element the page hides with the `hidden` attribute is hidden. */
export async function hidden(page: Page, selector: string): Promise<boolean> {
	return page.$eval(selector, (node) => (node as unknown as ElementLike).hidden);
}

/** The id of whatever has focus. */
export async function focusedId(page: Page): Promise<string> {
	return page.evaluate(
		() =>
			(
				globalThis as unknown as { document: { activeElement: ElementLike | null } }
			).document.activeElement?.getAttribute("id") ?? "",
	);
}

/** The class list of whatever has focus, when the element has no id of its own. */
export async function focusedClass(page: Page): Promise<string> {
	return page.evaluate(
		() =>
			(
				globalThis as unknown as { document: { activeElement: ElementLike | null } }
			).document.activeElement?.getAttribute("class") ?? "",
	);
}

/** Wait until the page has painted twice: once for the change just made, once for the layout behind it. */
export async function drawn(page: Page): Promise<void> {
	await page.evaluate(
		() =>
			new Promise<void>((resolve) => {
				const frame = (globalThis as unknown as { requestAnimationFrame(run: () => void): void }).requestAnimationFrame;
				frame(() => frame(() => resolve()));
			}),
	);
}

/** Type into the quick open and close it, keeping the query: the narrowed board every assertion reads. */
export async function typeFilter(page: Page, text: string): Promise<void> {
	const open = await page.evaluate(
		() => (globalThis as unknown as { bfBoard?: { paletteOpen?: () => boolean } }).bfBoard?.paletteOpen?.() ?? false,
	);
	if (!open) await page.click("#board-quick-open");
	await page.fill("#board-filter", text);
	await page.keyboard.press("Escape");
}

/** A box a reader sees, in CSS pixels. */
interface Box {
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
 * The left edge of each line box the element's text laid out — one number per folded row.
 *
 * A range over the row's contents answers in inline fragments, not line boxes, so the rects are
 * grouped by their top edge and each group's leftmost is the line box's start.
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

/** The left edge of the element's own box: the plane it paints, where `contentLeft` reads its ink. */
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
 * The fallback from the isolate to the element carrying it is here rather than in the case: a page
 * that lost its `bdi` must fail on where the glyph is, not on a missing element.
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

/** Whether the element at `selector` holds a descendant matching `descendant`. */
export async function holds(page: Page, selector: string, descendant: string): Promise<boolean> {
	return page.$eval(
		selector,
		(node, inner) => (node as unknown as { querySelector(name: string): unknown }).querySelector(inner) !== null,
		descendant,
	);
}

/** The element's text, trimmed of the whitespace a template adds around a line. */
export async function textOf(page: Page, selector: string): Promise<string> {
	return page.$eval(selector, (node) => (node.textContent ?? "").trim());
}
