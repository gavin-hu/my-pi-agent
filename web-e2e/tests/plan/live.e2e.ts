/**
 * The plan review page's live stream frames and diff of a moved block, driven in headless Chrome.
 *
 * Carries the retired browser suites `web-live.test.ts` and `web-diff.test.ts`.
 */

import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Browser as TestBrowser, Page } from "@playwright/test";
import { HOOK_TIMEOUT_MS } from "../../playwright.config.ts";
import { sectionDigests } from "@gavin-hu/pi-bytefly/extensions/plan/doc/digest.ts";
import type { ReviewPageData } from "@gavin-hu/pi-bytefly/extensions/plan/web/web-page.ts";
import { reviewPageData } from "@gavin-hu/pi-bytefly/extensions/plan/web/web-payload.ts";
import {
	type Doc,
	closePlanPagesAfterEach,
	launchPlanBrowser,
	mountReview,
	openPlanTab,
	openReview,
	PLAN_CHROME,
	REVIEW_PAGE,
	REVIEW_PAINT_MS,
	reviewNote,
} from "../../fixtures/plan.ts";

closePlanPagesAfterEach();

{
	/**
	 * The plan review page following its stream.
	 *
	 * A frame arrives because the plan changed on disk or another writer commented, and the page
	 * re-reads its own island and repaints. That path is the one no compiler reads — it is a
	 * fragment of a `String.raw` bundle — so it is also the one that shipped calling a helper
	 * with no arguments: the repaint threw, the refetch's `.catch` ate it, and the sentence
	 * saying why never appeared. These cases drive the frame the server would broadcast, which
	 * is a `renderFacts()` away from green in any other suite.
	 *
	 * Where the machine has no browser the suite skips, naming `PI_CHROME`, so `bun run check`
	 * stays green there.
	 */

	let browser: TestBrowser;

	/**
	 * Wait until the page's own stream is open.
	 *
	 * A frame goes to the sinks the mount holds, so one pushed before the browser connected
	 * lands nowhere: the state chip's `live` is the page saying it is listening.
	 */
	async function awaitLive(page: Page): Promise<void> {
		// The chip's word lives in its text half: the glyph beside it is a character, so the whole
		// node's text starts with the mark rather than with the state it names.
		await page.waitForFunction(
			() =>
				(globalThis as unknown as { document: Doc }).document
					.querySelector("#review-state .bf-live__text")
					?.textContent?.startsWith("live") ?? false,
			undefined,
			{ timeout: REVIEW_PAINT_MS },
		);
	}

	/** Wait until the status line reads `text`: the page's own sentence, not a rule. */
	async function awaitStatus(page: Page, text: string): Promise<void> {
		await page.waitForFunction(
			(wanted) =>
				(globalThis as unknown as { document: Doc }).document.querySelector("#status")?.textContent === wanted,
			text,
			{ timeout: REVIEW_PAINT_MS },
		);
	}

	describe.skipIf(PLAN_CHROME === undefined)("the live review", () => {
		beforeAll(async () => {
			browser = await launchPlanBrowser();
		}, HOOK_TIMEOUT_MS);

		afterAll(async () => {
			await browser?.close();
		}, HOOK_TIMEOUT_MS);

		test("a plan frame draws the new version and says the plan changed on disk", async () => {
			// The refetch is the page's update path: it re-reads the island and repaints the body,
			// the facts, and the header chip. It then called `renderFacts()` with no arguments
			// beside a four-argument declaration, so it threw on its first line and the `.catch`
			// that ends the refetch ate it: the new body arrived and nothing said why.
			const current: ReviewPageData = { ...REVIEW_PAGE };
			const local = await mountReview(() => current);
			const page = await openReview(browser, local.url);
			try {
				await awaitLive(page);
				// The model rewrote the plan under the review: one block more, and a step ticked
				// off, which is the fact the facts row counts.
				current.blocks = [
					...REVIEW_PAGE.blocks,
					{ start: 5, end: 5, kind: "paragraph", lines: ["Then watch it settle."] },
				];
				current.steps = { done: 2, total: 4 };
				current.rev = "rev-2";
				local.push("plan");
				await awaitStatus(page, "The plan changed on disk; showing the new version.");
				expect(await page.$$eval("#plan .bf-block", (nodes) => nodes.length)).toBe(5);
				// The step meter is gone; a frame still repaints the facts the page can measure.
				expect(await page.textContent("#fact-size")).toContain("blocks");
			} finally {
				await local.close();
			}
		});

		test("a plan frame that renames a heading repaints the outline beside it", async () => {
			// The rail is how a reader navigates and where each section's comment count is painted, so
			// a frame that rebuilt only the body left the sidebar on the headings it replaced. The
			// counters `renderOutline` returns went with them: the count for the new section was
			// written into the nodes of the list that was gone.
			const current: ReviewPageData = { ...REVIEW_PAGE };
			const local = await mountReview(() => current);
			const page = await openReview(browser, local.url);
			try {
				await awaitLive(page);
				expect(await page.textContent('#outline-list a[href="#s-0"] .bf-outline__label')).toBe("Add rate limiting");
				// The model renamed the first heading and added a section a teammate commented in.
				current.blocks = [
					{ start: 0, end: 0, kind: "heading", lines: ["# Add rate limiting now"] },
					{ start: 1, end: 1, kind: "paragraph", lines: ["Start with the token bucket."] },
					{ start: 2, end: 2, kind: "blank", lines: [] },
					{ start: 3, end: 3, kind: "heading", lines: ["## Rollout"] },
					{ start: 4, end: 4, kind: "paragraph", lines: ["Ship behind a flag."] },
					{ start: 5, end: 5, kind: "heading", lines: ["## Limits"] },
					{ start: 6, end: 6, kind: "paragraph", lines: ["Ten per second."] },
				];
				current.outline = [
					{ id: "s-0", line: 0, level: 1, text: "Add rate limiting now" },
					{ id: "s-3", line: 3, level: 2, text: "Rollout" },
					{ id: "s-5", line: 5, level: 2, text: "Limits" },
				];
				current.notes = [...REVIEW_PAGE.notes, reviewNote(6, "why ten?")];
				current.rev = "rev-2";
				local.push("plan");
				await awaitStatus(page, "The plan changed on disk; showing the new version.");
				expect(
					await page.$$eval("#outline-list .bf-outline__label", (nodes) => nodes.map((node) => node.textContent)),
				).toEqual(["Add rate limiting now", "Rollout", "Limits"]);
				// The comment counts in the section the reader can see, not in a detached link.
				expect(await page.textContent('#outline-list a[href="#s-5"] .review-outline__count')).toBe("1");
				expect(await page.isVisible('#outline-list a[href="#s-5"] .review-outline__count')).toBe(true);
			} finally {
				await local.close();
			}
		});

		test("a frame over a half-written comment keeps the text and shows the change", async () => {
			// A repaint closes the composer, so a live change used to wait for the draft. Now the page
			// carries the field onto the block it was written on and reopens it: the reader's sentence
			// costs no press, and the plan that arrived is the one on screen.
			const current: ReviewPageData = { ...REVIEW_PAGE };
			const local = await mountReview(() => current);
			const page = await openReview(browser, local.url);
			try {
				await awaitLive(page);
				await page.click('#plan .bf-block[data-line="1"] .bf-block__add');
				await page.fill(".bf-composer textarea", "half a thought");
				// The model adds a paragraph below the reader's block, which is a new revision.
				current.blocks = [...REVIEW_PAGE.blocks, { start: 5, end: 5, kind: "paragraph", lines: ["A new tail."] }];
				current.rev = "rev-2";
				local.push("plan");
				await awaitStatus(page, "The plan changed on disk; showing the new version.");
				expect(await page.inputValue(".bf-composer textarea")).toBe("half a thought");
				// The paragraph is on screen, so the change and the draft are both true at once.
				expect(await page.textContent("#plan")).toContain("A new tail.");
			} finally {
				await local.close();
			}
		});

		test("a frame under an open card leaves the card where it is, in the pane's layer", async () => {
			// The card is not a child of the document any more, so the repaint that rebuilds every block
			// cannot take it: it stays open, keeps its text, and keeps the anchor it was placed from.
			const current: ReviewPageData = { ...REVIEW_PAGE };
			const local = await mountReview(() => current);
			const page = await openReview(browser, local.url);
			try {
				await awaitLive(page);
				await page.click('#plan .bf-block[data-line="1"] .bf-block__add');
				await page.fill(".bf-composer textarea", "half a thought");
				const offsets = await page.getAttribute(".bf-layer .bf-composer", "data-offset");
				current.blocks = [...REVIEW_PAGE.blocks, { start: 5, end: 5, kind: "paragraph", lines: ["A new tail."] }];
				current.rev = "rev-2";
				local.push("plan");
				await awaitStatus(page, "The plan changed on disk; showing the new version.");
				expect(await page.inputValue(".bf-layer .bf-composer textarea")).toBe("half a thought");
				expect(await page.getAttribute(".bf-layer .bf-composer", "data-offset")).toBe(offsets);
				expect(await page.$$eval("#plan .bf-composer", (nodes) => nodes.length)).toBe(0);
			} finally {
				await local.close();
			}
		});

		test("a frame that rewords the block under an unsaved note keeps the note, unsaved", async () => {
			// A note is filed under a section and quotes the words it was written on, so a rewrite
			// cannot move it: the words on the page change and the record does not. What the page owes
			// is its own unsaved note back, drawn where the island places it, with no claim to have
			// guessed anything — there is no "moved" flag left to claim with.
			const current: ReviewPageData = { ...REVIEW_PAGE };
			const local = await mountReview(() => current);
			const page = await openReview(browser, local.url);
			try {
				await awaitLive(page);
				await page.click('#plan .bf-block[data-line="1"] .bf-block__add');
				await page.fill(".bf-composer textarea", "worth a word");
				await page.click(".bf-composer__row .bf-btn--primary");
				// The paragraph the note was written on is rewritten under the page, and the island that
				// arrives places the plan's own notes; this tab's unsaved one keeps the line it was
				// written under, because the tab still holds it.
				current.blocks = REVIEW_PAGE.blocks.map((block) =>
					block.start === 1 ? { ...block, lines: ["Start with the token bucket and a per-user cap."] } : block,
				);
				current.rev = "rev-2";
				local.push("plan");
				await awaitStatus(page, "The plan changed on disk; showing the new version.");
				const thread = '#review-notes .bf-comments[data-line="1"]';
				await page.waitForSelector(`${thread} .bf-comment__body`, { timeout: REVIEW_PAINT_MS });
				expect(await page.textContent(`${thread} .bf-comment__body`)).toContain("worth a word");
				// A frame that rewords the block under the note keeps the note, and the tab still holds it
				// unsent: the mark is the Save door's, and the chip says only whose the turn is (#1739).
				expect(
					await page.$eval("#save .review-save__dot", (node) => (node as unknown as { hidden: boolean }).hidden),
				).toBe(false);
				expect(await page.textContent("#review-state")).not.toContain("unsaved");
				expect(await page.$$eval(".bf-comment__moved", (nodes) => nodes.length)).toBe(0);
			} finally {
				await local.close();
			}
		});

		test("a frame arriving over a comment edit refuses and keeps the text", async () => {
			// An edit's text is not in the island: the card it replaces is drawn from the annotation, so
			// a repaint would put the saved words back. That one field waits for the reader.
			const local = await mountReview({ ...REVIEW_PAGE, notes: [reviewNote(1, "mine to edit")] });
			const page = await openReview(browser, local.url);
			try {
				await awaitLive(page);
				await page.click(".bf-comment__actions button:nth-of-type(2)");
				await page.fill(".bf-comment textarea", "edited but not saved");
				local.push("comment");
				await awaitStatus(page, "A change arrived; finish or discard the comment you are editing to see it.");
				expect(await page.inputValue(".bf-comment textarea")).toBe("edited but not saved");
			} finally {
				await local.close();
			}
		});

		test("a reload while editing a comment keeps the text as the writer's unsaved note", async () => {
			// The editor's text is the annotation's: every keystroke updates the comment and this
			// tab's draft, so a reload keeps it where the reader left it. It must not come back as a
			// composer too — captureComposer reads the composer alone, and the edit already lives in `mine`.
			const local = await mountReview({ ...REVIEW_PAGE, notes: [reviewNote(1, "before")] });
			const page = await openReview(browser, local.url);
			try {
				await page.click(".bf-comment__actions button:nth-of-type(2)");
				await page.fill(".bf-comment textarea", "after");
				await page.reload({ waitUntil: "load" });
				await page.waitForSelector(".bf-comment__body", { timeout: REVIEW_PAINT_MS });
				expect(await page.textContent(".bf-comment__body")).toBe("after");
				expect(
					await page.$eval("#save .review-save__dot", (node) => (node as unknown as { hidden: boolean }).hidden),
				).toBe(false);
				expect(await page.textContent("#review-state")).not.toContain("unsaved");
				expect(await page.$$eval(".bf-composer", (nodes) => nodes.length)).toBe(0);
			} finally {
				await local.close();
			}
		});

		test("a reload while typing reopens the composer with its text", async () => {
			// What a keystroke is worth: the composer's text is this tab's draft, kept in
			// `sessionStorage` and reopened after a reload. `typingOf()` asked `draftTextarea()`
			// for the plan element it never passed and read the line off the wrong element, so
			// no draft ever held any text.
			const local = await mountReview(REVIEW_PAGE);
			const page = await openReview(browser, local.url);
			try {
				await page.click('#plan .bf-block[data-line="1"] .bf-block__add');
				await page.fill(".bf-composer textarea", "half a thought");
				await page.reload({ waitUntil: "load" });
				await page.waitForSelector(".bf-composer textarea", { timeout: REVIEW_PAINT_MS });
				expect(await page.inputValue(".bf-composer textarea")).toBe("half a thought");
			} finally {
				await local.close();
			}
		});
	});
}

{
	/**
	 * The half a moved block replaced, on the shipped page.
	 *
	 * Two claims, and the second is the one that keeps the first honest: the Changed view draws the
	 * words the last review showed, struck, above the block that replaced them — and the All view draws
	 * them nowhere, because `All` is the whole plan and doubling every edited block's height is not what
	 * a reader who has not asked came for. Both halves travel in the island and are drawn by the client's
	 * own markdown half, so this suite reads the DOM a real page made rather than a rendered string.
	 *
	 * A machine with no browser has `PLAN_CHROME === undefined`, which the suite skips with its reason.
	 */

	/** The text the last review showed, and the text this review draws: one paragraph moved. */
	const BEFORE = "# Rate limiting\n\n## Goal\n\nShip the old bucket.\n";
	const AFTER = "# Rate limiting\n\n## Goal\n\nShip the new bucket, with a burst allowance.\n";

	/** The island a review of `AFTER` builds when the branch still holds `BEFORE`. */
	const ISLAND = reviewPageData({
		base: "/plan/probe",
		path: "~/.pi/agent/plans/probe/rate-limiting.md",
		content: AFTER,
		baseline: sectionDigests(BEFORE),
		baselineText: BEFORE,
		caller: { role: "owner" },
		token: "tok",
		canApprove: true,
	});

	/**
	 * The same review against a baseline that kept only its digests — one an earlier build wrote, or a
	 * plan past the entry's text bound. The page must mark and must not diff: "cannot compare" is a
	 * fact it states, and inventing a comparison over no text is the one thing it may not do.
	 */
	const DIGESTS_ONLY = reviewPageData({
		base: "/plan/probe",
		path: "~/.pi/agent/plans/probe/rate-limiting.md",
		content: AFTER,
		baseline: sectionDigests(BEFORE),
		caller: { role: "owner" },
		token: "tok",
		canApprove: true,
	});

	/** What one reading of the page says about the old halves it holds. */
	interface Halves {
		drawn: number;
		shown: number;
		struck: boolean;
		text: string;
	}

	/** The little of a node this read touches, so the case needs no DOM lib. */
	interface HalfNode {
		hidden: boolean;
		textContent: string | null;
		querySelector(selector: string): HalfNode | null;
		firstElementChild: HalfNode | null;
	}

	/** Every old half in the document, and whether the page is showing it. */
	function halves(): Halves {
		const doc = globalThis as unknown as {
			document: { querySelectorAll(selector: string): { length: number } & Record<number, HalfNode | undefined> };
			getComputedStyle(node: HalfNode): { textDecorationLine: string };
		};
		const nodes = doc.document.querySelectorAll(".bf-diff--old");
		let shown = 0;
		let struck = false;
		let text = "";
		for (let index = 0; index < nodes.length; index += 1) {
			const node = nodes[index];
			if (node === undefined) continue;
			// `hidden` is a property the view sets, so a parent's rule cannot be mistaken for a view's.
			if (!node.hidden) shown += 1;
			const body = node.querySelector(".bf-diff__body");
			if (body !== null) {
				text += body.textContent ?? "";
				// The strike is the ink's, on the block's own text rather than on the box that holds it.
				const ink = body.firstElementChild ?? body;
				if (doc.getComputedStyle(ink).textDecorationLine.includes("line-through")) struck = true;
			}
		}
		return { drawn: nodes.length, shown, struck, text };
	}

	/**
	 * Press the view switch's named segment, and wait until the document answers it: a view is applied
	 * in one walk, so the condition is the halves it just hid or showed rather than a sleep.
	 */
	async function view(page: Page, name: "All" | "Changed"): Promise<void> {
		await page.getByRole("button", { name }).first().click();
		await page.waitForFunction(
			(wanted: string) => {
				const doc = globalThis as unknown as {
					document: {
						querySelectorAll(selector: string): { length: number } & Record<number, { hidden: boolean } | undefined>;
					};
				};
				const nodes = doc.document.querySelectorAll(".bf-diff--old");
				if (nodes.length === 0) return false;
				return nodes[0]?.hidden === (wanted === "All");
			},
			name,
			{ timeout: 10_000 },
		);
	}

	describe.skipIf(PLAN_CHROME === undefined)("the old half of a moved block", () => {
		let browser: Awaited<ReturnType<typeof launchPlanBrowser>>;
		let mount: Awaited<ReturnType<typeof mountReview>>;

		beforeAll(async () => {
			browser = await launchPlanBrowser();
			mount = await mountReview(ISLAND);
		}, HOOK_TIMEOUT_MS);

		afterAll(async () => {
			await browser?.close();
			await mount?.close();
		}, HOOK_TIMEOUT_MS);

		test("is drawn struck above the block it replaced, in the Changed view", async () => {
			const page = await openPlanTab(browser, mount.url, { width: 1280, height: 900 });
			await view(page, "Changed");
			const read = await page.evaluate(halves);

			expect(read.drawn).toBe(1);
			expect(read.shown).toBe(1);
			expect(read.struck).toBe(true);
			// The words are the ones the last review showed, not the ones the plan now says.
			expect(read.text).toContain("Ship the old bucket.");
			expect(read.text).not.toContain("burst allowance");
			await page.close();
		});

		test("is hidden in the All view, which keeps the height it had", async () => {
			const page = await openPlanTab(browser, mount.url, { width: 1280, height: 900 });
			await view(page, "All");
			const read = await page.evaluate(halves);

			// Drawn, so a switch back is a repaint and not a refetch — and hidden, so the document is
			// the height it was before this feature existed.
			expect(read.drawn).toBe(1);
			expect(read.shown).toBe(0);
			await page.close();
		});

		test("survives a frame that repaints the document", async () => {
			const page = await openPlanTab(browser, mount.url, { width: 1280, height: 900 });
			await view(page, "Changed");
			mount.push("plan");
			// The repaint rebuilds the document from a refetched island; the frame is drawn once the
			// halves are back, which is the fact this case is about.
			await page.waitForFunction(
				() => {
					const doc = globalThis as unknown as {
						document: {
							querySelectorAll(selector: string): { length: number } & Record<number, { hidden: boolean } | undefined>;
						};
					};
					const nodes = doc.document.querySelectorAll(".bf-diff--old");
					if (nodes.length === 0) return false;
					return nodes[0]?.hidden === false;
				},
				undefined,
				{ timeout: 10_000 },
			);

			const read = await page.evaluate(halves);
			expect(read.drawn).toBe(1);
			expect(read.shown).toBe(1);
			await page.close();
		});

		test("marks without drawing a diff when the baseline kept only its digests", async () => {
			const bare = await mountReview(DIGESTS_ONLY);
			try {
				const page = await openPlanTab(browser, bare.url, { width: 1280, height: 900 });
				const read = await page.evaluate(halves);
				// Nothing to draw, and nothing invented: no old half at all.
				expect(read.drawn).toBe(0);

				// The mark the page has always drawn is still there, which is the half of the answer a
				// reader is owed when the words themselves are gone.
				await page.getByRole("button", { name: "Changed" }).first().click();
				await page.waitForFunction(() => {
					const doc = globalThis as unknown as {
						document: { querySelectorAll(selector: string): { length: number } };
					};
					return doc.document.querySelectorAll('.bf-block[data-changed="1"]').length > 0;
				});
				expect((await page.evaluate(halves)).drawn).toBe(0);
				await page.close();
			} finally {
				await bare.close();
			}
		});

		test("holds at the narrow floor, where the rail folds to a band", async () => {
			const page = await openPlanTab(browser, mount.url, { width: 900, height: 900 });
			// The switch lives behind the band's fold below 1180.
			await page.locator("#review-sections > summary").click();
			await view(page, "Changed");
			await page.locator("#review-sections > summary").click();
			const read = await page.evaluate(halves);

			expect(read.shown).toBe(1);
			expect(read.text).toContain("Ship the old bucket.");
			await page.close();
		});
	});
}
