/**
 * The plan review's modal focus: native dialogs, a click inside that cannot strand focus on
 * the body, a ring when the keyboard opens one, and safe return focus on close.
 *
 * The `web-*.test.ts` suites hold the router and the bundle as text; this drives the shipped
 * page in a real browser so the native `showModal()` contract is exercised rather than described.
 * Where the machine has no browser the suite skips, naming `PI_CHROME`.
 */

import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Page } from "playwright-core";
import { type TestBrowser } from "../../../../../test/helpers/browser.ts";
import {
	launchReviewBrowser,
	mountReview,
	openReview,
	REVIEW_CHROME,
	REVIEW_PAGE,
	REVIEW_PAINT_MS,
} from "../../../../../test/helpers/plan-browser.ts";

let browser: TestBrowser;

/** The sliver of a modal document this suite reads: a node's tag, containment and attributes. */
interface FocusElement {
	id?: string;
	tagName?: string;
	contains?(node: unknown): boolean;
	getAttribute(name: string): string | null;
}

interface FocusDocument {
	activeElement: FocusElement | null;
	documentElement: { getAttribute(name: string): string | null };
	getElementById(id: string): FocusElement | null;
}

/** The id of whatever has focus, or null when the body does. */
function activeId(page: Page): Promise<string | null> {
	return page.evaluate(() => {
		const doc = (globalThis as unknown as { document: FocusDocument }).document;
		const active = doc.activeElement;
		const id = active?.getAttribute("id") ?? null;
		return id === "" ? null : id;
	});
}

/** Whether focus sits inside a dialog, or on the dialog itself. */
function activeInside(page: Page, id: string): Promise<boolean> {
	return page.evaluate((dialogId) => {
		const doc = (globalThis as unknown as { document: FocusDocument }).document;
		const dialog = doc.getElementById(dialogId);
		const active = doc.activeElement;
		return !!(dialog && active && (active === dialog || dialog.contains?.(active)));
	}, id);
}

/** The ring a reader sees on the focused element: outline style and width. */
function ringOfActive(page: Page): Promise<{ style: string; width: string }> {
	return page.evaluate(() => {
		const view = globalThis as unknown as {
			document: FocusDocument;
			getComputedStyle(node: unknown): { outlineStyle: string; outlineWidth: string };
		};
		const style = view.getComputedStyle(view.document.activeElement);
		return { style: style.outlineStyle, width: style.outlineWidth };
	});
}

/** The modality the page recorded for its last input. */
function modality(page: Page): Promise<string | null> {
	return page.evaluate(() => {
		const doc = (globalThis as unknown as { document: FocusDocument }).document;
		return doc.documentElement.getAttribute("data-modality");
	});
}

/** The tag name of one dialog, which proves the page rendered the native element. */
function dialogTag(page: Page, id: string): Promise<string | null> {
	return page.evaluate((dialogId) => {
		const doc = (globalThis as unknown as { document: FocusDocument }).document;
		return doc.getElementById(dialogId)?.tagName ?? null;
	}, id);
}

describe.skipIf(REVIEW_CHROME === undefined)("the plan review's modal focus", () => {
	beforeAll(async () => {
		browser = await launchReviewBrowser();
	}, 30_000);

	afterAll(async () => {
		await browser?.close();
	}, 30_000);

	test("a pointer-opened dialog keeps focus inside after a click, and returns it on close", async () => {
		const local = await mountReview(REVIEW_PAGE);
		const page = await openReview(browser, local.url);
		try {
			await page.click('#plan .bf-block[data-line="1"] .bf-block__add');
			await page.fill(".bf-composer textarea", "a note");
			await page.click(".bf-composer .bf-btn--primary");
			await page.waitForSelector(".bf-composer", { state: "detached", timeout: REVIEW_PAINT_MS });
			await page.click("#save");
			await page.waitForSelector("#confirm-dialog:not([hidden])", { timeout: REVIEW_PAINT_MS });
			expect(await dialogTag(page, "confirm-dialog")).toBe("DIALOG");
			expect(await modality(page)).toBe("pointer");
			// Keep reviewing is the safe default the runtime focuses.
			expect(await activeId(page)).toBe("confirm-cancel");

			// Clicking inside the dialog's prose used to blur focus to body; focus must stay inside.
			await page.click("#confirm-body");
			expect(await activeInside(page, "confirm-dialog")).toBe(true);
			await page.keyboard.press("Tab");
			expect(await activeInside(page, "confirm-dialog")).toBe(true);
			await page.keyboard.press("Shift+Tab");
			expect(await activeInside(page, "confirm-dialog")).toBe(true);

			await page.keyboard.press("Escape");
			expect(await page.isVisible("#confirm-dialog")).toBe(false);
			expect(await activeId(page)).toBe("save");
		} finally {
			await local.close();
		}
	});

	test("a keyboard-opened dialog shows a ring on its initial focus and returns to a safe target", async () => {
		const local = await mountReview(REVIEW_PAGE);
		const page = await openReview(browser, local.url);
		try {
			await page.keyboard.press("a");
			await page.waitForSelector("#approve-dialog:not([hidden])", { timeout: REVIEW_PAINT_MS });
			expect(await modality(page)).toBe("keyboard");
			expect(await activeId(page)).toBe("approve-cancel");
			const ring = await ringOfActive(page);
			expect(ring.style).toBe("solid");
			expect(ring.width).not.toBe("0px");

			// A keyboard open from the page body falls back to the focusable main pane.
			await page.keyboard.press("Escape");
			expect(await page.isVisible("#approve-dialog")).toBe(false);
			expect(await activeId(page)).toBe("plan-main");

			// Refine puts focus in its textarea, also ringed while the reader is on the keyboard.
			await page.keyboard.press("r");
			await page.waitForSelector("#refine-dialog:not([hidden])", { timeout: REVIEW_PAINT_MS });
			expect(await activeId(page)).toBe("refine-text");
			const textRing = await ringOfActive(page);
			expect(textRing.style).toBe("solid");
			expect(textRing.width).not.toBe("0px");
			await page.keyboard.press("Escape");
			expect(await page.isVisible("#refine-dialog")).toBe(false);
			expect(await activeId(page)).toBe("plan-main");
		} finally {
			await local.close();
		}
	});

	test("the shared key sheet opens as a native dialog with Close focused", async () => {
		const local = await mountReview(REVIEW_PAGE);
		const page = await openReview(browser, local.url);
		try {
			await page.keyboard.press("?");
			await page.waitForSelector("#keys-dialog:not([hidden])", { timeout: REVIEW_PAINT_MS });
			expect(await dialogTag(page, "keys-dialog")).toBe("DIALOG");
			expect(await activeId(page)).toBe("keys-close");
			expect(await modality(page)).toBe("keyboard");
			await page.keyboard.press("Tab");
			expect(await activeInside(page, "keys-dialog")).toBe(true);
			await page.keyboard.press("Shift+Tab");
			expect(await activeInside(page, "keys-dialog")).toBe(true);
			await page.keyboard.press("Escape");
			expect(await page.isVisible("#keys-dialog")).toBe(false);
		} finally {
			await local.close();
		}
	});
});
