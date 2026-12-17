/**
 * The plan review page's layout: narrow band, filenames, header row and rows, driven in headless Chrome.
 *
 * Carries the retired browser suites `web-band.test.ts`, `web-narrow.test.ts`,
 * `web-where.test.ts` and `web-files.test.ts` (their Chrome-driven cases; the band tally and
 * file-island cases moved in-gate).
 */

import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Browser as TestBrowser, Page } from "@playwright/test";
import { HOOK_TIMEOUT_MS } from "../../playwright.config.ts";
import { REVIEW_CSS } from "@gavin-hu/pi-bytefly/extensions/plan/web/web-page.ts";
import { reviewPageData } from "@gavin-hu/pi-bytefly/extensions/plan/web/web-payload.ts";
import {
	type ReviewMount,
	closePlanPagesAfterEach,
	launchPlanBrowser,
	mountReview,
	openPlanTab,
	PLAN_CHROME,
	REVIEW_MOUNT_BASE,
	REVIEW_PAGE,
	REVIEW_PAINT_MS,
	reviewNote,
	reviewRowsAt,
} from "../../fixtures/plan.ts";

closePlanPagesAfterEach();

{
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

	describe.skipIf(PLAN_CHROME === undefined)("the review's narrow band", () => {
		let mount: ReviewMount;
		let browser: TestBrowser;

		beforeAll(async () => {
			mount = await mountReview(REVIEW_PAGE);
			browser = await launchPlanBrowser();
		}, HOOK_TIMEOUT_MS);

		afterAll(async () => {
			await browser?.close();
			await mount?.close();
		}, HOOK_TIMEOUT_MS);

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
}

{
	/**
	 * A fence at a phone's width: the line wraps, so the text is read rather than scrolled
	 * for. At a desk the same fence keeps the line whole, which is what a command or a log wants.
	 *
	 * The measurement is the fence's own: content wider than the box is content the reader has
	 * to scroll, and that is the defect — an overlay scrollbar draws nothing until it is used.
	 * Both routes a fence takes are covered: an unlabelled one falls back to the `code` text
	 * node, and a highlighted one renders one `bf-code__line` span per line.
	 *
	 * The fixture line is what makes the 1280 case honest, so it is sized off the panel and not
	 * off this machine's font: the panel is 928 px, and a line of N characters at 13 px outgrows
	 * it when N x 13 x the font's advance is past 928. A machine's mono runs from 0.45 em to
	 * 0.60 em — SF Mono is the wide end and Consolas, the one Windows resolves, is 0.55 — so a
	 * 122-character line cleared the box by 7% here and fitted it on Windows, where the wait
	 * could never come true. This line is 202 characters: 32% wider than the box even at 0.45 em.
	 *
	 * It needs a browser. Where the machine has none the suite skips, naming `PI_CHROME`, so
	 * `bun run check` stays green on a runner without Chrome and still says why nothing ran.
	 */

	/** A command's target: 202 characters, with no spaces, which outgrows a 1280 panel at any advance. */
	const LONG =
		"/Users/someone/.pi/agent/plans/8872d3adda0e/2026-11-11-1453-instant-board-frames/snapshots/2026-11-12T201200Z/workspaces/my-pi-agent/.pi/worktrees/instant-board-frames/extensions/plan/web/web-narrow.test.ts";

	/** A run with no break opportunity in it at all: no space, no hyphen, no slash. */
	const RUN = "x".repeat(400);

	/** The panel's box and its content, as the page measures them. */
	interface Panel {
		scrollWidth: number;
		clientWidth: number;
		textContent: string | null;
	}

	/** One code panel, by the order the page draws them. */
	async function panel(page: Page, at: number): Promise<Panel> {
		return page.$$eval(
			"#plan .bf-block pre",
			(nodes, index) => {
				const node = nodes[index] as unknown as Panel | undefined;
				if (node === undefined) throw new Error(`the page drew no code panel at ${index}`);
				return { scrollWidth: node.scrollWidth, clientWidth: node.clientWidth, textContent: node.textContent };
			},
			at,
		);
	}

	/**
	 * The panel a wait reads, found inline: a predicate handed to Playwright is serialized into
	 * the page and closes over nothing, so the lookup is repeated rather than shared.
	 */
	async function measured(page: Page, at: number, relation: "fits" | "outgrows"): Promise<void> {
		try {
			await page.waitForFunction(
				({ index, want }) => {
					const nodes = (
						globalThis as unknown as { document: { querySelectorAll(selector: string): ArrayLike<Panel> } }
					).document.querySelectorAll("#plan .bf-block pre");
					const node = Array.from(nodes)[index];
					if (node === undefined) return false;
					return want === "fits" ? node.scrollWidth <= node.clientWidth : node.scrollWidth > node.clientWidth;
				},
				{ index: at, want: relation },
				{ timeout: REVIEW_PAINT_MS },
			);
		} catch (cause) {
			// A wait that never lands is usually a fixture this machine's font cannot satisfy, so the
			// box that was measured is worth more than the timeout on its own.
			const drawn = await panel(page, at).catch(() => undefined);
			const width = page.viewportSize()?.width ?? 0;
			const box =
				drawn === undefined
					? `the page drew no code panel at ${at}`
					: `${drawn.scrollWidth}px of content in a ${drawn.clientWidth}px box`;
			throw new Error(`the panel at ${at} never ${relation} at ${width}: ${box}`, { cause });
		}
	}

	/** Wait until the panel's content outgrows its box: what a line nothing can fold looks like. */
	async function outgrows(page: Page, at: number): Promise<void> {
		await measured(page, at, "outgrows");
	}

	let mount: ReviewMount;
	let browser: TestBrowser;

	describe.skipIf(PLAN_CHROME === undefined)("a fenced line at a narrow width", () => {
		beforeAll(async () => {
			mount = await mountReview({
				...REVIEW_PAGE,
				blocks: [
					{ start: 0, end: 0, kind: "heading", lines: ["# A plan"], level: 1, text: "A plan" },
					{ start: 1, end: 1, kind: "paragraph", lines: ["Run this:"] },
					// No language on the fence, so the page draws the line as a text node.
					{
						start: 2,
						end: 2,
						kind: "code",
						lines: ["```", "$ pi doctor " + LONG, "```"],
						fence: { char: "`", length: 3, info: "" },
						body: ["$ pi doctor " + LONG],
					},
					// A named fence, which the session highlights: the same line, one span tall.
					{
						start: 5,
						end: 5,
						kind: "code",
						lines: ["```text", "GET " + LONG, "```"],
						fence: { char: "`", length: 3, info: "text" },
						body: ["GET " + LONG],
					},
					// A fence with one run and nothing to fold it at: the box scrolls it, at any width.
					{
						start: 8,
						end: 8,
						kind: "code",
						lines: ["```text", RUN, "```"],
						fence: { char: "`", length: 3, info: "text" },
						body: [RUN],
					},
				],
				code: { "5": [`<span class="tok-key">GET</span> ${LONG}`] },
			});
			browser = await launchPlanBrowser();
		}, HOOK_TIMEOUT_MS);

		afterAll(async () => {
			await browser?.close();
			await mount?.close();
		}, HOOK_TIMEOUT_MS);

		/** The suite's tab on the served review, at one width, with its blocks painted. */
		async function open(width: number): Promise<Page> {
			const page = await openPlanTab(browser, mount.url, { width, height: 900 });
			await page.waitForSelector("#plan .bf-block", { timeout: REVIEW_PAINT_MS });
			return page;
		}

		test("folds the line at its spaces, and keeps every character of it", async () => {
			const page = await open(420);
			// A folded row is a box taller than one line: the range over the code's own text gives one
			// rect per row it occupies, which is the fold a reader sees and a font cannot fake.
			const rows = await page.$$eval("#plan .bf-block pre code", (nodes) =>
				nodes.slice(0, 2).map((node) => {
					const range = (
						globalThis as unknown as {
							document: {
								createRange(): { selectNodeContents(n: unknown): void; getClientRects(): ArrayLike<unknown> };
							};
						}
					).document.createRange();
					range.selectNodeContents(node);
					return {
						rows: Array.from(range.getClientRects()).length,
						text: (node as unknown as { textContent: string }).textContent,
					};
				}),
			);
			for (const drawn of rows) {
				expect(drawn.rows).toBeGreaterThan(1);
				expect(drawn.text).toContain(LONG);
			}
		});

		test("scrolls a run that has no space in it, rather than breaking it mid-token", async () => {
			const page = await open(1280);
			// The third fence is one unbroken run: it has nowhere to fold, so the box scrolls it.
			await outgrows(page, 2);
			expect((await panel(page, 2)).textContent).toContain(RUN);
		});
	});

	/**
	 * The narrow review itself: what the chrome costs the document, and which control answers.
	 *
	 * Every case here reads a box or a computed style, because the defects this card fixes are
	 * invisible to a class name — a list that folds and takes the filter with it, a field that is
	 * 15px, and a row that hides an action behind a menu are all still "present" in the markup.
	 *
	 * The bounds are today's measurements with room, and the comment names the number each one
	 * replaces: at 420 the open band put the plan pane at y=391 of 900 (jack's measurement on
	 * #708), and the switch and its count cost the band 38px of the 317 it now sits at.
	 */
	describe.skipIf(PLAN_CHROME === undefined)("the narrow review", () => {
		let mount: ReviewMount;
		let browser: TestBrowser;

		beforeAll(async () => {
			mount = await mountReview(REVIEW_PAGE);
			browser = await launchPlanBrowser();
		}, HOOK_TIMEOUT_MS);

		afterAll(async () => {
			await browser?.close();
			await mount?.close();
		}, HOOK_TIMEOUT_MS);

		/** The suite's tab on the served review at one width, with its blocks painted. */
		async function open(width: number): Promise<Page> {
			const page = await openPlanTab(browser, mount.url, { width, height: 900 });
			await page.waitForSelector("#plan .bf-block", { timeout: REVIEW_PAINT_MS });
			return page;
		}

		/** The facts one case reads, measured in the page rather than described by a class. */
		interface Skin {
			sectionsOpen: boolean;
			moreOpen: boolean;
			planTop: number;
			viewTop: number;
			viewInSection: boolean;
			noteInSection: boolean;
			closeTop: number;
			closeVisible: boolean;
			rowTop: number;
			rowBottom: number;
		}

		/**
		 * The page's own DOM, as these two cases read it.
		 *
		 * `page.evaluate` runs the body in the browser, where this package's `tsconfig.json` — `lib:
		 * ["ES2023"]`, no DOM — has no types for it. These name the members the bodies touch, and the
		 * one cast below is the browser boundary: the global is the page's, not a double of it.
		 */
		interface DomRect {
			top: number;
			bottom: number;
			height: number;
		}

		interface DomNode {
			/** A `<details>` element's open state. */
			open: boolean;
			getBoundingClientRect(): DomRect;
			contains(other: DomNode | null): boolean;
		}

		interface DomDocument {
			getElementById(id: string): DomNode | null;
			querySelector(selector: string): DomNode | null;
		}

		interface DomGlobals {
			document: DomDocument;
			getComputedStyle(node: DomNode): { fontSize: string };
		}

		async function skin(page: Page): Promise<Skin> {
			return page.evaluate(() => {
				const { document: doc } = globalThis as unknown as DomGlobals;
				const present = (node: DomNode | null): DomNode => {
					if (node === null) throw new Error("the page drew no node to measure");
					return node;
				};
				const box = (node: DomNode): DomRect => {
					const rect = node.getBoundingClientRect();
					return { top: Math.round(rect.top), bottom: Math.round(rect.bottom), height: Math.round(rect.height) };
				};
				const sections = doc.getElementById("review-sections");
				const view = doc.getElementById("review-view");
				const note = doc.getElementById("review-note");
				const close = doc.getElementById("cancel");
				const row = doc.querySelector(".bf-app__actions");
				const top = (node: DomNode | null): number => box(present(node)).top;
				const heightOf = (node: DomNode | null): number => box(present(node)).height;
				return {
					sectionsOpen: sections ? sections.open : false,
					moreOpen: doc.getElementById("review-more")?.open ?? false,
					planTop: top(doc.getElementById("plan")),
					viewTop: view ? top(view) : -1,
					viewInSection: view ? present(sections).contains(view) : true,
					noteInSection: note ? present(sections).contains(note) : true,
					closeTop: close ? top(close) : -1,
					closeVisible: close ? heightOf(close) > 0 : false,
					rowTop: top(row),
					rowBottom: box(present(row)).bottom,
				};
			});
		}

		test("folds the whole rail at 420 into one row, and keeps the filter's answer in it", async () => {
			const page = await open(420);
			const shape = await skin(page);
			// 391 was the open band's pane top before #732; the fold is one row now, so the document
			// starts above 250 of 900 rather than 346.
			expect(shape.sectionsOpen, "the list starts shut on a phone").toBe(false);
			expect(shape.planTop, `the document starts above 250, at ${shape.planTop}`).toBeLessThan(250);
			// #729 kept the switch outside the list because a folded list took the filter with it, and a
			// filtered plan then read as a short one. #732 reversed that on purpose — one row shut is the
			// card — so the switch is inside the fold now and the row's chips are what keep the answer:
			// the pressed view and both counts live in the summary, and `web-band.test.ts` holds them.
			expect(shape.viewInSection, "the fold owns the whole rail, the switch included").toBe(true);
			expect(shape.noteInSection, "and the count it writes").toBe(true);
		});

		test("leaves the list open at 1280, where the rail is a column", async () => {
			const page = await open(1280);
			const shape = await skin(page);
			expect(shape.sectionsOpen, "a desk keeps the outline open").toBe(true);
			// Beside, not above: the plan pane starts at the band's own top, not below it.
			expect(shape.planTop, "the document sits beside the rail").toBeLessThan(200);
		});

		test("sets a comment field at 16px, so a phone does not zoom on focus", async () => {
			const page = await open(420);
			await page.click("#plan .bf-block .bf-block__add", { timeout: REVIEW_PAINT_MS });
			await page.waitForSelector(".bf-composer textarea", { timeout: REVIEW_PAINT_MS });
			const size = await page.evaluate(() => {
				const { document: doc, getComputedStyle } = globalThis as unknown as DomGlobals;
				const area = doc.querySelector(".bf-composer textarea");
				return area ? Number.parseFloat(getComputedStyle(area).fontSize) : 0;
			});
			expect(size, "the kit inherits the 15px body size; the field names 16").toBe(16);
		});

		test("folds closing behind one control at 640, and shows it when it opens", async () => {
			const page = await open(640);
			const shut = await skin(page);
			expect(shut.moreOpen, "the row starts folded").toBe(false);
			expect(shut.closeVisible, "a folded action draws nothing").toBe(false);

			await page.click("#review-more > summary");
			const openShape = await skin(page);
			expect(openShape.moreOpen).toBe(true);
			expect(openShape.closeVisible, "the menu draws the action once opened").toBe(true);
			expect(openShape.closeTop, "the menu covers the document rather than the header's height").toBeGreaterThanOrEqual(
				shut.rowTop,
			);
		});

		test("keeps the close action in the row at 1280", async () => {
			const page = await open(1280);
			const shape = await skin(page);
			expect(shape.moreOpen, "the wide row is not a menu").toBe(true);
			expect(shape.closeVisible, "the action is drawn without opening anything").toBe(true);
			expect(shape.closeTop, "and it sits in the control row").toBeGreaterThanOrEqual(shape.rowTop);
			expect(shape.closeTop).toBeLessThan(shape.rowBottom);
		});

		test("keeps the band's row and the notes head when the plan is long", async () => {
			// A flex basis is a content height, and the pane's is the document's: with all three rows
			// flexible, shrink (weighted by basis) charged the 4,600px pane ~99% of the deficit and took the
			// band to 7px and the notes column to 8px on a 390 phone — its head's only door (`+ note`) left
			// outside its own box, and the list at 0 (#1673). The pane is the only flexible row now, so the
			// band keeps its summary and the column its head and cards however long the plan is.
			const notes = [reviewNote(1, "one"), reviewNote(3, "two"), reviewNote(4, "three")];
			const tall = await mountReview({
				...REVIEW_PAGE,
				blocks: Array.from({ length: 60 }, (_, index) => ({
					start: index,
					end: index,
					...(index === 0
						? { kind: "heading" as const, level: 1, text: "Part one", lines: [] }
						: { kind: "paragraph" as const, lines: [`Line ${index + 1} of a plan long enough to scroll.`] }),
					section: "context",
				})),
				outline: [{ id: "s-0", line: 0, level: 1, text: "Part one" }],
				notes,
			});
			const short = await mountReview({ ...REVIEW_PAGE, notes });
			try {
				const long = await reviewRowsAt(browser, tall.url, 390);
				const control = await reviewRowsAt(browser, short.url, 390);

				expect(long.band, `the band keeps its summary row, at ${long.band}`).toBeGreaterThanOrEqual(40);
				expect(long.aside, `the column holds a head row and a card, at ${long.aside}`).toBeGreaterThanOrEqual(120);
				expect(long.list, `the list is a box with a card in it, at ${long.list}`).toBeGreaterThan(75);
				expect(long.cardVisible, "the first card is inside the list the reader sees").toBe(true);
				expect(long.doorInside, "`+ note` is inside the column it belongs to").toBe(true);

				// The same page with a short plan is what the six-note case already promised: the column takes
				// the height its cards need, and the band its row.
				expect(control.band, `a short plan's band is unchanged, at ${control.band}`).toBeGreaterThanOrEqual(40);
				expect(control.aside, `a short plan's column is unchanged, at ${control.aside}`).toBeGreaterThanOrEqual(200);
				expect(control.doorInside).toBe(true);
			} finally {
				await tall.close();
				await short.close();
			}
		});
	});
}

{
	/**
	 * Where a thing sits and how much room it gets: the header's second row, and the document's rows.
	 *
	 * The header's left half was empty — the rail is the document's map, the actions are the page's verbs,
	 * and "where am I" had no home. These cases hold the claims that make the marker safe to add (it
	 * agrees with the rail because one pass writes both, and it is a fact rather than a control, so it
	 * clips at a phone's width instead of pushing the page's own verbs onto another line) and, below it,
	 * the one measure the document states: a row's proof is its own text's width up to a 42% cap, and the
	 * band above the body starts on the same edge as the paragraphs under it.
	 */

	let browser: TestBrowser;

	beforeAll(async () => {
		browser = await launchPlanBrowser();
	}, HOOK_TIMEOUT_MS);
	afterAll(async () => {
		await browser?.close();
	}, HOOK_TIMEOUT_MS);

	/** The band's and a paragraph's text edges, the first block's own box, and the pane, as drawn now. */
	const EDGES = `(function () {
	function box(selector) {
		var node = document.querySelector(selector);
		var r = node.getBoundingClientRect();
		return { x: Math.round(r.left), w: Math.round(r.width) };
	}
	return { band: box(".bf-promise__row"), prose: box("#plan .bf-block p"), block: box("#plan .bf-block"), pane: box(".bf-app__main") };
})()`;

	describe.skipIf(PLAN_CHROME === undefined)("the header's second row", () => {
		test("names the section the reading line is in, and clips at the row rather than at a cap", async () => {
			const local = await mountReview(REVIEW_PAGE);
			const page = await browser.newPage({ viewport: { width: 360, height: 720 }, reducedMotion: "reduce" });
			try {
				await page.goto(local.url, { waitUntil: "load" });
				await page.waitForSelector("#plan .bf-block", { timeout: REVIEW_PAINT_MS });
				// Reading to the end puts a section under the line; the pass is one frame per scroll.
				await page.evaluate('document.getElementById("plan").scrollTop = 4000');
				await page.waitForFunction('document.getElementById("reading-section").textContent !== ""');
				const state = await page.evaluate(`(function () {
				var current = document.querySelector("#outline-list a[aria-current='true']");
				var label = document.getElementById("reading-section");
				var style = window.getComputedStyle(label);
				var action = document.querySelector(".bf-app__actions .bf-btn");
				var labelBox = label.getBoundingClientRect();
				var actionBox = action ? action.getBoundingClientRect() : null;
				var group = document.querySelector(".review-where").getBoundingClientRect();
				return {
					label: label.textContent,
					title: current ? current.getAttribute("data-title") : "",
					maxWidth: style.maxWidth,
					nowrap: style.whiteSpace,
					ellipsis: style.textOverflow,
					actionVisible: actionBox ? actionBox.width > 0 : false,
					insideTheRow: Math.round(labelBox.right) <= Math.round(group.right) + 1
				};
			})()`);
				// The two agree because one pass writes both. No cap: the line takes the row it is in, and
				// clips at that row's edge rather than at a fixed 24ch with space beside it (#1679).
				const drawn = state as { label: string; title: string };
				expect(drawn.label).toBe(`\u00a7 ${drawn.title}`);
				expect(state).toEqual({
					label: expect.any(String),
					title: expect.any(String),
					maxWidth: "none",
					nowrap: "nowrap",
					ellipsis: "ellipsis",
					actionVisible: true,
					insideTheRow: true,
				});
			} finally {
				await page.close();
				await local.close();
			}
		});

		test("lets a long section name use the row instead of a 24ch cap", async () => {
			// The defect the cap caused: "§ Cache the price tabl…" in a row with ~600px empty beside it.
			// The length here is what a real heading can be, and the width is measured, not inferred.
			const long = "Cache the price table between runs, and keep the footer's rates honest";
			const local = await mountReview({
				...REVIEW_PAGE,
				outline: [REVIEW_PAGE.outline[0], { ...REVIEW_PAGE.outline[1], text: long }],
			});
			const page = await browser.newPage({ viewport: { width: 1280, height: 900 }, reducedMotion: "reduce" });
			try {
				await page.goto(local.url, { waitUntil: "load" });
				await page.waitForSelector("#plan .bf-block", { timeout: REVIEW_PAINT_MS });
				await page.waitForFunction('document.getElementById("reading-section").textContent !== ""');
				const width = await page.evaluate('document.getElementById("reading-section").getBoundingClientRect().width');
				expect(Number(width), "the line is wider than the cap it used to wear").toBeGreaterThan(173);
			} finally {
				await page.close();
				await local.close();
			}
		});
	});

	describe.skipIf(PLAN_CHROME === undefined)("the document's rows", () => {
		test("sizes a row's proof to its proof, and keeps the band on the document's measure", async () => {
			// The rule first: the proof's track is its own text's width up to a 42% cap, while the two rows
			// that are not a claim beside a proof — a mark's column, and the phone's single column stated
			// later so it wins — keep their shapes.
			expect(REVIEW_CSS).toContain("grid-template-columns:minmax(0,1fr) fit-content(42%)");
			expect(REVIEW_CSS).toContain('[data-primitive="by-mark"]{grid-template-columns:1.2em minmax(0,1fr)');
			expect(REVIEW_CSS).toContain(".bf-row{grid-template-columns:minmax(0,1fr);row-gap:2px}");
			// Two rows, both a claim beside its proof. The verdict "judged" used to hold 42% of the row at
			// 1440, so the claim beside it wrapped at 414px; a long proof caps and wraps in its own column
			// instead of pushing the claim off the row (#1677). The band's 776px was its border box against a
			// paragraph's 734px content box — both texts start at the same edge — so the equality is the other
			// half: the document states one measure, and nothing would notice if the band stopped sharing it.
			const local = await mountReview({
				...REVIEW_PAGE,
				promise: [{ kind: "outcome", text: "Rate limiting keeps the API usable under load." }],
				blocks: [
					...REVIEW_PAGE.blocks,
					{
						start: 5,
						end: 5,
						kind: "paragraph",
						lines: ["A cold start with a warm cache spends no network call. | judged"],
						section: "context",
						primitive: "claim-rows",
						rowCells: ["A cold start with a warm cache spends no network call.", "judged"],
					},
					{
						start: 6,
						end: 6,
						kind: "paragraph",
						lines: ["The footer's rates stay honest. | the whole table of rates re-read on every start"],
						section: "context",
						primitive: "claim-rows",
						rowCells: [
							"The footer's rates stay honest.",
							"the whole table of rates re-read on every start, at every offset",
						],
					},
				],
			});
			const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });
			try {
				await page.goto(local.url, { waitUntil: "load" });
				await page.waitForSelector("#plan .bf-row", { timeout: REVIEW_PAINT_MS });
				const measured = (await page.evaluate(`(function () {
				var rows = document.querySelectorAll("#plan .bf-row");
				var box = function (node) {
					var r = node.getBoundingClientRect();
					return { x: Math.round(r.left), w: Math.round(r.width), h: Math.round(r.height) };
				};
				var cells = function (row) {
					return Array.prototype.map.call(row.children, box);
				};
				return {
					row: box(rows[0]),
					short: cells(rows[0]),
					long: cells(rows[1]),
					prose: box(document.querySelector("#plan .bf-block p")),
					band: box(document.querySelector(".bf-promise__row"))
				};
			})()`)) as Record<"row" | "prose" | "band", { x: number; w: number; h: number }> & {
					short: { x: number; w: number; h: number }[];
					long: { x: number; w: number; h: number }[];
				};
				const [claim, verdict] = measured.short as [
					{ x: number; w: number; h: number },
					{ x: number; w: number; h: number },
				];
				const [longClaim, longProof] = measured.long as [
					{ x: number; w: number; h: number },
					{ x: number; w: number; h: number },
				];
				// The proof is its word's width, not a fixed share: "judged" held 308px before.
				expect(verdict.w, "the verdict is as wide as the word").toBeLessThan(150);
				// So the claim keeps the row: it wrapped at 414px with the fixed track.
				expect(claim.w, "the claim takes the row the proof left").toBeGreaterThan(500);
				// A proof past the cap wraps inside its own column rather than pushing the claim.
				expect(longProof.w, "the long proof caps at 42% of the row").toBeLessThanOrEqual(
					Math.round(measured.row.w * 0.42) + 1,
				);
				expect(longProof.h, "and wraps to a second line inside it").toBeGreaterThan(verdict.h);
				expect(longClaim.w, "while the claim still holds its own width").toBeGreaterThan(300);
				// The band and the prose are one measure: same text edge, same width. A paragraph's box is a
				// content box and the band's row sits inside its own padding, so comparing boxes is wrong by the
				// gutter; comparing text edges is the claim the page actually makes.
				expect(measured.band.x, "the band's text starts on the document's edge").toBe(measured.prose.x);
				expect(Math.abs(measured.band.w - measured.prose.w), "and runs the same width").toBeLessThanOrEqual(1);
			} finally {
				await page.close();
				await local.close();
			}
		});

		test("keeps the band and the prose on one measure once the window outgrows it", async () => {
			// The 1440 case above passes because the pane there is narrower than the measure: at 1920 the pane
			// is 1368, the band caps at 1012 and travels in, and the body kept filling, so the band's text sat
			// 178px right of the paragraph's. One rule — the block's own cap — puts all three back on one edge.
			const local = await mountReview({
				...REVIEW_PAGE,
				promise: [{ kind: "outcome", text: "Rate limiting keeps the API usable under load." }],
			});
			const page = await browser.newPage({ viewport: { width: 1920, height: 1000 }, reducedMotion: "reduce" });
			try {
				await page.goto(local.url, { waitUntil: "load" });
				await page.waitForSelector("#plan .bf-block p", { timeout: REVIEW_PAINT_MS });
				const measured = (await page.evaluate(EDGES)) as Record<
					"band" | "prose" | "block" | "pane",
					{ x: number; w: number }
				>;
				expect(measured.band.x, "the band's text starts on the paragraph's edge").toBe(measured.prose.x);
				expect(Math.abs(measured.band.w - measured.prose.w), "and runs the same width").toBeLessThanOrEqual(1);
				// The cap is what makes that true: the pane is wider than the measure, and the block is not.
				expect(measured.pane.w, "the pane is wider than the measure").toBeGreaterThan(1200);
				expect(measured.block.w, "the block is the measure, not the pane").toBeLessThanOrEqual(1013);
				expect(measured.block.w, "and still a document's width").toBeGreaterThan(900);
			} finally {
				await page.close();
				await local.close();
			}
		});

		test("draws a Verification claim's task box and reads its proof muted", async () => {
			// The box travels as a field; a claim row strips the kit card-row's leak, draws a 13px md-check
			// first in a mark column, and its proof's code takes the muted ink.
			const local = await mountReview({
				...REVIEW_PAGE,
				blocks: [
					...REVIEW_PAGE.blocks,
					{
						start: 5,
						end: 5,
						kind: "paragraph",
						lines: ["- [ ] It holds — run: `bun test`"],
						section: "verification",
						primitive: "claim-rows",
						rowCells: ["It holds", "`bun test`"],
						check: "unchecked",
					},
					{
						start: 6,
						end: 6,
						kind: "paragraph",
						lines: ["- [x] It ran — judged"],
						section: "verification",
						primitive: "claim-rows",
						rowCells: ["It ran", "judged"],
						check: "checked",
					},
				],
			});
			const page = await browser.newPage({ viewport: { width: 1280, height: 900 }, reducedMotion: "reduce" });
			try {
				await page.goto(local.url, { waitUntil: "load" });
				await page.waitForSelector("#plan .bf-row .md-check", { timeout: REVIEW_PAINT_MS });
				const drawn = (await page.evaluate(`(function () {
				var rows = document.querySelectorAll("#plan .bf-row");
				var open = rows[0];
				var done = rows[1];
				var box = open.querySelector(".md-check");
				var proof = open.querySelector(".bf-row__cell--proof");
				var style = getComputedStyle(open);
				return {
					checkFirst: open.firstElementChild === box,
					type: box.type,
					disabled: box.disabled,
					checked: box.checked,
					doneChecked: done.querySelector(".md-check").checked,
					boxWidth: Math.round(box.getBoundingClientRect().width),
					height: Math.round(open.getBoundingClientRect().height),
					padding: style.paddingTop + " " + style.paddingBottom,
					borderBottom: style.borderBottomWidth,
					cursor: style.cursor,
					proofColor: getComputedStyle(proof).color,
					codeColor: getComputedStyle(proof.querySelector("code")).color
				};
			})()`)) as {
					checkFirst: boolean;
					type: string;
					disabled: boolean;
					checked: boolean;
					doneChecked: boolean;
					boxWidth: number;
					height: number;
					padding: string;
					borderBottom: string;
					cursor: string;
					proofColor: string;
					codeColor: string;
				};
				expect(drawn.checkFirst, "the box leads the row").toBe(true);
				expect(drawn.type).toBe("checkbox");
				expect(drawn.disabled).toBe(true);
				expect(drawn.checked).toBe(false);
				expect(drawn.doneChecked).toBe(true);
				expect(drawn.boxWidth).toBe(13);
				expect(drawn.height, "the row is flush, not 42px tall").toBeLessThan(36);
				expect(drawn.padding).toBe("0px 0px");
				expect(drawn.borderBottom).toBe("0px");
				expect(drawn.cursor).toBe("default");
				expect(drawn.codeColor, "proof code reads muted").toBe(drawn.proofColor);
			} finally {
				await page.close();
				await local.close();
			}
		});

		test("prints the band on the document's edge, where the body prints", async () => {
			// On paper the blocks zero their gutter and the threads zero theirs; the band kept the screen's
			// 34px rail, so a printed promise sat right of the body it belongs to. The same rule read through
			// the print block, and no second one.
			const local = await mountReview({
				...REVIEW_PAGE,
				promise: [{ kind: "outcome", text: "Rate limiting keeps the API usable under load." }],
			});
			const page = await browser.newPage({ viewport: { width: 1280, height: 900 }, reducedMotion: "reduce" });
			try {
				await page.goto(local.url, { waitUntil: "load" });
				await page.waitForSelector("#plan .bf-block p", { timeout: REVIEW_PAINT_MS });
				await page.emulateMedia({ media: "print" });
				const printed = (await page.evaluate(EDGES)) as Record<"band" | "prose", { x: number; w: number }>;
				expect(printed.band.x, "the band prints on the paragraph's edge").toBe(printed.prose.x);
			} finally {
				await page.emulateMedia({ media: null });
				await page.close();
				await local.close();
			}
		});
	});
}

{
	/**
	 * `## Files` read as an index: the island's order and the heads the page draws.
	 *
	 * The section's rows are a set — a plan writes them in whatever order the model reached for, and this
	 * repository's own plans interleave the marks — so the island orders them by mark and names each group.
	 * The one thing a grouping must not do is move a row's *identity*: a comment on a path is stored against
	 * the block's source line, so every case here also checks that a row still starts where the file wrote it.
	 *
	 * The browser case is the drawing, not the data: it reads the head the shipped page made and the block it
	 * hangs in, which is what makes a filtered view hide both together.
	 */

	/** A plan whose file rows are written interleaved, which is how this store's own plans write them. */
	const INTERLEAVED = [
		"# Curate the fixtures",
		"",
		"## Files",
		"",
		"- + `packages/pi-bytefly/lib/record/board/card.ts`",
		"- ~ `packages/pi-bytefly/lib/record/board/query.ts`",
		"- − `packages/pi-bytefly/lib/record/board/pile.ts`",
		"- + `packages/pi-bytefly/lib/record/board/sign.ts`",
		"- ~ `packages/pi-bytefly/lib/record/board/mark.ts`",
		"",
		"## Notes",
		"",
		"Prose after the section.",
		"",
	].join("\n");

	/** The island for one plan, as the router builds it for an owner. */
	function built(content: string) {
		return reviewPageData({
			// The mount the page is served under, so the browser case loads its own script and kit.
			base: REVIEW_MOUNT_BASE,
			path: "~/.pi/agent/plans/probe/curate.md",
			content,
			caller: { role: "owner" },
			token: "tok",
			canApprove: true,
		});
	}

	describe.skipIf(PLAN_CHROME === undefined)("the head the page draws", () => {
		let browser: Awaited<ReturnType<typeof launchPlanBrowser>>;
		let mount: Awaited<ReturnType<typeof mountReview>>;

		beforeAll(async () => {
			browser = await launchPlanBrowser();
			mount = await mountReview(built(INTERLEAVED));
		}, HOOK_TIMEOUT_MS);

		afterAll(async () => {
			await browser?.close();
			await mount?.close();
		}, HOOK_TIMEOUT_MS);

		test("hangs inside the row it opens, with the island's count", async () => {
			{
				const page = await openPlanTab(browser, mount.url, { width: 1280, height: 900 });
				const drawn = await page.evaluate(() => {
					const doc = globalThis as unknown as {
						document: {
							querySelectorAll(selector: string): { length: number } & Record<number, Shape | undefined>;
						};
					};
					interface Shape {
						textContent: string | null;
						parentElement: { className: string; getAttribute(name: string): string | null } | null;
					}
					const heads = doc.document.querySelectorAll(".bf-filegroup");
					const out: Array<{ text: string; parent: string; line: string | null }> = [];
					for (let index = 0; index < heads.length; index += 1) {
						const head = heads[index];
						if (head === undefined) continue;
						out.push({
							text: (head.textContent ?? "").trim(),
							parent: head.parentElement?.className ?? "",
							line: head.parentElement?.getAttribute("data-line") ?? null,
						});
					}
					return out;
				});

				expect(drawn.map((head) => head.text)).toEqual(["added2", "changed2", "removed1"]);
				// A child of the row's own block, not a block beside it: a view that hides the row hides the head.
				for (const head of drawn) expect(head.parent).toContain("bf-block");
				// The first head names the group on the row the plan wrote first for that mark.
				expect(drawn[0]?.line).toBe("4");
				await page.close();
			}
		});
	});
}
