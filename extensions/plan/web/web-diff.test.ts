/**
 * The half a moved block replaced, on the shipped page.
 *
 * Two claims, and the second is the one that keeps the first honest: the Changed view draws the
 * words the last review showed, struck, above the block that replaced them — and the All view draws
 * them nowhere, because `All` is the whole plan and doubling every edited block's height is not what
 * a reader who has not asked came for. Both halves travel in the island and are drawn by the client's
 * own markdown half, so this suite reads the DOM a real page made rather than a rendered string.
 *
 * A machine with no browser has `REVIEW_CHROME === undefined`, which the suite skips with its reason.
 */

import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Page } from "playwright-core";
import { launchReviewBrowser, mountReview, openPlanTab, REVIEW_CHROME } from "../../../test/helpers/plan-browser.ts";
import { sectionDigests } from "../doc/digest.ts";
import { reviewPageData } from "./web-payload.ts";

/** The text the last review showed, and the text this review draws: one paragraph moved. */
const BEFORE = "# Rate limiting\n\n## Goal & Non-Goals\n\nShip the old bucket.\n";
const AFTER = "# Rate limiting\n\n## Goal & Non-Goals\n\nShip the new bucket, with a burst allowance.\n";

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

describe.skipIf(REVIEW_CHROME === undefined)("the old half of a moved block", () => {
	let browser: Awaited<ReturnType<typeof launchReviewBrowser>>;
	let mount: Awaited<ReturnType<typeof mountReview>>;

	beforeAll(async () => {
		browser = await launchReviewBrowser();
		mount = await mountReview(ISLAND);
	}, 30_000);

	afterAll(async () => {
		await browser?.close();
		await mount?.close();
	}, 30_000);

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
