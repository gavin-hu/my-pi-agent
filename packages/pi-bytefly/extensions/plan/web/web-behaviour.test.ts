/**
 * The plan review page, driven the way a reviewer drives it.
 *
 * The `web-*.test.ts` suites hold the router and read the client bundle as text; neither can tell
 * whether the page works. This drives the shipped page and the shipped script through a
 * real browser: a block's comment control opens the composer, Escape peels the composer
 * before the review, a stored comment renders in its block's rail, and the outline jumps
 * to the section it names. What a frame from the stream changes is `web-live.test.ts`,
 * which shares this page and this browser through `test/helpers/plan-browser.ts`.
 *
 * Every assertion reads the shipped ids and classes, so a rewrite of the template strings
 * that keeps the contract keeps this green. Where the machine has no browser the suite
 * skips, naming `PI_CHROME`, so `bun run check` stays green without Chrome.
 */

import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { type TestBrowser } from "../../../../../test/helpers/browser.ts";
import {
	type Doc,
	mountReview,
	openPlanTab,
	openReview,
	REVIEW_CHROME,
	REVIEW_PAGE,
	REVIEW_PAINT_MS,
	launchReviewBrowser,
	reviewNote,
} from "../../../../../test/helpers/plan-browser.ts";

let browser: TestBrowser;
/** The page's own address, prefix included, and how a case gives the mount back. */
let reviewUrl = "";
let closeReview: () => Promise<void> = async () => {};

describe.skipIf(REVIEW_CHROME === undefined)("the served review", () => {
	beforeAll(async () => {
		const started = await mountReview(REVIEW_PAGE);
		reviewUrl = started.url;
		closeReview = started.close;
		browser = await launchReviewBrowser();
	}, 30_000);

	afterAll(async () => {
		await browser?.close();
		await closeReview();
	}, 30_000);

	test("draws the plan's blocks and names the plan in the header", async () => {
		const page = await openReview(browser, reviewUrl);
		expect(await page.textContent("#plan-title")).toBe("Add rate limiting");
		expect(await page.$$eval("#plan .bf-block", (nodes) => nodes.length)).toBe(4);
		// A heading block is an anchor, because a comment's `anchor` is its line.
		expect(await page.$eval("#plan #s-3", (node) => node.textContent ?? "")).toContain("Rollout");
	});

	test("boots with no script error, and its keys and view control answer", async () => {
		// The bundle is a string: no checker reads it, so the page itself is the only proof
		// that every helper it calls travelled with it. An undefined name there is a
		// ReferenceError on the first render, and the keymap's is on every content key.
		// The comment sits on a paragraph, so the filtered view has something to keep that
		// is not a heading.
		const local = await mountReview({
			...REVIEW_PAGE,
			notes: [reviewNote(1, "needs a rollback step")],
		});
		const errors: string[] = [];
		const page = await openPlanTab(browser, local.url, { width: 1280, height: 900 });
		page.on("pageerror", (error) => errors.push(String(error)));
		page.on("console", (message) => {
			if (message.type() === "error") errors.push(message.text());
		});
		try {
			await page.waitForSelector("#plan .bf-block", { timeout: REVIEW_PAINT_MS });
			expect(errors).toEqual([]);

			// `j` walks the blocks the page drew, and `k` walks back: the two keys that read the
			// table, the surface, and the block list the bundle has to carry.
			const active = "#plan .bf-block--active";
			await page.keyboard.press("j");
			await page.keyboard.press("j");
			expect(await page.$eval(active, (node) => node.getAttribute("data-line"))).toBe("1");
			// The step is the reader's, not only the wash's: the keyboard lands on the block and the
			// quiet region says where in the document that is (#1723).
			expect(await page.$eval("#plan .bf-block:focus", (node) => node.getAttribute("data-line"))).toBe("1");
			expect(await page.textContent("#review-announce")).toMatch(/^Block 2 of \d+$/);
			await page.keyboard.press("k");
			expect(await page.$eval(active, (node) => node.getAttribute("data-line"))).toBe("0");
			expect(await page.textContent("#review-announce")).toMatch(/^Block 1 of \d+$/);

			// The view control is one filter over what was drawn: the annotated block and the
			// headings stay, and the note under the switch says how much it is hiding.
			await page.click('[data-value="comments"]');
			expect(
				await page.$$eval("#plan .bf-block:not([hidden])", (nodes) =>
					nodes.map((node) => node.getAttribute("data-line")),
				),
			).toEqual(["0", "1", "3"]);
			expect(await page.textContent("#review-note")).toContain("3 of 4");
			// A throw inside a handler is invisible in an image and fatal to the feature, so
			// the click gets the same clean-console assertion the boot did.
			expect(errors).toEqual([]);
		} finally {
			// The tab outlives this case's mount: park it before the server goes.
			await page.goto("about:blank");
			await local.close();
		}
	});

	test("a filtered view hides a thread with its block, and the keys stay on what is shown", async () => {
		// One changed paragraph, one comment on a paragraph that did not change: the note has
		// no text left to refer to, so it goes with its block, and the keyboard has no business
		// landing on a block the reader cannot see.
		const local = await mountReview({
			...REVIEW_PAGE,
			changed: [1],
			blockMarks: true,
			notes: [reviewNote(4, "needs a rollback step")],
		});
		const page = await openPlanTab(browser, local.url, { width: 1280, height: 900 });
		try {
			await page.waitForSelector("#plan .bf-block", { timeout: REVIEW_PAINT_MS });
			await page.click('[data-value="changed"]');
			expect(await page.$eval("#review-notes .bf-comments", (node) => node.hidden)).toBe(true);

			const active = "#plan .bf-block--active";
			await page.keyboard.press("j");
			expect(await page.$eval(active, (node) => node.getAttribute("data-line"))).toBe("0");
			await page.keyboard.press("j");
			expect(await page.$eval(active, (node) => node.getAttribute("data-line"))).toBe("1");
			// The next block is the hidden one: the step skips it and lands on the heading after.
			await page.keyboard.press("j");
			expect(await page.$eval(active, (node) => node.getAttribute("data-line"))).toBe("3");
			// Nothing visible is left past it, so the reader stays where they are.
			await page.keyboard.press("j");
			expect(await page.$eval(active, (node) => node.getAttribute("data-line"))).toBe("3");
		} finally {
			// The tab outlives this case's mount: park it before the server goes.
			await page.goto("about:blank");
			await local.close();
		}
	});

	test("a view click refuses while a comment is half-written", async () => {
		// The filter repaints the document, and the repaint closes the composer: the click
		// answers with the same sentence the ways off the page use, and the text stays put.
		const page = await openReview(browser, reviewUrl);
		await page.click('#plan .bf-block[data-line="1"] .bf-block__add');
		await page.fill(".bf-composer textarea", "half a thought");
		await page.click('[data-value="comments"]');
		expect(await page.$$eval(".bf-composer", (nodes) => nodes.length)).toBe(1);
		expect(await page.textContent("#status")).toContain("Add or discard the comment you are writing.");
	});

	test("a settled review offers no comment control, and the key opens nothing", async () => {
		const page = await openReview(browser, reviewUrl);
		await page.click("#approve");
		await page.click("#approve-confirm");
		// The review ends without returning to the terminal, because the stub answers the post.
		await page.waitForFunction(
			() => (globalThis as unknown as { document: Doc }).document.querySelectorAll("#plan .bf-block__add").length === 0,
			undefined,
			{ timeout: REVIEW_PAINT_MS },
		);
		expect(await page.textContent("#review-state")).toContain("approved");
		expect(await page.textContent("#status")).toContain("Approved");

		// `c` would otherwise open a composer for a note nothing could save.
		await page.keyboard.press("c");
		expect(await page.$$eval(".bf-composer", (nodes) => nodes.length)).toBe(0);
	});

	test("v cycles what the page shows, and refuses over a half-written comment", async () => {
		const local = await mountReview({ ...REVIEW_PAGE, changed: [1], blockMarks: true });
		const page = await openPlanTab(browser, local.url, { width: 1280, height: 900 });
		const pressed = async (): Promise<string> =>
			page.$eval('[data-value][aria-pressed="true"]', (node) => node.getAttribute("data-value") ?? "");
		try {
			await page.waitForSelector("#plan .bf-block", { timeout: REVIEW_PAINT_MS });
			expect(await pressed()).toBe("all");
			await page.keyboard.press("v");
			expect(await pressed()).toBe("changed");
			// The paragraph that did not change is gone; the headings and the changed one stay.
			expect(await page.$$eval("#plan .bf-block:not([hidden])", (nodes) => nodes.length)).toBe(3);
			await page.keyboard.press("v");
			expect(await pressed()).toBe("comments");
			await page.keyboard.press("v");
			expect(await pressed()).toBe("all");

			// Cycling repaints, which closes the composer: a typed comment refuses it. The key
			// only reaches the page once the textarea has given up the keyboard, so the reader's
			// focus is moved out (the composer stays open).
			await page.click('#plan .bf-block[data-line="1"] .bf-block__add');
			await page.fill(".bf-composer textarea", "half a thought");
			await page.evaluate(() =>
				(
					globalThis as unknown as { document: { activeElement: { blur?: () => void } | null } }
				).document.activeElement?.blur?.(),
			);
			await page.keyboard.press("v");
			expect(await pressed()).toBe("all");
			expect(await page.$$eval(".bf-composer", (nodes) => nodes.length)).toBe(1);
			expect(await page.inputValue(".bf-composer textarea")).toBe("half a thought");
			expect(await page.textContent("#status")).toContain("Add or discard the comment you are writing.");
		} finally {
			// The tab outlives this case's mount: park it before the server goes.
			await page.goto("about:blank");
			await local.close();
		}
	});

	test("n walks the commented blocks, and steps over one the view hides", async () => {
		// Three notes: the heading, the changed paragraph, and a paragraph the Changed view
		// hides. The walk lands on the two it can show and never on the one it cannot.
		const local = await mountReview({
			...REVIEW_PAGE,
			changed: [1],
			blockMarks: true,
			notes: [reviewNote(0, "on the title"), reviewNote(1, "on the change"), reviewNote(4, "on the roll-out")],
		});
		const page = await openPlanTab(browser, local.url, { width: 1280, height: 900 });
		const active = async (): Promise<string | null> =>
			page.$eval("#plan .bf-block--active", (node) => node.getAttribute("data-line"));
		try {
			await page.waitForSelector("#plan .bf-block", { timeout: REVIEW_PAINT_MS });
			await page.keyboard.press("v");
			await page.keyboard.press("n");
			expect(await active()).toBe("0");
			await page.keyboard.press("n");
			expect(await active()).toBe("1");
			// Block 4 carries a note and is hidden: the walk stops rather than landing on it.
			await page.keyboard.press("n");
			expect(await active()).toBe("1");
			await page.keyboard.press("N");
			expect(await active()).toBe("0");
		} finally {
			// The tab outlives this case's mount: park it before the server goes.
			await page.goto("about:blank");
			await local.close();
		}
	});

	test("Resolve settles a note, and the counts say so", async () => {
		const local = await mountReview({
			...REVIEW_PAGE,
			notes: [reviewNote(1, "mine to settle"), reviewNote(4, "the other one")],
		});
		const page = await openPlanTab(browser, local.url, { width: 1280, height: 900 });
		try {
			await page.waitForSelector("#review-notes .bf-comment", { timeout: REVIEW_PAINT_MS });
			expect(await page.textContent("#comment-total")).toBe("2");
			// The owner writes every note, so each carries its own actions.
			expect(await page.$$eval(".bf-comment__actions", (nodes) => nodes.length)).toBe(2);

			await page.click(".bf-comment__actions .bf-btn");
			expect(await page.$eval(".bf-comment", (node) => node.className)).toContain("bf-comment--resolved");
			// Settled: the body stays — a quote is not stored, so the text is the record.
			expect(await page.textContent(".bf-comment--resolved .bf-comment__body")).toBe("mine to settle");
			expect(await page.textContent("#comment-total")).toBe("1 open · 1 resolved");
			// The other three figures follow the same tally: the band's chip says it in words and the
			// column's head keeps the list's length with the split beside it — no figure can answer "how
			// many notes" differently from another (#1674) — while the header names the turn and no figure.
			expect(await page.textContent("#notes-count")).toBe("2");
			expect(await page.textContent("#notes-open")).toBe("· 1 open");
			expect(await page.textContent("#band-comments")).toBe("1 open");
			expect(await page.textContent(".bf-live__text")).not.toContain("open");
			// Reopen puts it back.
			await page.click(".bf-comment__actions .bf-btn");
			expect(await page.$eval(".bf-comment", (node) => node.className)).not.toContain("bf-comment--resolved");
			expect(await page.textContent("#comment-total")).toBe("2");
		} finally {
			// The tab outlives this case's mount: park it before the server goes.
			await page.goto("about:blank");
			await local.close();
		}
	});

	test("names every note figure, and the band's row still fits a phone", async () => {
		// The band's two chips name their numbers now, so the row is ~35px wider at 390: it must still fit
		// the phone rather than scroll sideways, and the five figures a reader can see at once must agree.
		const local = await mountReview({
			...REVIEW_PAGE,
			notes: [reviewNote(1, "mine to settle"), reviewNote(3, "a third"), reviewNote(4, "the other one")],
		});
		const page = await openPlanTab(browser, local.url, { width: 390, height: 844 });
		try {
			await page.waitForSelector("#review-notes .bf-comment", { timeout: REVIEW_PAINT_MS });
			expect(await page.textContent("#band-steps")).toBe("1/3 steps");
			expect(await page.textContent("#band-comments")).toBe("3 open");
			expect(await page.textContent("#comment-total")).toBe("3");
			expect(await page.textContent("#notes-count")).toBe("3");
			expect(await page.textContent("#notes-open"), "nothing is settled, so no split").toBe("");
			// One settles: two open, one resolved, and every figure moves with the same tally.
			await page.click(".bf-comment__actions .bf-btn");
			expect(await page.textContent("#band-comments")).toBe("2 open");
			expect(await page.textContent("#comment-total")).toBe("2 open · 1 resolved");
			expect(await page.textContent("#notes-count")).toBe("3");
			expect(await page.textContent("#notes-open")).toBe("· 2 open");
			// The chip carries the state alone, so the count's two homes are the ones that answer it.
			expect(await page.textContent(".bf-live__text")).not.toContain("open");
			const overflow = await page.evaluate(
				"document.documentElement.scrollWidth - document.documentElement.clientWidth",
			);
			expect(overflow, "the wider chips do not push the page sideways").toBe(0);
		} finally {
			await page.goto("about:blank");
			await local.close();
		}
	});

	test("opens the composer from a block's control, and Escape peels it before the review", async () => {
		const page = await openReview(browser, reviewUrl);
		// The control is one per block and is what a reader clicks; it is inside the rail.
		await page.click('#plan .bf-block[data-line="1"] .bf-block__add');
		await page.waitForSelector(".bf-composer textarea", { timeout: REVIEW_PAINT_MS });
		await page.fill(".bf-composer textarea", "add a retry cap");
		// Escape closes the composer and nothing else: the review is still open, so a
		// second Escape would be the one that leaves it.
		await page.keyboard.press("Escape");
		await page.waitForFunction(
			() => (globalThis as unknown as { document: Doc }).document.querySelector(".bf-composer") === null,
			undefined,
			{ timeout: REVIEW_PAINT_MS },
		);
		expect(await page.$$eval(".bf-composer", (nodes) => nodes.length)).toBe(0);
		expect(await page.$eval("#plan", (node) => node.isConnected)).toBe(true);
	});

	test("shows a stored note in the notes column, and counts it", async () => {
		const page = await openReview(browser, reviewUrl);
		expect(await page.textContent(".bf-comment")).toContain("needs a rollback step");
		// The thread is a row of the column, not a part of the document's flow.
		expect(await page.$$eval("#review-notes .bf-aside__list .bf-comment", (nodes) => nodes.length)).toBe(1);
		expect(await page.$$eval("#plan .bf-comment", (nodes) => nodes.length)).toBe(0);
		// The block the note is placed under says so, and the header's count agrees.
		expect(await page.$eval('#plan .bf-block[data-line="3"]', (node) => node.className)).toContain(
			"bf-block--commented",
		);
		expect(await page.textContent("#comment-total")).toBe("1");
		// The owner writes every note, and the page says so rather than naming a stranger.
		expect(await page.textContent("#review-notes .bf-comment__label")).toBe("You");
	});

	test("draws a note whose words moved under its section, with the quote it was written on", async () => {
		// The record names a section and quotes the words; the plan the reader is looking at no
		// longer holds them where it did, so the note falls to the section's heading and the quote
		// says what it was about. Nothing claims a guess: there is no `moved` flag to claim.
		const local = await mountReview({
			...REVIEW_PAGE,
			notes: [reviewNote(3, "needs a rollback step", { quote: "Ship behind a flag." })],
		});
		const page = await openPlanTab(browser, local.url, { width: 1280, height: 900 });
		try {
			await page.waitForSelector(".bf-comment", { timeout: REVIEW_PAINT_MS });
			expect(await page.$eval('#plan .bf-block[data-line="3"]', (node) => node.className)).toContain(
				"bf-block--commented",
			);
			expect(await page.textContent(".bf-comment__quote")).toBe("\u201cShip behind a flag.\u201d");
			expect(await page.textContent(".bf-comment__body")).toBe("needs a rollback step");
		} finally {
			// The tab outlives this case's mount: park it before the server goes.
			await page.goto("about:blank");
			await local.close();
		}
	});

	test("the sheet keeps the keys the sidebar used to restate, and the facts stay whole", async () => {
		// Two rules at 260px: the page keeps no second copy of the keymap — `?` is generated from the
		// same table the handler dispatches through (#1724) — and no fact's label is squeezed into a
		// column by the value beside it.
		const page = await openReview(browser, reviewUrl);
		// A string expression evaluates to `unknown`; this is the shape the page returns,
		// and the assertions below are what hold it to that.
		const panel = (await page.evaluate(`(function () {
			var label = document.querySelector("#step-fact > span");
			var row = document.getElementById("step-fact");
			var sheet = document.getElementById("keys-dialog");
			return {
				hints: document.querySelectorAll(".review-hints").length,
				keys: document.querySelectorAll("#keys-dialog .bf-kbd").length,
				sheet: sheet ? sheet.textContent || "" : "",
				labelHeight: label ? label.getBoundingClientRect().height : 0,
				overflow: row ? row.scrollWidth - row.clientWidth : 0
			};
		})()`)) as { hints: number; keys: number; sheet: string; labelHeight: number; overflow: number };
		expect(panel.hints, "the hint line is gone from the page").toBe(0);
		expect(panel.keys).toBeGreaterThanOrEqual(6);
		expect(panel.sheet).toContain("Next and previous block with a comment");
		expect(panel.sheet).toContain("Show everything, what changed, or the comments");
		// One line: a wrapped label measures its two rows, which is over 30px here.
		expect(panel.labelHeight).toBeLessThan(30);
		expect(panel.overflow).toBeLessThanOrEqual(1);
	});
});
