/**
 * The board chrome, the window's address, the dialog's head, the lane head and the lane's foot.
 *
 * Ported from the retired view suites `chrome.test.ts`, `tabs.test.ts`, `header-behaviour.test.ts`,
 * `lane-heads.test.ts` and `foot.test.ts`: only their browser cases live here; the Chrome-free
 * markup and CSS cases stay in their own suites.
 */

import { afterAll, afterEach, beforeAll, beforeEach, describe, test } from "bun:test";
import { UNTOUCHED_MS } from "@gavin-hu/pi-bytefly-team/extensions/team/board/round.ts";
import { type Browser, expect, type Page } from "@playwright/test";
import { NOW, openTeamBoard, serveTeamBoard, type TeamBoardSession } from "../../fixtures/board.ts";
import { LEAD, seedWorkingBoard, untouchedExecution } from "../../fixtures/board-fixture.ts";
import { findChrome, launchChrome } from "../../fixtures/chrome.ts";
import { drawn, typeFilter } from "../../fixtures/dom.ts";
import { HOOK_TIMEOUT_MS } from "../../playwright.config.ts";

const chrome = findChrome();

/** A long paint budget, kept for the browser-geometry waits the old suites held. */
const PAINT_MS = 10_000;

/** The `view` the address carries, which is what a reader copies and sends. */
function addressed(page: Page): string | null {
	return new URL(page.url()).searchParams.get("view");
}

/** One box read in the page, for the geometry cases. */
interface Box {
	x: number;
	y: number;
	width: number;
	height: number;
}

async function boxOf(page: Page, selector: string): Promise<Box> {
	return page.locator(selector).evaluate((node) => {
		const rect = (
			node as unknown as {
				getBoundingClientRect(): { x: number; y: number; width: number; height: number };
			}
		).getBoundingClientRect();
		return { x: rect.x, y: rect.y, width: rect.width, height: rect.height };
	});
}

/** The wider-meta override for the dialog head's own wide-font case. */
const WIDER_META =
	"#card-dialog-id,#card-dialog-kind,#card-dialog-owner,#card-dialog-priority,#card-dialog-state{font-size:1.6em}";

/** One box in the dialog-head measurement. */
interface HeadBox {
	clientWidth: number;
	scrollWidth: number;
	left: number;
	right: number;
}

/** The title's box and the panel's corner, read in the page. */
const BOXES = (): { title: HeadBox; close: HeadBox; panel: HeadBox; head: HeadBox; content: number } => {
	const doc = globalThis as unknown as {
		document: {
			querySelector(selector: string): {
				clientWidth: number;
				scrollWidth: number;
				getBoundingClientRect(): { left: number; right: number };
			} | null;
		};
		getComputedStyle(node: {
			clientWidth: number;
			scrollWidth: number;
			getBoundingClientRect(): { left: number; right: number };
		}): { paddingLeft: string; paddingRight: string };
	};
	const nodeOf = (selector: string) => {
		const node = doc.document.querySelector(selector);
		if (node === null) throw new Error(`no ${selector} to measure`);
		return node;
	};
	const box = (selector: string): HeadBox => {
		const node = nodeOf(selector);
		const rect = node.getBoundingClientRect();
		return { clientWidth: node.clientWidth, scrollWidth: node.scrollWidth, left: rect.left, right: rect.right };
	};
	const head = nodeOf(".board-dialog__head");
	const style = doc.getComputedStyle(head);
	return {
		title: box("#card-dialog-title"),
		close: box("#card-dialog-close"),
		panel: box(".board-dialog__panel"),
		head: box(".board-dialog__head"),
		content: head.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight),
	};
};

/** How many extra cards the tall lane holds — enough to stand well past the window's height. */
const TALL_LANE = 20;

/** What the lane-head case measures, and the pane's own scroll. */
interface Boxed {
	querySelector(selector: string): Boxed | null;
	getAttribute(name: string): string | null;
	getBoundingClientRect(): { top: number; height: number };
	scrollTop: number;
	scrollHeight: number;
	clientHeight: number;
}

interface Lanes {
	paneTop: number;
	scrolled: number;
	scrollable: number;
	lanes: Array<{ lane: string; height: number; headTop: number; listOverflow: number }>;
	headFill: string;
}

/** The board as the page draws it, after scrolling the pane to `fraction` of its end. */
async function readLanes(page: Page, fraction: number): Promise<Lanes> {
	return page.evaluate((part) => {
		const dom = globalThis as unknown as {
			document: {
				querySelector(selector: string): Boxed | null;
				querySelectorAll(selector: string): ArrayLike<Boxed>;
			};
			getComputedStyle(node: Boxed): { backgroundColor: string; overflowY: string };
		};
		const pane = dom.document.querySelector(".bf-app__main");
		if (pane === null) throw new Error("no pane");
		pane.scrollTop = Math.round((pane.scrollHeight - pane.clientHeight) * part);
		const lanes = Array.from(dom.document.querySelectorAll(".bf-lane.board-lane")).map((lane) => {
			const head = lane.querySelector(".bf-lane__head");
			const list = lane.querySelector(".bf-lane__list");
			return {
				lane: lane.getAttribute("data-lane") ?? "",
				height: Math.round(lane.getBoundingClientRect().height),
				headTop: Math.round((head?.getBoundingClientRect().top ?? 0) * 100) / 100,
				listOverflow: list === null ? 0 : list.scrollHeight - list.clientHeight,
			};
		});
		const head = dom.document.querySelector(".bf-lane.board-lane .bf-lane__head");
		return {
			paneTop: Math.round(pane.getBoundingClientRect().top),
			scrolled: Math.round(pane.scrollTop),
			scrollable: Math.round(pane.scrollHeight - pane.clientHeight),
			lanes,
			headFill: head === null ? "" : dom.getComputedStyle(head).backgroundColor,
		};
	}, fraction);
}

describe.skipIf(chrome === undefined)("the board chrome — chrome, tabs, header-behaviour, lane-heads and foot", () => {
	let browser: Browser;
	let session: TeamBoardSession;

	beforeAll(async () => {
		browser = await launchChrome(chrome ?? "");
	}, HOOK_TIMEOUT_MS);

	afterAll(async () => {
		await browser?.close();
	}, HOOK_TIMEOUT_MS);

	describe("a dropped stream", () => {
		const display = {
			repo: "my-pi-agent",
			root: "/Users/someone/my-pi-agent",
			where: "~/.pi/agent/board/document",
		};

		beforeEach(async () => {
			session = await openTeamBoard(browser, { display });
		}, HOOK_TIMEOUT_MS);

		afterEach(async () => {
			await session?.close();
		}, HOOK_TIMEOUT_MS);

		test("offers the one action it leaves, and names the state", async () => {
			const served = await serveTeamBoard({
				store: session.store,
				now: session.now,
				retryMs: 50,
				display,
			});
			try {
				const board = await session.tab(served.url);
				// A stream that is arriving offers no reload: the page it drew is still true.
				await expect(board.status()).toContainText("live");
				await expect(board.reloadHint()).toBeHidden();
				await expect(board.status()).toHaveClass(/bf-tone--success/);

				await served.close();
				// A stream that did not come back is where the page stops being true: the chip ends
				// at `offline` in the danger tone and the reload appears beside it.
				await expect(board.reloadHint()).toBeVisible({ timeout: PAINT_MS });
				await expect(board.status()).toContainText("offline");
				await expect(board.status()).toHaveClass(/bf-tone--danger/);
				await expect(board.reloadHint()).toHaveText("⟳reload");
				await expect(board.reloadHint()).toHaveAttribute("title", "Run /board again if this does not clear");
			} finally {
				await served.close();
			}
		});
	});

	describe("the meter's tab", () => {
		const display = {
			repo: "my-pi-agent",
			root: "/Users/someone/my-pi-agent",
			where: "~/.pi/agent/board/document",
		};

		beforeEach(async () => {
			session = await openTeamBoard(browser, { display });
		}, HOOK_TIMEOUT_MS);

		afterEach(async () => {
			await session?.close();
		}, HOOK_TIMEOUT_MS);

		test("is shown on the works and absent on the mails desk", async () => {
			const board = session.page;
			await expect(board.progress()).toBeVisible();
			const max = Number(await board.progress().getAttribute("aria-valuemax"));
			expect(max, "the fixture's board is large enough for the meter to draw").toBeGreaterThanOrEqual(3);
			await board.switchView("mails");
			await expect(board.progress()).toBeHidden();
			await board.switchView("works");
			await expect(board.progress()).toBeVisible();
		});
	});

	describe("the window's address", () => {
		const display = {
			repo: "my-pi-agent",
			root: "/Users/someone/my-pi-agent",
			where: "~/.pi/agent/repos/abc123/team",
		};

		beforeEach(async () => {
			session = await openTeamBoard(browser, { display });
		}, HOOK_TIMEOUT_MS);

		afterEach(async () => {
			await session?.close();
		}, HOOK_TIMEOUT_MS);

		test("opens the Mails tab a ?view=mail link names, and writes the tab's own name back", async () => {
			const board = await session.tab(`${session.url}&view=mail`);
			// The panel, the strip and the document: the three places a tab is written down.
			await expect(board.viewPanel("mails")).toBeVisible();
			await expect(board.viewPanel("works")).toBeHidden();
			await expect(board.viewTab("mails")).toHaveAttribute("aria-selected", "true");
			// `mail` was the tab's address before #1689; the tab it names is `mails`, and the client
			// says so in the address a reader copies rather than leaving the old word behind.
			expect(addressed(board.page)).toBe("mails");
		});

		test("opens the works with the roster sheet over it for a ?view=roster link", async () => {
			const board = await session.tab(`${session.url}&view=roster`);
			await expect(board.viewPanel("works")).toBeVisible();
			await expect(board.viewPanel("mails")).toBeHidden();
			await expect(board.viewTab("works")).toHaveAttribute("aria-selected", "true");
			expect(addressed(board.page)).toBe("works");
			await expect(
				board.page.locator("#board-roster-sheet:not([hidden]) #board-fleet .board-agent").first(),
			).toBeVisible();
			// The sheet's count and the line that opens it are one fact: this seeded board holds
			// cards but has nobody on the bus, so the line says so and the sheet prints no count.
			await expect(board.page.locator("#board-presence")).toHaveText("nobody here");
			await expect(board.page.locator("#board-roster-count")).toHaveText(/^\s*$/);
		});

		test("opens the works a ?view=cards link named, and rewrites the address to the tab's own name", async () => {
			const board = await session.tab(`${session.url}&view=cards`);
			await expect(board.viewPanel("works")).toBeVisible();
			await expect(board.viewPanel("mails")).toBeHidden();
			await expect(board.viewTab("works")).toHaveAttribute("aria-selected", "true");
			expect(addressed(board.page)).toBe("works");
		});

		test("answers an address naming no tab with the works", async () => {
			const board = await session.tab(`${session.url}&view=elsewhere`);
			await expect(board.viewPanel("works")).toBeVisible();
			await expect(board.viewPanel("mails")).toBeHidden();
			await expect(board.viewTab("works")).toHaveAttribute("aria-selected", "true");
			expect(addressed(board.page)).toBe("works");
		});

		test("writes the tab a reader switches to into the address, so the link they copy opens it", async () => {
			const board = session.page;
			// A bare address is written down as the tab it opened, which is the same rule from the
			// other side: the page always says which of its two tabs a reader is looking at.
			expect(addressed(board.page)).toBe("works");
			await board.switchView("mails");
			await expect(board.viewPanel("mails")).toBeVisible();
			expect(addressed(board.page)).toBe("mails");
		});

		test("draws the Mails desk as two columns, and the reading one wider", async () => {
			const board = session.page;
			await board.switchView("mails");
			await expect(board.page.locator("#board-view-panel-mails:not([hidden]) #board-desk-list")).toBeVisible();
			const box = await board.page.evaluate(() => {
				const document = (
					globalThis as unknown as {
						document: {
							querySelector(selector: string): {
								getBoundingClientRect(): { left: number; right: number; width: number };
							} | null;
						};
					}
				).document;
				const of = (selector: string): { left: number; right: number; width: number } => {
					const node = document.querySelector(selector);
					if (node === null) throw new Error(`no ${selector} to measure`);
					const rect = node.getBoundingClientRect();
					return { left: rect.left, right: rect.right, width: rect.width };
				};
				return {
					desk: of("#board-desk"),
					list: of("#board-desk-list"),
					read: of("#board-desk-read"),
				};
			});
			// The list opens at the desk's own edge, the pane takes the rest, and the pane is the wider.
			expect(Math.abs(box.list.left - box.desk.left)).toBeLessThan(1);
			expect(box.list.right).toBeLessThanOrEqual(box.read.left + 1);
			expect(box.read.right).toBeLessThanOrEqual(box.desk.right + 1);
			expect(box.read.width).toBeGreaterThan(box.list.width);
			// The card filter is the page's one filter, and the desk's cards narrow from it: the
			// control is drawn on the mails tab too.
			await expect(board.quickOpen()).toBeVisible();
		});
	});

	describe("the card dialog's head", () => {
		const display = {
			repo: "my-pi-agent",
			root: "/Users/someone/my-pi-agent",
			where: "~/.pi/agent/board/head",
		};

		beforeEach(async () => {
			session = await openTeamBoard(browser, { display });
		}, HOOK_TIMEOUT_MS);

		afterEach(async () => {
			await session?.close();
		}, HOOK_TIMEOUT_MS);

		test("gives the title the row, and keeps the close inside the panel at both widths", async () => {
			const board = session.page;
			const page = board.page;
			await page.click("#lane-execute .bf-row__title");
			await expect(board.dialog()).toBeVisible();

			// At 1280 the title's box is most of the head's row.
			const wide = await page.evaluate(BOXES);
			expect(wide.title.clientWidth * 2).toBeGreaterThanOrEqual(wide.content);
			expect(wide.title.scrollWidth).toBeLessThanOrEqual(wide.title.clientWidth);
			expect(wide.close.right).toBeLessThanOrEqual(wide.panel.right);
			expect(wide.close.left).toBeGreaterThanOrEqual(wide.panel.left);

			// At 620 the meta has to wrap under the title; the title still may not clip, and the
			// pinned close still belongs to the panel.
			await page.setViewportSize({ width: 620, height: 900 });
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
			const board = session.page;
			const page = board.page;
			await page.addStyleTag({ content: WIDER_META });
			await page.click("#lane-execute .bf-row__title");
			await expect(board.dialog()).toBeVisible();
			const wide = await page.evaluate(BOXES);
			expect(wide.title.clientWidth * 2).toBeGreaterThanOrEqual(wide.content);
			expect(wide.title.scrollWidth).toBeLessThanOrEqual(wide.title.clientWidth);
			expect(wide.head.scrollWidth).toBeLessThanOrEqual(wide.head.clientWidth);
		});

		test("puts the page's navigation at the toolbar's start and its one action at the end", async () => {
			const page = session.page.page;
			await expect(page.locator(".board-bar .bf-app__group").first()).toBeVisible();
			const row = await boxOf(page, ".board-bar");
			const strip = await boxOf(page, "#board-view");
			const filter = await boxOf(page, "#board-quick-open");
			// The tab strip opens the row; the quick open closes it, near the row's own edge.
			expect(strip.x).toBeLessThan(row.x + 40);
			expect(filter.x + filter.width).toBeGreaterThan(row.x + row.width - 40);
			// And the two are told apart: navigation on the left, the page's one action on the right.
			expect(filter.x).toBeGreaterThan(strip.x + strip.width + 100);
		});

		test("gives every control in the header its 24px target", async () => {
			const page = session.page.page;
			await expect(page.locator(".board-bar .bf-app__group").first()).toBeVisible();
			for (const control of [
				"#board-view-works",
				"#board-view-mails",
				"#board-presence",
				"#board-quick-open",
				"#keys-open",
				"#theme-toggle",
			]) {
				const box = await boxOf(page, control);
				expect(Math.round(box.height), control).toBeGreaterThanOrEqual(24);
			}
		});

		test("keeps the quick open and its × on one line at 320", async () => {
			const board = session.page;
			const page = board.page;
			await page.setViewportSize({ width: 320, height: 720 });
			await typeFilter(page, "invoice");
			await expect(board.filterClear()).toBeVisible();
			await drawn(page);
			const field = await boxOf(page, "#board-quick-open");
			const clear = await boxOf(page, "#board-filter-clear");
			// One line, by the boxes: their tops are within a box of each other, and the × starts
			// where the field ends rather than under it.
			expect(Math.abs(field.y - clear.y)).toBeLessThan(Math.min(field.height, clear.height));
			expect(clear.x).toBeGreaterThanOrEqual(field.x + field.width);
		});

		test("reports the key sheet's state on the button that opens it", async () => {
			const board = session.page;
			await expect(board.keysOpen()).toHaveAttribute("aria-expanded", "false");
			await board.keysOpen().click();
			await expect(board.page.locator("#keys-dialog")).toBeVisible();
			await expect(board.keysOpen()).toHaveAttribute("aria-expanded", "true");
			await board.page.keyboard.press("Escape");
			await expect(board.keysOpen()).toHaveAttribute("aria-expanded", "false");
		});
	});

	describe("the lane head on the served page", () => {
		const display = {
			repo: "my-pi-agent",
			root: "/Users/someone/my-pi-agent",
			where: "~/.pi/agent/board/lane-heads",
		};

		beforeEach(async () => {
			session = await openTeamBoard(browser, {
				display,
				now: () => NOW,
				seed: async (store, at) => {
					await seedWorkingBoard(store, at);
					// One lane far taller than the window, which is the board this rule is for: a
					// lane holding two cards says nothing about a head that has to travel.
					for (let index = 1; index <= TALL_LANE; index++) {
						await store.create(
							{ title: `Pooled change ${index}`, paths: ["extensions/board/view/styles.ts"] },
							LEAD,
							at - index * 60_000,
						);
					}
				},
			});
		}, HOOK_TIMEOUT_MS);

		afterEach(async () => {
			await session?.close();
		}, HOOK_TIMEOUT_MS);

		test("rides the pane's edge while a long lane scrolls past it", async () => {
			const page = session.page.page;
			const top = await readLanes(page, 0);
			// The fixture has to be the board this case is about, or it proves nothing.
			expect(top.scrollable).toBeGreaterThan(500);
			const tallest = Math.max(...top.lanes.map((lane) => lane.height));
			expect(tallest).toBeGreaterThan(top.scrollable);

			const end = await readLanes(page, 1);
			expect(end.scrolled).toBe(end.scrollable);
			// Every head, including the four quiet lanes' — a lane of two cards used to be 1 267px
			// above the top of the screen at this offset.
			expect(end.lanes.map((lane) => lane.headTop)).toEqual(end.lanes.map(() => end.paneTop));
			expect(end.lanes.map((lane) => lane.lane)).toEqual(["backlog", "plan", "execute", "blocked", "done"]);
		});

		test("gives no lane a scroll box of its own, and paints the head over what passes under it", async () => {
			const page = session.page.page;
			const read = await readLanes(page, 0.5);
			// One scroll box is the board's stated rule: every lane is as tall as the board and its
			// list has nothing left to scroll.
			expect(read.lanes.map((lane) => lane.listOverflow)).toEqual(read.lanes.map(() => 0));
			expect(new Set(read.lanes.map((lane) => lane.height)).size).toBe(1);
			// A pinned head is only a landmark if the row travelling beneath it is hidden.
			expect(read.headFill).not.toBe("transparent");
			expect(read.headFill).not.toMatch(/rgba\(\d+, \d+, \d+, 0?\.\d+\)/);
		});

		test("counts the pens a pulled lane waits on, and says when it is at its cap", async () => {
			// One more card claimed, with no contract yet, fills plan to its own cap of three: the
			// pill has to say so, or 3/3 reads exactly like 1/3.
			const filled = await session.store.create({ title: "Filled to the cap", paths: [] }, LEAD, session.now());
			await session.mutate(filled.id, { kind: "claim" }, LEAD, session.now());
			const page = session.page.page;
			const plan = '.bf-lane[data-lane="plan"]';
			await expect(page.locator(`${plan} .bf-lane__count`)).toHaveAttribute("data-tone", "warn");
			// The debt is counted from each card's own sentence, so the head and the rows cannot
			// disagree about who owes a pen.
			await expect(page.locator(`${plan} .board-lane__signs`)).toHaveText(/^\u00b7 [1-9]\d* to sign$/);
			await expect(page.locator(`${plan} .bf-lane__head`)).toHaveAttribute(
				"aria-label",
				/, \d+ waiting on a signature$/,
			);
			// At the cap the count wears warn; a lane owing nothing says nothing rather than "0 to sign".
			await expect(page.locator('.bf-lane[data-lane="backlog"] .board-lane__signs')).toHaveAttribute("hidden", "");
		});

		test("states the pool's split and what a sweep can take, and speaks both", async () => {
			// The frame is injected rather than seeded: the clauses only read `view.round`, and the
			// branch this proves is the drawing, not the round. Two pools and three sweepable cards.
			const page = session.page.page;
			await drawn(page);
			const read = await page.evaluate(() => {
				const dom = globalThis as unknown as {
					document: { querySelectorAll(selector: string): ArrayLike<unknown> };
					bfBoard?: {
						view?: { round?: Record<string, unknown[]> };
						render?: (view: unknown) => void;
					};
				};
				const board = dom.bfBoard;
				const view = board?.view;
				if (board === undefined || view === undefined) throw new Error("no board to paint");
				view.round = { ...(view.round ?? {}), ready: [{}, {}], shelved: [{}], archivable: [{}, {}, {}] };
				board.render?.(view);
				const round = view.round ?? {};
				type Span = { textContent: string | null; getAttribute(name: string): string | null };
				const lanes = Array.from(dom.document.querySelectorAll(".bf-lane.board-lane"), (node) => {
					const lane = node as unknown as {
						getAttribute(name: string): string | null;
						querySelector(selector: string): Span | null;
					};
					const span = (selector: string) => {
						const found = lane.querySelector(selector);
						if (found === null) return null;
						return { text: (found.textContent ?? "").trim(), hidden: found.getAttribute("hidden") !== null };
					};
					return {
						key: lane.getAttribute("data-lane") ?? "",
						split: span(".board-lane__split"),
						sweep: span(".board-lane__sweep"),
						label: lane.querySelector(".bf-lane__head")?.getAttribute("aria-label") ?? "",
					};
				});
				return {
					hasUnassigned: Object.prototype.hasOwnProperty.call(round, "unassigned"),
					ready: (round.ready ?? []).length,
					shelved: (round.shelved ?? []).length,
					archivable: (round.archivable ?? []).length,
					lanes,
				};
			});
			// The pool's remainder is arithmetic the page can do, so the frame stopped sending it.
			expect(read.hasUnassigned, "the frame sends no unassigned group").toBe(false);
			// And the fixture the page painted had to be replaced, or only the silent half would run.
			expect(read.shelved, "the injected frame parks a pool card").toBe(1);
			expect(read.archivable, "the injected frame finishes cards nobody waits on").toBe(3);
			for (const lane of read.lanes) {
				expect(lane.split, `${lane.key} has a split span`).not.toBeNull();
				expect(lane.sweep, `${lane.key} has a sweep span`).not.toBeNull();
				// Neither clause speaks over a lane it does not judge.
				if (lane.key !== "backlog") expect(lane.split?.hidden, `${lane.key} states no pool`).toBe(true);
				if (lane.key !== "done") expect(lane.sweep?.hidden, `${lane.key} is not swept`).toBe(true);
			}
			const backlog = read.lanes.find((lane) => lane.key === "backlog");
			const split = [read.ready > 0 ? `${read.ready} ready` : "", read.shelved > 0 ? `${read.shelved} shelved` : ""]
				.filter((said) => said !== "")
				.join(", ");
			// The head prints exactly the groups the frame carries, and says nothing where they are empty.
			if (split === "") expect(backlog?.split?.hidden, "an empty pool states nothing").toBe(true);
			else expect(backlog?.split?.text ?? "", "the pool states its own split").toContain(split);
			const done = read.lanes.find((lane) => lane.key === "done");
			if (read.archivable === 0) expect(done?.sweep?.hidden, "nothing to sweep states nothing").toBe(true);
			else
				expect(done?.sweep?.text ?? "", "done states what a sweep may take").toContain(`${read.archivable} to sweep`);
			// And the spoken label carries the same words the head draws, not a second account of them.
			if (split !== "") expect(backlog?.label ?? "").toContain(split);
			if (read.archivable > 0) expect(done?.label ?? "").toContain(`${read.archivable} to sweep`);
		});
	});

	describe("a lane's foot", () => {
		beforeEach(async () => {
			session = await openTeamBoard(browser, {
				seed: async (store, at) => {
					await seedWorkingBoard(store, at);
					// A claimed card that has gone quiet past the bound: the one fault a foot raises.
					await untouchedExecution(store, { label: LEAD.label }, at - UNTOUCHED_MS - 6 * 60_000);
				},
			});
		}, HOOK_TIMEOUT_MS);

		afterEach(async () => {
			await session?.close();
		}, HOOK_TIMEOUT_MS);

		const executeFoot = (page: Page) => page.locator('.board-lane[data-lane="execute"] .board-lane__foot');

		test("says what is wrong with the lane, and stays quiet about a healthy one", async () => {
			const page = session.page.page;
			await drawn(page);
			await expect(executeFoot(page)).toContainText(/\d+ stranded/);
			// The pool is a pool: its count is the head's, and unowned cards are not a fault.
			await expect(page.locator('.board-lane[data-lane="backlog"] .board-lane__foot')).toBeHidden();
		});

		test("a lane with nothing wrong draws no paragraph, rather than an empty one", async () => {
			const page = session.page.page;
			await drawn(page);
			expect(await page.locator(".board-lane__foot[hidden]").count()).toBeGreaterThan(0);
		});

		test("the count carries the ink and the word beside it is muted", async () => {
			const page = session.page.page;
			await drawn(page);
			const colours = await page.evaluate(() => {
				const dom = globalThis as unknown as {
					document: {
						querySelector(selector: string): { getAttribute(name: string): string | null } | null;
					};
					getComputedStyle(node: unknown): { color: string };
				};
				const count = dom.document.querySelector(".board-lane__foot .board-lane__foot-count");
				const foot = dom.document.querySelector(".board-lane__foot:not([hidden])");
				if (count === null || foot === null) return undefined;
				return { count: dom.getComputedStyle(count).color, foot: dom.getComputedStyle(foot).color };
			});
			expect(colours).toBeDefined();
			// The number is the one fact that changes, so it is the ink that differs from its sentence.
			expect(colours?.count).not.toBe(colours?.foot);
		});

		test("the foot's text sits on the cards' text edge", async () => {
			const page = session.page.page;
			await drawn(page);
			const x = await page.evaluate(() => {
				const dom = globalThis as unknown as {
					document: {
						querySelector(selector: string): {
							querySelector(selector: string): {
								getBoundingClientRect(): { left: number };
							} | null;
						} | null;
					};
					getComputedStyle(node: unknown): { paddingLeft: string };
				};
				const lane = dom.document.querySelector('.bf-lane.board-lane[data-lane="execute"]');
				const foot = lane?.querySelector(".board-lane__foot") ?? null;
				const body = lane?.querySelector(".board-row__body") ?? null;
				if (foot === null || body === null) return undefined;
				return {
					foot: Math.round(
						foot.getBoundingClientRect().left + Number.parseFloat(dom.getComputedStyle(foot).paddingLeft),
					),
					card: Math.round(body.getBoundingClientRect().left),
				};
			});
			expect(x).toBeDefined();
			// The paper bleeds to the lane's edge; the words do not.
			expect(Math.abs((x?.foot ?? 0) - (x?.card ?? 0))).toBeLessThanOrEqual(1);
		});

		test("the foot is painted after a frame, not only on the first one", async () => {
			const page = session.page.page;
			const foot = executeFoot(page);
			await expect(foot).toContainText(/\d+ stranded/);
			const before = await foot.textContent();
			const stranded = Number(/(\d+) stranded/.exec(before ?? "")?.[1] ?? "0");
			expect(stranded).toBeGreaterThan(0);
			// A later write lands another frame (the new card becomes visible), and the foot is still
			// painted from that frame rather than only from the first.
			await session.store.create({ title: "After the first frame", paths: [] }, LEAD, session.now());
			await expect(session.page.cardInLane("backlog", "After the first frame")).toBeVisible();
			await expect(foot).toContainText(`${stranded} stranded`);
		});
	});
});
