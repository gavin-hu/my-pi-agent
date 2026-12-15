/**
 * The review's rail as a reader meets it: state, then the switch, then the outline, then the help.
 *
 * Every defect this rail was filed for is geometry or colour, which no class assertion can see: at
 * 260px the step row wrapped alone to 51px against the comment row's 20px, the switch had no caption
 * and the outline's heading sat flush against its bottom, the unearned half of the progress drew at
 * 1.08:1, and the pressed segment's label at 4.27:1. It is its own suite for the reason
 * `web-switch.test.ts` gives: `web-behaviour.test.ts` and `web-page.test.ts` are named at their
 * height in `LONG_SUITES`, and lines there may only fall.
 *
 * Where the machine has no browser the driving suite skips, naming `PI_CHROME`, so `bun run check`
 * stays green there; the rules themselves are read without a document, because a missing
 * `repeating-linear-gradient` is a case no browser would reach by clicking.
 */

import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { TestBrowser } from "../../../../../test/helpers/browser.ts";
import { islandOf, reviewPage } from "../../../../../test/helpers/fixtures/plan-web.ts";
import {
	launchReviewBrowser,
	mountReview,
	openPlanTab,
	openReview,
	REVIEW_CHROME,
	REVIEW_MOUNT_BASE,
	REVIEW_PAGE,
	REVIEW_PAINT_MS,
} from "../../../../../test/helpers/plan-browser.ts";
import { WEB_COMPONENTS_CSS } from "@gavin-hu/pi-bytefly/lib/surface/web/components.ts";
import { REVIEW_CSS } from "./web-page.ts";
import { reviewPageData } from "./web-payload.ts";

/** Where a rail part starts in the page, which is the whole of what its order is. */
const at = (html: string, part: string): number => {
	const index = html.indexOf(part);
	expect(index, `${part} is drawn`).toBeGreaterThan(-1);
	return index;
};

describe("the rail's markup and rules", () => {
	test("folds the whole rail, and reads state then the switch then the help then the outline", () => {
		// Measured on main at 1440: the finish block — three lines naming the buttons that sit in
		// the same viewport — held the rail's top, and the plan's progress was a muted row under
		// it, so a 400px-tall window scrolled the state away before the help. #732 then put the
		// head inside the fold, so the details opens the rail and the desk reads the summary's
		// hidden element and an open fold.
		const html = reviewPage();
		const order = [
			'id="review-sections"',
			'id="review-facts"',
			'id="review-view-label"',
			'id="review-view"',
			'id="review-note"',
			'class="review-finish"',
		].map((part) => at(html, part));
		expect(order).toEqual([...order].sort((left, right) => left - right));
	});

	test("one chip row, one action row, one rail — a later wave cannot add a second quietly", () => {
		const html = reviewPage();
		const count = (needle: string): number => html.split(needle).length - 1;
		// The shell's head is one row: the state chip, the reload chip and the subject.
		expect(count('id="review-state"')).toBe(1);
		// The page has one action row, and the doors each appear in it once.
		expect(count('class="bf-app__actions"')).toBe(1);
		for (const id of ['id="approve"', 'id="refine"', 'id="save"']) expect(count(id), id).toBe(1);
		// One rail, with one list of sections, beside one document: the page is one plan, read once.
		expect(count('class="bf-outline review-outline"')).toBe(1);
		expect(count('id="outline-list"')).toBe(1);
		expect(count('id="plan"')).toBe(1);
		expect(count('class="bf-app__sidebar"')).toBe(1);
	});

	test("names the plan the switch redraws, in words a reader can see", () => {
		// The switch is a filter over the document, not a fourth segment of the outline, so it
		// carries a caption the way the outline's title names the sections — and the group takes
		// its name from that caption rather than from a sentence drawn nowhere on the page.
		const html = reviewPage();
		expect(html).toContain('<p class="bf-tabs__label" id="review-view-label">Show in the plan</p>');
		expect(html).toContain('id="review-view" role="group" aria-labelledby="review-view-label"');
		expect(html).not.toContain("What to show");
	});

	test("gives the three fact rows one geometry", () => {
		// The rows share one geometry — a whole label and a value flush right on one line; the rendered
		// heights are a browser's to say.
		expect(REVIEW_CSS).toContain(".review-fact{display:flex;flex-wrap:nowrap;align-items:center;");
		expect(REVIEW_CSS).toContain(".review-fact>span:first-child{flex:0 0 auto;white-space:nowrap}");
	});

	test("pairs every label in the rail above 4.5", () => {
		// The pressed segment and the nav hover shared --accent on --accent-soft = 4.27:1, under the
		// 4.5 a 13px semibold word owes, and a section's count badge was the third instance. The
		// pressed label takes the token's own pair for an accent fill; the other two take --text,
		// and the accent wash stays the mark of the current row.
		// The pressed fill is the kit's now: the page writes the atom and the pair is measured where it
		// lives, so a page that re-declares its own fill reddens here rather than passing twice (#827).
		expect(WEB_COMPONENTS_CSS).toContain(
			'.bf-tabs--fill .bf-tabs__item:where([aria-pressed="true"],[aria-selected="true"]){--ink:var(--on-accent);background:var(--accent);color:var(--on-accent)}',
		);
		expect(REVIEW_CSS).not.toContain('.review-view .bf-tabs__item[aria-pressed="true"]');
		expect(WEB_COMPONENTS_CSS).toContain(".bf-outline__link:hover{background:var(--surface);color:var(--text)}");
		expect(REVIEW_CSS).toContain("background:var(--accent-soft);color:var(--text);font:var(--fs-xs)/18px");
	});

	test("draws the removed mark in the row's ink, not on the accent wash", () => {
		// --muted on the accent wash over the raised rail measured 4.20:1 dark; the mark is a quiet
		// fact like the size number, so it takes that rule: no plane, --muted, --text when current.
		expect(REVIEW_CSS).toContain(
			".review-outline__removed{flex:0 0 auto;min-width:18px;padding:0 5px;color:var(--muted);",
		);
		expect(REVIEW_CSS).toContain('.bf-outline__link[aria-current="true"] .review-outline__removed{color:var(--text)}');
	});

	test("labels a block's comment badge in the text colour", () => {
		// The badge sits on the block's own margin, over the surface a hovered block takes, so the
		// accent on the wash measured 4.48 at best and 4.27 on the raised rail — #736's pairing, and
		// the last of the five rules it moved. The block is the page's, the pairing is the kit's.
		const badge = /\.bf-block__count\{([^}]*)\}/.exec(REVIEW_CSS)?.[1] ?? "";
		expect(badge, "the badge is drawn on the wash").toContain("background:var(--accent-soft)");
		expect(badge, "and its label is the text colour").toContain("color:var(--text)");
		expect(badge, "never the accent").not.toContain("color:var(--accent)");
	});

	test("draws one row height, not a spine", () => {
		// Card 1631 reverses 1515: the outline is a list to navigate, and a section's size is the number
		// beside its name. Every row keeps one rhythm, and the caption is the list's first row.
		expect(REVIEW_CSS).not.toContain("--spine-floor");
		expect(REVIEW_CSS).not.toContain("li[data-size]");
		expect(REVIEW_CSS).not.toContain("review-nav");
		expect(REVIEW_CSS).not.toContain("lvl-");
		expect(WEB_COMPONENTS_CSS).toContain(
			".bf-outline__link{display:flex;align-items:center;gap:var(--space-2);min-height:32px;padding:0 8px",
		);
		expect(WEB_COMPONENTS_CSS).toContain(".bf-outline__title{display:flex;align-items:center;min-height:32px;");
	});

	test("closes the head with air, not a rule under the finish block", () => {
		// A rule under the finish block read as a box drawn around it rather than as the seam between
		// the rail's two parts; the head's own padding parts them.
		expect(REVIEW_CSS).toContain(".review-panel--head{padding-bottom:var(--space-3)}");
		expect(REVIEW_CSS).not.toContain("border-bottom:1px solid var(--border-strong)");
	});
});

let browser: TestBrowser;

/** The contrast of two painted colours, which the page reports as rgb()/rgba() strings. */
function contrastOf(colour: string, background: string): number {
	const luminance = (value: string): number => {
		const parts = /rgba?\(([^)]+)\)/.exec(value)?.[1]?.split(",").map(Number) ?? [];
		const [r = 0, g = 0, b = 0] = parts.map((channel) => {
			const fraction = channel / 255;
			return fraction <= 0.03928 ? fraction / 12.92 : ((fraction + 0.055) / 1.055) ** 2.4;
		});
		return 0.2126 * r + 0.7152 * g + 0.0722 * b;
	};
	const [high, low] = [luminance(colour), luminance(background)].sort((left, right) => right - left) as [
		number,
		number,
	];
	return Math.round(((high + 0.05) / (low + 0.05)) * 100) / 100;
}

describe.skipIf(REVIEW_CHROME === undefined)("the rail's geometry and colours", () => {
	beforeAll(async () => {
		browser = await launchReviewBrowser();
	}, 30_000);

	afterAll(async () => {
		await browser?.close();
	}, 30_000);

	test("leads with the state, on one geometry, under a parted head", async () => {
		// The fixture is the owner's page: one step of three ticked, one stored comment. Ratios are
		// floors — 4.5 for a label, 3 for a graphic — which hold in either theme; the light theme
		// measures 5.19 for the pressed label.
		const review = await mountReview(REVIEW_PAGE);
		const page = await openReview(browser, review.url);
		try {
			// A string expression evaluates to `unknown`; this is the shape the page returns, and
			// the assertions below are what hold it to that.
			const rail = (await page.evaluate(`(function () {
				var box = function (selector) {
					var node = document.querySelector(selector);
					if (!node) return null;
					var rect = node.getBoundingClientRect();
					return { top: Math.round(rect.top), bottom: Math.round(rect.bottom), width: Math.round(rect.width), height: Math.round(rect.height) };
				};
				var row = function (selector) {
					var node = document.querySelector(selector);
					return node ? { height: Math.round(node.getBoundingClientRect().height), overflow: node.scrollWidth - node.clientWidth } : null;
				};
				var painted = function (selector, property) {
					var node = document.querySelector(selector);
					return node ? getComputedStyle(node).getPropertyValue(property) : "";
				};
				var pressed = '#review-view .bf-tabs__item[aria-pressed="true"]';
				var caption = document.getElementById("review-view-label");
				return {
					facts: box("#review-facts"),
					caption: box("#review-view-label"),
					view: box("#review-view"),
					finish: box(".review-finish"),
					head: box(".review-panel--head"),
					navTitle: box(".bf-outline__title"),
					sections: box("#review-sections"),
					proof: row("#fact-proof"),
					comment: row(".review-facts .review-fact:last-child"),
					value: box("#fact-proof"),
					captionText: caption ? caption.textContent : "",
					groupName: document.getElementById("review-view").getAttribute("aria-labelledby"),
					seamWidth: parseFloat(painted(".review-panel--head", "border-bottom-width")),
					pressedColour: painted(pressed, "color"),
					pressedBackground: painted(pressed, "background-color"),
					pipColour: getComputedStyle(document.documentElement).getPropertyValue("--dim"),
					railBackground: painted(".bf-app__sidebar", "background-color")
				};
			})()`)) as {
				facts: { top: number; bottom: number };
				caption: { top: number; bottom: number } | null;
				view: { top: number; bottom: number };
				finish: { top: number; bottom: number };
				head: { bottom: number };
				navTitle: { top: number };
				sections: { top: number };
				proof: { height: number; overflow: number } | null;
				comment: { height: number; overflow: number } | null;
				captionText: string;
				groupName: string | null;
				seamWidth: number;
				pressedColour: string;
				pressedBackground: string;
				pipColour: string;
				railBackground: string;
			};
			// The order a reader meets the rail in: state, the switch under its caption, the outline, the
			// sentence about the actions, then the keys — the sentence moved to the foot, where it reads as
			// the footnote it is instead of a box over the outline the rail exists to show (#1680).
			expect(rail.facts.bottom, "the state leads the rail").toBeLessThanOrEqual(rail.caption?.top ?? -1);
			expect(rail.caption?.bottom, "the caption sits on the switch").toBeLessThanOrEqual(rail.view.top);
			expect(rail.view.bottom).toBeLessThanOrEqual(rail.navTitle.top);
			expect(rail.navTitle.top, "the outline comes before the sentence").toBeLessThan(rail.finish.top);
			expect(rail.captionText).toBe("Show in the plan");
			expect(rail.groupName, "the group is named by the caption a reader can see").toBe("review-view-label");
			// One geometry: the row that carries the progress is the row that carries the count.
			// Every fact row shares one geometry: a whole label and a value flush right, never a second
			// line. The pip track that used to be the first row is gone with the meter it drew.
			expect(rail.proof?.height, "the fact rows agree").toBe(rail.comment?.height ?? -1);
			expect(rail.proof?.overflow, "the proof row fits its panel").toBeLessThanOrEqual(0);
			const pressedRatio = contrastOf(rail.pressedColour, rail.pressedBackground);
			expect(pressedRatio, `the pressed label draws at ${pressedRatio}:1`).toBeGreaterThanOrEqual(4.5);
			// No rule between the parts: the rail parts its head from its list with air alone.
			expect(rail.seamWidth, "the head is closed by air, not a rule").toBe(0);
			expect(rail.navTitle.top - rail.head.bottom, "the outline starts below the head").toBeGreaterThanOrEqual(8);
			expect(rail.finish.top, "the sentence is the foot's, under the head").toBeGreaterThan(rail.head.bottom);
		} finally {
			await review.close();
		}
	});

	test("keeps a hovered outline link's label readable", async () => {
		// Hover is a label state too, so it is measured in it rather than read out of the rule. The
		// row measured is one that is not the current one — the outline marks the section the reader
		// is in, and a marked row keeps its own selected paper — and the pair is read in the same
		// evaluation that sees the hover: the outline is repainted as the reader scrolls, so a read
		// in a second call can land on the resting row and report a transparent plane.
		const review = await mountReview(REVIEW_PAGE);
		const page = await openReview(browser, review.url);
		try {
			await page.waitForSelector('#outline-list a[aria-current="true"]', { timeout: REVIEW_PAINT_MS });
			const resting = page.locator('#outline-list a:not([aria-current="true"])').first();
			await resting.hover();
			const link = await resting.elementHandle();
			const hovered = (await page
				.waitForFunction(
					(node: { matches(selector: string): boolean }) => {
						// The page's own resolver, named structurally: this suite compiles without the DOM lib.
						const paint = (
							globalThis as unknown as {
								getComputedStyle(element: unknown): { color: string; backgroundColor: string };
							}
						).getComputedStyle(node);
						if (!node.matches(":hover")) return false;
						if (paint.backgroundColor === "rgba(0, 0, 0, 0)") return false;
						return { colour: paint.color, background: paint.backgroundColor };
					},
					link,
					{ timeout: REVIEW_PAINT_MS },
				)
				.then((handle) => handle.jsonValue())) as { colour: string; background: string };
			const ratio = contrastOf(hovered.colour, hovered.background);
			expect(ratio, `a hovered outline link draws at ${ratio}:1, not the 4.27 it wore`).toBeGreaterThanOrEqual(4.5);
		} finally {
			await review.close();
		}
	});

	test("draws the switch's caption on every role's page, not only the owner's", async () => {
		// The caption names the document this reader is looking at, so a viewer gets it too:
		// both roles' rails are one order, and only the facts differ.
		for (const role of ["viewer"] as const) {
			const review = await mountReview({ ...REVIEW_PAGE, role, canApprove: false });
			const page = await openReview(browser, review.url);
			try {
				expect(await page.textContent("#review-view-label")).toBe("Show in the plan");
				expect(await page.$eval("#review-view", (node) => node.getAttribute("aria-labelledby"))).toBe(
					"review-view-label",
				);
				// A viewer's page has no step fact to draw, and the rail still leads with the count.
				expect(islandOf(await page.content()).role).toBe(role);
			} finally {
				await review.close();
			}
		}
	});
});

/** Two sections of different length, so the size printed can be compared. */
const SPINE_PLAN = ["# Plan", "", "## Short", "", "One.", "", "## Long", "", "One.", "", "Two.", "", "Three.", ""].join(
	"\n",
);

/** Every outline row as the page draws it: the box's height, the size printed, and the mark. */
function spineRows(): Array<{ height: number; size: string; current: boolean }> {
	const doc = globalThis as unknown as {
		document: { querySelectorAll(selector: string): { length: number } & Record<number, Shape | undefined> };
	};
	interface Shape {
		textContent: string | null;
		getBoundingClientRect(): { height: number };
		getAttribute(name: string): string | null;
		querySelector(selector: string): Shape | null;
	}
	const nodes = doc.document.querySelectorAll("#outline-list li");
	const out: Array<{ height: number; size: string; current: boolean }> = [];
	for (let index = 0; index < nodes.length; index += 1) {
		const node = nodes[index];
		if (node === undefined) continue;
		const link = node.querySelector("a");
		out.push({
			// The box, not a class: the height is whatever the sheet draws, read from the browser.
			height: Math.round(node.getBoundingClientRect().height),
			size: link?.querySelector(".review-outline__size")?.textContent ?? "",
			current: link?.getAttribute("aria-current") === "true",
		});
	}
	return out;
}

describe.skipIf(REVIEW_CHROME === undefined)("the rail's rows", () => {
	let spineBrowser: TestBrowser;
	let spine: Awaited<ReturnType<typeof mountReview>>;

	beforeAll(async () => {
		spineBrowser = await launchReviewBrowser();
		spine = await mountReview(
			reviewPageData({
				base: REVIEW_MOUNT_BASE,
				path: "~/.pi/agent/plans/probe/spine.md",
				content: SPINE_PLAN,
				caller: { role: "owner" },
				token: "tok",
				canApprove: true,
			}),
		);
	}, 30_000);

	afterAll(async () => {
		await spineBrowser?.close();
		await spine?.close();
	}, 30_000);

	test("draws every row at one height at the desk and keeps the size printed", async () => {
		const page = await openPlanTab(spineBrowser, spine.url, { width: 1440, height: 900 });
		const drawn = await page.evaluate(spineRows);
		// The island counts the section's content: Short's one paragraph, Long's three — the heading at
		// the section's own line is its name, so it is not a block of its own (#1723).
		expect(drawn.map((row) => row.size)).toEqual(["1", "3"]);
		expect(new Set(drawn.map((row) => row.height)).size, "one rhythm, not a spine").toBe(1);
		expect(drawn[0]?.height, "the desk's row is 32").toBe(32);
		expect(drawn.filter((row) => row.current)).toHaveLength(1);
		await page.close();
	});

	test("draws the same one height in the folded band", async () => {
		// The band keeps its 44px touch rows: one height there too, and the number is still printed.
		const page = await openPlanTab(spineBrowser, spine.url, { width: 1100, height: 900 });
		await page.locator("#review-sections > summary").click();
		const drawn = await page.evaluate(spineRows);
		expect(drawn.map((row) => row.size)).toEqual(["1", "3"]);
		expect(drawn[0]?.height).toBe(drawn[1]?.height);
		expect(drawn[0]?.height, "the band's row is a touch target").toBeGreaterThanOrEqual(44);
		await page.close();
	});
});
