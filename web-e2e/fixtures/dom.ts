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
			(globalThis as unknown as { document: { activeElement: ElementLike | null } }).document.activeElement?.getAttribute(
				"id",
			) ?? "",
	);
}

/** The class list of whatever has focus, when the element has no id of its own. */
export async function focusedClass(page: Page): Promise<string> {
	return page.evaluate(
		() =>
			(globalThis as unknown as { document: { activeElement: ElementLike | null } }).document.activeElement?.getAttribute(
				"class",
			) ?? "",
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
