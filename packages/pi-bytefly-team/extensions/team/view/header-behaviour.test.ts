/**
 * The card dialog's head, measured the way a layout defect has to be.
 *
 * Split from `dialog-behaviour.test.ts`, which is at its line budget, and from `run-row-behaviour`;
 * the question is its own: the head is one flex line, and whether the title gets the row depends on
 * arithmetic no rule can be read for. A declaration can be right while the row is still short — a
 * spacer creeping back into the markup, a narrower panel, a meta that grows a field — so the case
 * measures the boxes instead of the stylesheet.
 *
 * The app head's own row is measured the same way: the toolbar's two ends are arithmetic too, and a
 * group that both pack left reads as a cluster and a hole.
 *
 * It needs a browser; where the machine has none it skips, naming `PI_CHROME`.
 */

import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Page } from "playwright-core";
import {
	BOARD_CHROME as CHROME,
	BOARD_PAINT_MS as PAINT_MS,
	type BoardBrowser,
	drawn,
	openBoardBrowser,
	typeFilter,
} from "../../../../../test/helpers/board-browser.ts";
import type { ElementLike } from "../../../../../test/helpers/board-dom.ts";
import { seedWorkingBoard } from "../../../../../test/helpers/board-fixture.ts";
import { makeClock } from "../../../../../test/helpers/clock.ts";

/** A fixed clock: the page prints ages, and a test that read the wall clock would drift. */
const clock = makeClock(1_760_000_000_000);

/** The board the suite reads. */
let board: BoardBrowser;

/** The suite's one tab, its document reloaded for each case. */
const openPage = (): Promise<Page> => board.reuse();

/**
 * The meta drawn wider than this machine's font draws it, standing in for another family.
 *
 * The head's five spans are nowrap text with no floor of their own, so the font that draws them is
 * the one that used to decide how much of the row the title got: `--font-ui` leads with the macOS
 * family, and the same page on Linux took the title below half. Scaling the type is that wider
 * font, at a size every machine agrees on.
 */
const WIDER_META =
	"#card-dialog-id,#card-dialog-kind,#card-dialog-owner,#card-dialog-priority,#card-dialog-state{font-size:1.6em}";

/** One box, in the page's own coordinates. */
interface Box {
	clientWidth: number;
	scrollWidth: number;
	left: number;
	right: number;
}

/**
 * The title's box and the panel's corner, read in the page.
 *
 * Two boxes and not a style: the title can be told to grow and still be drawn short, and a close
 * that exists can still be drawn outside the panel it belongs to.
 */
const BOXES = (): { title: Box; close: Box; panel: Box; head: Box; content: number } => {
	const doc = globalThis as unknown as {
		document: { querySelector(selector: string): ElementLike | null };
		getComputedStyle(node: ElementLike): { paddingLeft: string; paddingRight: string };
	};
	const box = (selector: string): Box => {
		const node = doc.document.querySelector(selector) as unknown as {
			clientWidth: number;
			scrollWidth: number;
			getBoundingClientRect(): { left: number; right: number };
		} | null;
		if (node === null) throw new Error(`no ${selector} to measure`);
		const rect = node.getBoundingClientRect();
		return { clientWidth: node.clientWidth, scrollWidth: node.scrollWidth, left: rect.left, right: rect.right };
	};
	// The row the title is meant to own: the head's content box, its own padding taken out. The
	// threshold below is a share of this, so it travels with the panel's width and the head's spacing.
	const head = doc.document.querySelector(".board-dialog__head") as unknown as {
		clientWidth: number;
	} | null;
	if (head === null) throw new Error("no .board-dialog__head to measure");
	const style = doc.getComputedStyle(head as unknown as ElementLike);
	return {
		title: box("#card-dialog-title"),
		close: box("#card-dialog-close"),
		panel: box(".board-dialog__panel"),
		head: box(".board-dialog__head"),
		content: head.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight),
	};
};

describe.skipIf(CHROME === undefined)("the card dialog's head", () => {
	beforeAll(async () => {
		board = await openBoardBrowser({
			now: clock.now,
			seed: seedWorkingBoard,
			display: { repo: "my-pi-agent", root: "/Users/someone/my-pi-agent", where: "~/.pi/agent/board/head" },
		});
	}, 30_000);

	afterAll(async () => {
		await board?.close();
	}, 30_000);

	test("gives the title the row, and keeps the close inside the panel at both widths", async () => {
		const page = await openPage();
		await page.click("#lane-execute .bf-row__title");
		await page.waitForSelector("#board-card-dialog:not([hidden])", { timeout: PAINT_MS });

		// At 1280 the title's box is most of the head's row. The share, not a pixel count: the old
		// head's spacer grew first and left the title its 12ch basis, about a quarter of the row, so
		// half is the line between "the title owns the row" and "something else grew first" — and a
		// share travels with the panel, the padding and the meta, where 400px did not.
		const wide = await page.evaluate(BOXES);
		expect(wide.title.clientWidth * 2).toBeGreaterThanOrEqual(wide.content);
		// And the title does not overflow its own box: a width assertion alone passes on a title drawn
		// past the column it was given, which is the clipped-row lesson one row up.
		expect(wide.title.scrollWidth).toBeLessThanOrEqual(wide.title.clientWidth);
		// The close is a box, not a presence: the first attempt at pinning it drew the button outside the
		// panel entirely, and "the element exists" was true the whole time it was gone.
		expect(wide.close.right).toBeLessThanOrEqual(wide.panel.right);
		expect(wide.close.left).toBeGreaterThanOrEqual(wide.panel.left);

		// At 620 the meta has to wrap under the title; the title still may not clip, and the pinned
		// close still belongs to the panel rather than to the row it just stopped sharing.
		await page.setViewportSize({ width: 620, height: 900 });
		// A wait for the resize itself, not a sleep: the panel is `min(720px,100%)`, so it only narrows
		// once the new viewport has been laid out, and the head's reflow is what changed with it.
		await page.waitForFunction(
			(previous) => {
				const doc = globalThis as unknown as {
					document: { querySelector(selector: string): { clientWidth: number } | null };
				};
				const panel = doc.document.querySelector(".board-dialog__panel");
				return panel !== null && panel.clientWidth < previous;
			},
			wide.panel.clientWidth,
			{ timeout: PAINT_MS },
		);
		const narrow = await page.evaluate(BOXES);
		expect(narrow.title.scrollWidth).toBeLessThanOrEqual(narrow.title.clientWidth);
		expect(narrow.close.right).toBeLessThanOrEqual(narrow.panel.right);
		expect(narrow.close.left).toBeGreaterThanOrEqual(narrow.panel.left);
	});

	test("keeps the title's half of the row when the meta is drawn wider", async () => {
		// The case above reads this machine's font — the family the head was tuned on — and its 620
		// half proves the narrow no-clip rather than a second share. This is the wide-font proof: the
		// meta asks for more room than the row has, as the Linux and Windows families did, so the
		// title's half has to come from the floor rather than from the font, and the meta wraps under
		// it instead of being cut. Nothing clips — not the title, and not the head the meta grew.
		const page = await openPage();
		await page.addStyleTag({ content: WIDER_META });
		await page.click("#lane-execute .bf-row__title");
		await page.waitForSelector("#board-card-dialog:not([hidden])", { timeout: PAINT_MS });
		const wide = await page.evaluate(BOXES);
		expect(wide.title.clientWidth * 2).toBeGreaterThanOrEqual(wide.content);
		expect(wide.title.scrollWidth).toBeLessThanOrEqual(wide.title.clientWidth);
		expect(wide.head.scrollWidth).toBeLessThanOrEqual(wide.head.clientWidth);
	});

	test("puts the page's navigation at the toolbar's start and its one action at the end", async () => {
		const page = await openPage();
		await page.waitForSelector(".board-bar .bf-app__group", { timeout: PAINT_MS });
		// Two boxes and not a style: a group told to end the row can still be drawn short of it, and the
		// defect this case exists for was two groups that both packed left.
		const row = await page.locator(".board-bar").boundingBox();
		const strip = await page.locator("#board-view").boundingBox();
		const filter = await page.locator("#board-quick-open").boundingBox();
		if (row === null || strip === null || filter === null) throw new Error("the toolbar did not draw");
		// The tab strip opens the row; the quick open closes it, near the row's own edge.
		expect(strip.x).toBeLessThan(row.x + 40);
		expect(filter.x + filter.width).toBeGreaterThan(row.x + row.width - 40);
		// And the two are told apart: navigation on the left, the page's one action on the right.
		expect(filter.x).toBeGreaterThan(strip.x + strip.width + 100);
	});

	test("gives every control in the header its 24px target", async () => {
		const page = await openPage();
		await page.waitForSelector(".board-bar .bf-app__group", { timeout: PAINT_MS });
		// The two rows' controls, by the id a reader presses: the switch's two halves, the presence line,
		// the quick open, the key sheet and the theme toggle. Heights, not declarations — a rule can be
		// right while the box is 21, which is exactly what the icon's pinned line-height 1 did.
		for (const control of [
			"#board-view-works",
			"#board-view-mails",
			"#board-presence",
			"#board-quick-open",
			"#keys-open",
			"#theme-toggle",
		]) {
			const box = await page.locator(control).boundingBox();
			if (box === null) throw new Error(`${control} did not draw`);
			expect(Math.round(box.height), control).toBeGreaterThanOrEqual(24);
		}
	});

	test("keeps the quick open and its × on one line at 320", async () => {
		const page = await openPage();
		await page.setViewportSize({ width: 320, height: 720 });
		// A narrowed board is the only state the × exists in, so the pair is measured on one: the field
		// at its 15rem plus the button beside it is 282 of the 272 the row has at this width, and the ×
		// used to drop under the field it clears.
		await typeFilter(page, "invoice");
		await page.waitForSelector("#board-filter-clear:not([hidden])", { timeout: PAINT_MS });
		await drawn(page);
		const field = await page.locator("#board-quick-open").boundingBox();
		const clear = await page.locator("#board-filter-clear").boundingBox();
		if (field === null || clear === null) throw new Error("the pair did not draw");
		// One line, by the boxes: their tops are within a box of each other, and the × starts where the
		// field ends rather than under it.
		expect(Math.abs(field.y - clear.y)).toBeLessThan(Math.min(field.height, clear.height));
		expect(clear.x).toBeGreaterThanOrEqual(field.x + field.width);
	});

	test("reports the key sheet's state on the button that opens it", async () => {
		const page = await openPage();
		// The third sheet trigger is the chrome's `?`: one script wires all of them, and the board's two
		// are proven in their own suites — this is the chrome's, the same attribute from the same body.
		expect(await page.getAttribute("#keys-open", "aria-expanded")).toBe("false");
		await page.click("#keys-open");
		await page.waitForSelector("#keys-dialog:not([hidden])", { timeout: PAINT_MS });
		expect(await page.getAttribute("#keys-open", "aria-expanded")).toBe("true");
		await page.keyboard.press("Escape");
		expect(await page.getAttribute("#keys-open", "aria-expanded")).toBe("false");
	});
});
