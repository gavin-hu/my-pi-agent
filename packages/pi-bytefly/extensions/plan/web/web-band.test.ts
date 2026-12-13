/**
 * The review's narrow band, as a phone and a narrow window meet it.
 *
 * The defects this card fixes are geometry, which no class name shows: the rail's head was band
 * chrome above the fold, so a phone spent 207px of 844 on chrome it could not put away and the
 * document began 43% down the screen; opened, the outline was a flat wrap of equal 26px rows.
 * Every case here reads a box, a computed style or a chip's words.
 *
 * It is its own suite because `web-narrow.test.ts` carries the width's other subject — a fence
 * that wraps rather than scrolls — and because the band's cases are about a surface the desk
 * never draws, which is the last case here: the desk's rail must be the one #731 landed.
 *
 * Where the machine has no browser the suite skips, naming `PI_CHROME`, so `bun run check` stays
 * green without Chrome and still says why nothing ran.
 */

import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Page } from "playwright-core";
import type { TestBrowser } from "../../../../../test/helpers/browser.ts";
import {
	launchReviewBrowser,
	mountReview,
	openPlanTab,
	reviewNote,
	REVIEW_CHROME,
	REVIEW_PAGE,
	REVIEW_PAINT_MS,
	type ReviewMount,
} from "../../../../../test/helpers/plan-browser.ts";
import { notesTally, paintBandCounts } from "./web-band.ts";

describe("the band's counts", () => {
	test("name each figure the row prints, and take the split from the one tally", () => {
		// The row is also the fold's own name, and "All 1/3 1" was three figures with no subject: `1/3`
		// beside the view chip read as a pager, and a bare `1` could have been anything (#1675).
		const nodes: Record<string, { text: string | null; labels: Record<string, string> }> = {
			"band-steps": { text: "", labels: {} },
			"band-comments": { text: "", labels: {} },
		};
		const scope = globalThis as unknown as { document?: unknown };
		const before = scope.document;
		scope.document = {
			getElementById: (id: string) => {
				const node = nodes[id];
				if (node === undefined) return null;
				return {
					get textContent(): string {
						return node.text ?? "";
					},
					set textContent(value: string) {
						node.text = value;
					},
					setAttribute(name: string, value: string) {
						node.labels[name] = value;
					},
				};
			},
		};
		try {
			paintBandCounts({ done: 1, total: 3 }, [{}, { resolved: true }]);
		} finally {
			scope.document = before;
		}
		expect(nodes["band-steps"]?.text).toBe("1/3 steps");
		expect(nodes["band-steps"]?.labels["aria-label"]).toBe("1 of 3 steps done");
		expect(nodes["band-comments"]?.text, "the open notes, and it says so").toBe("1 open");
		expect(nodes["band-comments"]?.labels["aria-label"]).toBe("1 open note");
	});

	test("divides the list in one place", () => {
		// The header's chip, this row's two, the rail's fact and the column's head all read this, so a
		// settled note cannot be counted by one and forgotten by another (#1674).
		expect(notesTally([])).toEqual({ total: 0, open: 0, resolved: 0 });
		expect(notesTally([{}, { resolved: true }, {}])).toEqual({ total: 3, open: 2, resolved: 1 });
	});
});

/** What one case reads off the served page, measured rather than described by a class. */
interface Band {
	sectionsOpen: boolean;
	planTop: number;
	docTop: number;
	bandHeight: number;
	headerBottom: number;
	summaryTop: number;
	summaryHeight: number;
	headVisible: boolean;
	chips: { view: string; steps: string; comments: string };
	linkTops: number[];
	linkHeights: number[];
	linkPads: string[];
	listDisplay: string;
	bandScrolls: number;
}

async function band(page: Page): Promise<Band> {
	return page.evaluate(() => {
		const scope = globalThis as unknown as {
			document: {
				getElementById(id: string): unknown;
				querySelector(selector: string): unknown;
				querySelectorAll(selector: string): Iterable<unknown>;
			};
			getComputedStyle(node: unknown): { display: string; paddingLeft: string };
		};
		const doc = scope.document;
		const styled = scope.getComputedStyle;
		const box = (node: unknown): { top: number; bottom: number; height: number } => {
			const rect = (
				node as { getBoundingClientRect(): { top: number; bottom: number; height: number } }
			).getBoundingClientRect();
			return { top: Math.round(rect.top), bottom: Math.round(rect.bottom), height: Math.round(rect.height) };
		};
		const text = (id: string): string =>
			((doc.getElementById(id) as { textContent: string | null } | null)?.textContent ?? "").trim();
		const sections = doc.getElementById("review-sections") as { open: boolean };
		const summary = doc.querySelector(".bf-app__sidebar .bf-panel__summary");
		const head = doc.querySelector(".review-panel--head") as { checkVisibility(): boolean };
		const sidebar = doc.querySelector(".bf-app__sidebar") as { scrollHeight: number; clientHeight: number };
		const links = [...doc.querySelectorAll("#outline-list a")] as unknown as {
			getBoundingClientRect(): { top: number; height: number };
		}[];
		return {
			sectionsOpen: sections.open,
			planTop: box(doc.getElementById("plan")).top,
			docTop: box(doc.querySelector("#plan .bf-block")).top,
			bandHeight: box(sidebar).height,
			headerBottom: box(doc.querySelector(".bf-app__head")).bottom,
			summaryTop: box(summary).top,
			summaryHeight: box(summary).height,
			headVisible: head.checkVisibility(),
			chips: { view: text("band-view"), steps: text("band-steps"), comments: text("band-comments") },
			linkTops: links.map((link) => Math.round(link.getBoundingClientRect().top)),
			linkHeights: links.map((link) => Math.round(link.getBoundingClientRect().height)),
			linkPads: links.map((link) => styled(link).paddingLeft),
			listDisplay: styled(doc.getElementById("outline-list")).display,
			bandScrolls: Math.round(sidebar.scrollHeight - sidebar.clientHeight),
		};
	});
}

describe.skipIf(REVIEW_CHROME === undefined)("the review's narrow band", () => {
	let mount: ReviewMount;
	let browser: TestBrowser;

	beforeAll(async () => {
		mount = await mountReview(REVIEW_PAGE);
		browser = await launchReviewBrowser();
	}, 30_000);

	afterAll(async () => {
		await browser?.close();
		await mount?.close();
	}, 30_000);

	/** The suite's tab on the served review at one width, with its blocks painted. */
	async function open(width: number, height = 900): Promise<Page> {
		const page = await openPlanTab(browser, mount.url, { width, height });
		await page.waitForSelector("#plan .bf-block", { timeout: REVIEW_PAINT_MS });
		return page;
	}

	test("costs one row when shut, at a phone and at a narrow window", async () => {
		// 207px of an 844 phone and 190 at 900 before this card: the head panel was band chrome
		// the reader could not fold, so the document began at 362 (43% of the phone) and 301.
		//
		// The phone's bound moved out by 16 with the row's fourth verb (#1685): approve, refine and save
		// do not fit beside the reading line at 390, so the row wraps and More takes a second line — the
		// band still costs its one row, and `planTop - headerBottom` still holds, which is the structural
		// promise this case protects. #1702 then raised a plain button's floor to 24px, which grew the
		// head by 2 and the document start with it: the user's ruling for #1708 was to take those 2px
		// out of the page's own control row and keep the budget where the page now costs it. So 226 is
		// the budget and the page's 224 the measurement; the three assertions above did not move.
		for (const [width, bound] of [
			[390, 226],
			[900, 180],
		] as const) {
			const page = await open(width);
			const shape = await band(page);
			expect(shape.sectionsOpen, `the fold starts shut at ${width}`).toBe(false);
			expect(shape.summaryHeight, "the row is a touch target").toBeGreaterThanOrEqual(44);
			expect(shape.bandHeight, `the shut band is one row,`).toBeLessThanOrEqual(46);
			expect(shape.headVisible, "the head panel is not drawn behind a shut fold").toBe(false);
			expect(shape.planTop - shape.headerBottom, "nothing but the row sits under the header").toBeLessThanOrEqual(46);
			expect(shape.docTop, `the document starts above ${bound}, at ${shape.docTop}`).toBeLessThan(bound);
		}
	});

	test("carries the view and both counts in the row while the fold is shut", async () => {
		// The reversal of #729 is only honest if the row keeps what that card protected: a filtered
		// plan that reads as a short one. The fixture is 1 of 3 steps ticked with one stored note,
		// and the view is changed on the page rather than in the bundle, so a chip that never
		// repaints fails here.
		const page = await open(390);
		const shut = await band(page);
		expect(shut.chips).toEqual({ view: "All", steps: "1/3 steps", comments: "1 open" });
		await page.click("#review-sections > summary");
		await page.click('[data-value="comments"]');
		await page.click("#review-sections > summary");
		const after = await band(page);
		expect(after.sectionsOpen).toBe(false);
		expect(after.chips.view, "the row follows the view the reader pressed").toBe("Comments");
	});

	test("opens into one vertical section per row, touch-sized, inside the band's cap", async () => {
		// The flat wrap was eight equal 25px rows with no indentation; the band is the shell's 50vh
		// box (collapsedShell), so an open fold pushes the document to half the window and no
		// further, and scrolls instead. The row stays at the band's top while it does, or the only
		// way to shut the fold scrolls away with it. Twelve sections, so the fold has more than the
		// band can show: the fixture's two would fit and prove nothing about scrolling.
		const tall = await mountReview({
			...REVIEW_PAGE,
			outline: Array.from({ length: 12 }, (_, index) => ({
				id: `s-${index}`,
				line: index,
				level: index % 3 === 0 ? 1 : 2,
				text: `Section ${index + 1}`,
			})),
		});
		const page = await openPlanTab(browser, tall.url, { width: 390, height: 700 });
		try {
			await page.waitForSelector("#plan .bf-block", { timeout: REVIEW_PAINT_MS });
			await page.click("#review-sections > summary");
			const shape = await band(page);
			expect(shape.sectionsOpen).toBe(true);
			expect(shape.listDisplay, "one section per row, not a wrapped cloud").toBe("block");
			expect(new Set(shape.linkTops).size, "every link gets its own line").toBe(shape.linkTops.length);
			for (const height of shape.linkHeights) {
				expect(height, "a thumb target, not a 26px row").toBeGreaterThanOrEqual(44);
			}
			// The hierarchy the wrap threw away: a level-2 row is indented past a level-1 one.
			const [first, second] = shape.linkPads;
			expect(Number.parseFloat(second ?? "0")).toBeGreaterThan(Number.parseFloat(first ?? "0"));
			// The shell's cap, not a second scroller on the list.
			expect(shape.bandHeight, `the band is capped at 50vh, at ${shape.bandHeight}`).toBeLessThanOrEqual(351);
			expect(shape.bandScrolls, "the band scrolls what it cannot show").toBeGreaterThan(0);
			// Scrolled to the bottom, the row is still the row: sticky inside the band.
			await page.evaluate(() => {
				const sidebar = (
					globalThis as unknown as { document: { querySelector(selector: string): unknown } }
				).document.querySelector(".bf-app__sidebar") as { scrollTop: number; scrollHeight: number };
				sidebar.scrollTop = sidebar.scrollHeight;
			});
			const scrolled = await band(page);
			expect(
				Math.abs(scrolled.summaryTop - scrolled.headerBottom),
				"the row stays at the band's top",
			).toBeLessThanOrEqual(2);
		} finally {
			// The tab outlives this case's mount: park it before the server goes.
			await page.goto("about:blank");
			await tall.close();
		}
	});

	test("leaves the desk's rail exactly as it was, at 1280", async () => {
		// The desk keeps the row's own markup hidden and the fold open, so #731's rail — the state,
		// the captioned switch, the help, the seam, then the outline — is what a desk draws, and its
		// rows keep the list's own rhythm no thumb needs.
		const page = await open(1280);
		const shape = await band(page);
		expect(shape.sectionsOpen, "a desk keeps the outline open").toBe(true);
		expect(shape.summaryHeight, "the band's row is the kit's hidden element").toBe(0);
		expect(shape.headVisible, "the head panel is the rail's first block").toBe(true);
		expect(shape.planTop, "the document sits beside the rail").toBeLessThan(200);
		expect(shape.linkHeights[0], `a desk row keeps its 32px rhythm, at ${shape.linkHeights[0]}`).toBe(32);
	});

	test("draws the view switch on one row at the desk and in the band", async () => {
		// The rail's 208px fits All, Changed and Comments only at 8px a side; the band's head is a
		// picker, so the strip keeps a rail's width instead of stretching over the document.
		for (const [width, folded] of [
			[1280, false],
			[1000, true],
		] as const) {
			const page = await open(width);
			if (folded) await page.click("#review-sections > summary");
			const strip = (await page.evaluate(`(function () {
				var items = Array.prototype.slice.call(document.querySelectorAll("#review-view .bf-tabs__item"));
				var group = document.getElementById("review-view");
				return {
					tops: items.map(function (node) { return Math.round(node.getBoundingClientRect().top); }),
					width: Math.round(group.getBoundingClientRect().width)
				};
			})()`)) as { tops: number[]; width: number };
			expect(new Set(strip.tops).size, `the switch is one row at ${width}`).toBe(1);
			if (folded) expect(strip.width, "the band's switch keeps a rail's width").toBeLessThanOrEqual(416);
			await page.close();
		}
	});

	test("puts the band above the drawer, so its chips and switch are reachable", async () => {
		// At 1000 the drawer painted from the body's top over the band's row, so the chips were hidden
		// and untappable; with the fold open it cut the Comments segment to its last 34px.
		const page = await open(1000);
		const shut = (await page.evaluate(`(function () {
			var chip = document.getElementById("band-view");
			var rect = chip.getBoundingClientRect();
			var hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
			var aside = document.getElementById("review-notes").getBoundingClientRect();
			var summary = document.querySelector("#review-sections > summary").getBoundingClientRect();
			return { hit: hit.id, asideTop: Math.round(aside.top), summaryBottom: Math.round(summary.bottom) };
		})()`)) as { hit: string; asideTop: number; summaryBottom: number };
		expect(shut.hit, "the chip is the reader's").toBe("band-view");
		expect(shut.asideTop, "the drawer starts under the band's row").toBeGreaterThanOrEqual(shut.summaryBottom);
		await page.click("#review-sections > summary");
		const unfolded = (await page.evaluate(`(function () {
			var item = document.querySelector('#review-view [data-value="comments"]');
			var rect = item.getBoundingClientRect();
			var hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
			return { hit: hit.getAttribute("data-value"), drawer: getComputedStyle(document.getElementById("review-notes")).display };
		})()`)) as { hit: string | null; drawer: string };
		expect(unfolded.drawer, "the drawer steps aside while the fold is open").toBe("none");
		expect(unfolded.hit, "the Comments segment is reachable").toBe("comments");
		await page.close();
	});

	test("puts the header above the band, so More reaches Back to Pi on a phone", async () => {
		// The band's summary is a later sibling at the same z-index, so it painted over the menu.
		const page = await open(600, 500);
		await page.click("#review-more > summary");
		const hit = (await page.evaluate(`(function () {
			var rect = document.getElementById("cancel").getBoundingClientRect();
			var node = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
			return node.id || node.className;
		})()`)) as string;
		expect(hit).toBe("cancel");
		await page.close();
	});

	test("puts the band's head on the summary's edge", async () => {
		// The summary is the shell's 16px row and the head panel added its own 16 inside the shell's
		// 12; both are the rail's 12 now, so the head starts on the summary's content edge — where its
		// caret sits, and where the rows below start.
		const page = await open(1000);
		await page.click("#review-sections > summary");
		const shape = (await page.evaluate(`(function () {
			var summary = document.querySelector("#review-sections > summary");
			var pad = parseFloat(getComputedStyle(summary).paddingLeft);
			var facts = document.getElementById("review-facts").getBoundingClientRect();
			return { edge: Math.round(summary.getBoundingClientRect().left + pad), facts: Math.round(facts.left) };
		})()`)) as { edge: number; facts: number };
		expect(shape.facts).toBe(shape.edge);
		await page.close();
	});

	test("gives the plan the height the notes do not need, with a floor under the pane", async () => {
		// Six notes used to take the whole body: the notes row was an uncapped auto row, so the pane
		// collapsed to 0px between 641 and 860. The column is content-sized up to 55% now with 45% as
		// the pane's floor, so a full column scrolls inside itself and the plan keeps its half — and
		// one card leaves the plan everything the head and that card do not use, where a flat 55%
		// share gave a column of air the room the document needed.
		const notes = Array.from({ length: 6 }, (_, index) => reviewNote(3, `note ${index + 1}`));
		const many = await mountReview({ ...REVIEW_PAGE, notes });
		try {
			const page = await openPlanTab(browser, many.url, { width: 700, height: 700 });
			const rows = (await page.evaluate(`(function () {
				var body = document.querySelector(".bf-app__body").getBoundingClientRect();
				var pane = document.querySelector(".bf-app__main").getBoundingClientRect();
				var aside = document.querySelector(".bf-app__aside").getBoundingClientRect();
				var list = document.querySelector(".bf-aside__list");
				return {
					body: Math.round(body.height),
					pane: Math.round(pane.height),
					aside: Math.round(aside.height),
					scrolls: list.scrollHeight > list.clientHeight + 1
				};
			})()`)) as { body: number; pane: number; aside: number; scrolls: boolean };
			expect(rows.pane, `the pane keeps its floor, at ${rows.pane} of ${rows.body}`).toBeGreaterThanOrEqual(
				0.44 * rows.body,
			);
			expect(rows.aside, `the notes take at most 55%, at ${rows.aside}`).toBeLessThanOrEqual(0.56 * rows.body);
			expect(rows.scrolls, "a full column scrolls inside itself").toBe(true);
			await page.close();
		} finally {
			await many.close();
		}
		const empty = await mountReview({ ...REVIEW_PAGE, notes: [] });
		try {
			const page = await openPlanTab(browser, empty.url, { width: 380, height: 700 });
			const shape = (await page.evaluate(`(function () {
				var body = document.querySelector(".bf-app__body").getBoundingClientRect();
				var pane = document.querySelector(".bf-app__main").getBoundingClientRect();
				var aside = document.getElementById("review-notes").getBoundingClientRect();
				return { body: body.height, pane: pane.height, aside: Math.round(aside.height) };
			})()`)) as { body: number; pane: number; aside: number };
			expect(shape.aside, "an empty column is its head row").toBeLessThanOrEqual(48);
			expect(shape.pane / shape.body, "an empty column costs the plan nothing but the band").toBeGreaterThanOrEqual(
				0.8,
			);
			await page.close();
		} finally {
			await empty.close();
		}
	});
});
