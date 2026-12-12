/**
 * The Team tab's own contracts, held apart from `pages.test.ts`.
 *
 * `pages.test.ts` is named at its height in `test/gates/rules/suite-sizes.ts`, so what the tab's
 * fragment must be true of lives here: the shapes it builds from a session's label, and how
 * much line it draws to separate one row from the next — a sentence a stylesheet can promise and
 * only a browser can confirm, because it is a computed border on a drawn element.
 *
 * The first half needs no browser: it is the bundle-side rule the page depends on. The second
 * boots the served page and counts, which is the only way to hold "rows are told from one another
 * by space" to a number, and to see that one card drawn in two places is painted one colour.
 */

import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Page } from "playwright-core";
import { makeClock } from "../../../../../test/helpers/clock.ts";
import { type Doc, type ElementLike } from "../../../../../test/helpers/board-dom.ts";
import { seedWorkingBoard } from "../../../../../test/helpers/board-fixture.ts";
import type { RosterSession } from "@gavin-hu/pi-bytefly/lib/record/session/roster.ts";
import {
	BOARD_CHROME as CHROME,
	BOARD_PAINT_MS as PAINT_MS,
	type BoardBrowser,
	drawn,
	openBoardBrowser,
} from "../../../../../test/helpers/board-browser.ts";
import { BOARD_CLIENT_JS } from "./client.ts";
import { BOARD_CSS } from "./styles.ts";

describe("the Team tab's label maps", () => {
	test("keys a session's label without inheriting one", () => {
		// A label is a name a session asks for, so a peer may join as `constructor`. On a plain
		// object that key reads as inherited and truthy, so `seen[key]` dropped the owner's row
		// from the list and the queue called the same owner not running; a null prototype has no
		// members to fall back on, which makes "not written" read as not written.
		expect(BOARD_CLIENT_JS).toContain("function labelMap() { return Object.create(null); }");
		for (const map of ["gone", "owners", "seen"]) {
			expect(BOARD_CLIENT_JS).toContain(`var ${map} = labelMap();`);
			expect(BOARD_CLIENT_JS).not.toContain(`var ${map} = {};`);
		}
	});
});

describe("the Team tab's one paper", () => {
	test("names the empty sentence by the class the pane draws, under its heads", () => {
		// The queue's paragraph is `board-team__empty`; `board-team__none` is the Agents column's
		// sentence for a session holding nothing, and the two must not answer for each other.
		expect(BOARD_CSS).toContain(".board-queue > .board-team__empty{margin:0}");
		expect(BOARD_CSS).not.toContain(".board-queue > .board-team__none");
	});

	test("draws an ask on the column's own ground, and leaves the tone to the pill", () => {
		// The queue is a list of asks, not a second drawing of the card: the row wears no paper, no
		// lane and no edge, so one card is one ground — the swimlane's — and the queue cannot read
		// as the same card drawn twice.
		expect(BOARD_CSS).not.toMatch(/\.board-queue__row\{[^}]*background/);
		expect(BOARD_CSS).not.toMatch(/\.board-queue__row\{[^}]*--paper:/);
		expect(BOARD_CSS).not.toMatch(/\.board-queue__row\[data-tone="[a-z]+"\]\{--paper:/);
		// The lane is the swimlane's fact, so the row does not claim it either.
		expect(BOARD_CLIENT_JS).not.toContain('row.setAttribute("data-lane"');
		// The tone is still the row's, so a danger row's sentence keeps it.
		expect(BOARD_CLIENT_JS).toContain('row.setAttribute("data-tone", decisionTone(entry.kind));');
	});
});

/** A node with the children this case queries: an ask row is read through its own sentence. */
interface Asked extends ElementLike {
	querySelector(selector: string): Asked | null;
}

/** A fixed clock: the page prints ages, and a test that read the wall clock would drift. */
const clock = makeClock(1_760_000_000_000);

/** How long this suite's hooks may take: a boot, and a teardown that closes the browser. */
const HOOK_MS = 30_000;

/** The roster the tab draws: two rows, so the agents column has more than a heading. */
const sessions = (now: number): RosterSession[] => [
	{ id: "s-peer", label: "billing-peer", mode: "tui", lastSeen: now - 20_000, mail: 0 },
	// The executing card's owner, under the name its record answers to now: it claimed the card as
	// `billing-core` and the session renamed afterwards, which the card cannot know and the page must.
	{ id: "s-core", label: "billing-core-renamed", mode: "tui", lastSeen: now - 5_000, mail: 0 },
	{ id: "s-lead", label: "billing-lead", mode: "tui", lastSeen: now, mail: 0 },
];

/**
 * The tab's boxes, as the browser computes them.
 *
 * A class list rather than a count, so a failure names the element that drew the line the tab
 * promised not to draw. The read is one expression because every element has to be styled on the
 * same frame — a list built across two evaluates could describe two different paints.
 */
interface Census {
	/** One entry per element drawing a bottom border, as `tag.class.class`. */
	bottoms: string[];
	/** One entry per element drawing a left border. */
	lefts: string[];
	/** How many rows each family drew, so a case cannot pass on an empty column. */
	rows: Record<string, number>;
}

/** The round's three hosts as one paint: the rules they draw, and the rows each family drew. */
async function census(page: Page): Promise<Census> {
	return page.evaluate(() => {
		const document = (globalThis as unknown as { document: Doc }).document;
		const computed = (
			globalThis as unknown as {
				getComputedStyle(node: ElementLike): {
					borderBottomStyle: string;
					borderBottomWidth: string;
					borderLeftStyle: string;
					borderLeftWidth: string;
				};
			}
		).getComputedStyle;
		const bottoms: string[] = [];
		const lefts: string[] = [];
		for (const host of ["#board-band", "#board-fleet", "#board-team"]) {
			const root = document.querySelector(host) as unknown as {
				querySelectorAll(selector: string): ArrayLike<ElementLike>;
			} | null;
			if (root === null) throw new Error(`the round has no ${host}`);
			for (const node of Array.from(root.querySelectorAll("*"))) {
				const element = node as unknown as { tagName: string; className: string };
				const name = `${element.tagName.toLowerCase()}${element.className ? "." + String(element.className).trim().split(/\s+/).join(".") : ""}`;
				const style = computed(node);
				if (style.borderBottomStyle !== "none" && Number.parseFloat(style.borderBottomWidth) > 0) bottoms.push(name);
				if (style.borderLeftStyle !== "none" && Number.parseFloat(style.borderLeftWidth) > 0) lefts.push(name);
			}
		}
		// Each family where the page draws it: an agent on the sheet's card, an ask in the band, a card
		// in its lane, the history and the queue in the mail column.
		const homes = [
			["board-agent", "#board-fleet"],
			["board-queue__row", "#board-band"],
			["board-row", "#board-lanes"],
			["board-event", "#board-team"],
			["board-mail", "#board-team"],
		];
		const rows: Record<string, number> = {};
		for (const [family, host] of homes) rows[family] = document.querySelectorAll(`${host} .${family}`).length;
		return { bottoms, lefts, rows };
	});
}

/**
 * A head as the browser draws it: the line it takes, the inks it states, the mark it wears, and the
 * rule under it. Two heads compare through this tuple and never through their x — a lane head and a
 * column's caption sit in different columns — so the rule's colour and the mark's stay out of it,
 * being the lane's role, the point of them.
 */
interface Head {
	height: number;
	font: string;
	color: string;
	countColor: string;
	gap: string;
	padding: string;
	ruleWidth: string;
	mark: string;
	markWidth: number;
}

/** The sliver of a head these reads reach, by name inside the page. */
interface HeadNode {
	textContent: string | null;
	nextElementSibling: HeadNode | null;
	getBoundingClientRect(): { y: number; bottom: number; width: number; height: number };
	querySelector(selector: string): HeadNode | null;
	querySelectorAll(selector: string): ArrayLike<ElementLike>;
}

/** One head's paint, for the elements a selector finds on one frame. */
async function heads(page: Page, selector: string): Promise<Head[]> {
	return page.$$eval(selector, (nodes) => {
		const computed = (
			globalThis as unknown as {
				getComputedStyle(node: unknown): {
					color: string;
					gap: string;
					padding: string;
					borderBottomWidth: string;
					font: string;
				};
			}
		).getComputedStyle;
		return Array.from(nodes as ArrayLike<HeadNode>, (head) => {
			const style = computed(head);
			const mark = head.querySelector(".bf-lane__dot");
			const count = head.querySelector(".bf-lane__count, .bf-section__count");
			return {
				height: head.getBoundingClientRect().height,
				font: style.font,
				color: style.color,
				countColor: count === null ? "" : computed(count).color,
				gap: style.gap,
				padding: style.padding,
				ruleWidth: style.borderBottomWidth,
				mark: mark?.textContent ?? "",
				markWidth: Math.round((mark?.getBoundingClientRect().width ?? 0) * 10) / 10,
			};
		});
	});
}

/** How far the box under a head starts below the head's rule. */
async function below(page: Page, selector: string): Promise<number> {
	return page.evaluate((sel) => {
		const document = (globalThis as unknown as { document: { querySelector(selector: string): HeadNode | null } })
			.document;
		const head = document.querySelector(sel);
		if (head === null) throw new Error(`no head at ${sel}`);
		const next = head.nextElementSibling;
		if (next === null) throw new Error(`nothing under ${sel}`);
		return Math.round((next.getBoundingClientRect().y - head.getBoundingClientRect().bottom) * 10) / 10;
	}, selector);
}

describe.skipIf(CHROME === undefined)("the Team tab's ink", () => {
	let board: BoardBrowser;

	beforeAll(async () => {
		board = await openBoardBrowser({
			now: clock.now,
			seed: seedWorkingBoard,
			roster: sessions,
			// One row named by its slot, so a case can read what the column calls a session while the
			// others keep the address their record carries.
			names: new Map([["billing-peer", "tom"]]),
			display: { repo: "my-pi-agent", root: "/Users/someone/my-pi-agent", where: "~/.pi/agent/board/team-ink" },
		});
	}, HOOK_MS);

	afterAll(async () => {
		await board?.close();
	}, HOOK_MS);

	test("reads a session by the team's word, and keeps its address as the title", async () => {
		const page = await board.reuse();
		// The agents are the roster sheet's now, behind the chrome's presence line (#1689).
		await page.click("#board-presence");
		await page.waitForSelector("#board-fleet .board-agent", { timeout: PAINT_MS });
		await drawn(page);
		const names = await page.evaluate(() => {
			const document = (globalThis as unknown as { document: Doc }).document;
			return Array.from(document.querySelectorAll("#board-fleet .board-agent__name")).map((node) => [
				node.textContent,
				node.getAttribute("title"),
			]);
		});
		// The heading is the name a person knows, and the address is a hover away: `team send`
		// answers the address whatever the team calls the session, so neither word can be dropped.
		expect(names).toContainEqual(["tom", "Addressed as billing-peer on the bus."]);
		// A row with no slot keeps the address it was handed, and claims no second spelling of it.
		expect(names).toContainEqual(["billing-core-renamed", null]);
		// Five name rows: the three sessions, the dead label the fixture leaves holding a card, and the
		// vacant office. The renamed session appears once — a card that kept the label its claim wrote
		// would draw a sixth, as an owner nothing answers to.
		expect(names).toHaveLength(5);
		expect(names.filter(([word]) => word?.includes("billing-core-renamed"))).toHaveLength(1);
	});

	test("separates its rows with space, and draws no rule on one", async () => {
		const page = await board.reuse();
		await page.click("#board-presence");
		await page.waitForSelector("#board-fleet .bf-section__cap", { timeout: PAINT_MS });
		await drawn(page);
		const { bottoms, lefts, rows } = await census(page);
		// The families this fixture fills: two agents, a decision (the executing card has not been
		// spot-checked), its swimlane row, and the history the seeded moves left behind.
		for (const family of ["board-agent", "board-queue__row", "board-row", "board-event"]) {
			expect(rows[family] ?? 0, family).toBeGreaterThan(0);
		}
		expect(bottoms.filter((name) => name.includes(".bf-row"))).toEqual([]);
		// A tag is a chip in a sentence here, not a path in a list: no bar, no rule — on a caption either.
		// A rail beside a head drew the lane's role as a margin and made the board read as a stack of
		// tabs, so the tone is the rule under the word and nothing else.
		expect(lefts).toEqual([]);
	});

	test("draws the board's lane head as its own caption, so a tab switch moves nothing", async () => {
		const page = await board.reuse();
		// A reload reopens the tab the URL names, so the works half is asked for rather than assumed.
		await page.click("#board-view-works");
		await page.waitForSelector(".board-lane .board-row", { timeout: PAINT_MS });
		await drawn(page);
		const lanes = await heads(page, ".board-lane .bf-lane__head");
		expect(lanes).toHaveLength(5);
		const laneBelow = await below(page, '.board-lane[data-lane="backlog"] .bf-lane__head');
		// The band's own head sits above the lanes it belongs to, and is read before the switch.
		const band = await heads(page, '#board-band .board-team__column[data-column="active"] > .bf-section__cap');
		const bandBelow = await below(page, '#board-band .board-team__column[data-column="active"] > .bf-section__cap');
		// The other tab is the mail column, which the switch shows without rebuilding it.
		await page.click("#board-view-mails");
		await page.waitForSelector('#board-view-panel-mails:not([hidden]) #board-team [data-pane="waiting"]', {
			timeout: PAINT_MS,
		});
		await drawn(page);
		const captions = await heads(page, '#board-team .board-team__column[data-column="activity"] .bf-section__cap');
		// The caption's 8px is the head's own margin, not a re-tuning of the column: the sections
		// under it still sit on the tab's 12px, so nothing else on the page moved.
		const sectionsBelow = await below(page, '#board-team .bf-section[data-pane="waiting"]');
		// One shape, so a reader toggling tabs cannot see the row move or darken: the band's head and
		// the mail column's agree with the lane heads they answer to.
		expect(new Set(lanes.map((head) => JSON.stringify(head))).size, "the lane heads disagree").toBe(1);
		for (const head of [...band, ...captions]) expect(head).toEqual(lanes[0]);
		// The mark is drawn, not reserved: an empty span still takes the gap on its right, so the
		// word started after a hole nothing had drawn in it.
		expect(lanes[0]?.mark).toBe("\u25a0");
		expect(lanes[0]?.markWidth).toBeGreaterThan(4);
		// The first card sits on the board's own 8px below the rule, not the column's 12.
		expect(laneBelow).toBe(8);
		expect(bandBelow).toBe(laneBelow);
		expect(sectionsBelow).toBe(12);
	});

	test("leaves one card one ground: the swimlane's, and no paper of the queue's own", async () => {
		const page = await board.reuse();
		await page.click("#board-view-works");
		await page.waitForSelector("#board-band .board-queue__row", { timeout: PAINT_MS });
		await drawn(page);
		// The ground is not composited, so two elements on one token compute one string: the paint
		// is read, not inferred from the stylesheet.
		const paint = await page.evaluate(() => {
			const document = (globalThis as unknown as { document: Doc }).document;
			const computed = (
				globalThis as unknown as {
					getComputedStyle(node: ElementLike): { backgroundColor: string };
				}
			).getComputedStyle;
			// A card is found by data-card; an ask row, a line about a card rather than a second
			// drawing of it, by the sentence it describes (team-why-<id>).
			const paper = (node: ElementLike) => computed(node).backgroundColor;
			const rows = Array.from(
				document.querySelectorAll("#board-band .board-queue__row") as unknown as ArrayLike<Asked>,
			).map((node) => {
				const described = node.querySelector(".bf-row__title")?.getAttribute("aria-describedby") ?? "";
				return { card: described.replace("team-why-", ""), paper: paper(node) };
			});
			const cards = Array.from(document.querySelectorAll("#board-lanes .bf-lane .board-row")).map((node) => ({
				card: node.getAttribute("data-card"),
				paper: paper(node),
			}));
			// The card this fixture puts in both places: the one whose contract nobody has read, so
			// the queue says the seat must sign it and its swimlane draws the card itself.
			const shared = rows.find((row) => cards.some((card) => card.card === row.card)) ?? null;
			const pill = document.querySelector("#board-band .board-queue__row .bf-tag");
			return {
				row: shared,
				card: shared === null ? null : (cards.find((card) => card.card === shared.card) ?? null),
				pill: { text: pill?.textContent ?? "", classes: (pill as unknown as { className: string })?.className ?? "" },
			};
		});
		expect(paint.card).not.toBeNull();
		// One card, one ground: the queue's row is transparent, so the only paper a card has on
		// this tab is the lane's.
		expect(paint.row?.paper).toBe("rgba(0, 0, 0, 0)");
		expect(paint.card?.paper).not.toBe(paint.row?.paper);
		// The pill is what says why, in a word and a tone: the row has no paper left to say it. The
		// shared card is the fixture's unread contract, so the word is the seat's own move.
		expect(paint.pill.text).toBe("needs approval");
		expect(paint.pill.classes).toContain("bf-tone--warn");
	});

	test("titles the band for its reader: the seat's session reads Needs you, every other Waiting", async () => {
		const page = await board.reuse();
		await page.waitForSelector('#board-band [data-column="active"] > .bf-section__cap', { timeout: PAINT_MS });
		// The reader rides on the seat, so the band is rebuilt per read: a column repaints on its
		// signature, and the page's own reader never moves.
		const read = await page.evaluate(() => {
			const document = (globalThis as unknown as { document: Doc }).document;
			const board = (
				globalThis as unknown as {
					bfBoard?: {
						view?: Record<string, unknown>;
						teamPanels?: unknown;
						renderTeam?: (view: Record<string, unknown>) => void;
					};
				}
			).bfBoard;
			const view = board?.view;
			const render = board?.renderTeam;
			if (board === undefined || view === undefined || render === undefined) throw new Error("no board");
			const titled = (self: string | undefined): string => {
				board.teamPanels = undefined;
				board.view = { ...view, seat: { holder: "s-lead", ...(self === undefined ? {} : { self }) } };
				render(board.view);
				return document.querySelector('#board-band [data-column="active"] .bf-section__cap')?.textContent ?? "";
			};
			return { unnamed: titled(undefined), holder: titled("s-lead"), other: titled("s-peer") };
		});
		// Only the seat's own session reads the band as its own inbox; a frame that does not say who is
		// reading gets the shared title rather than a guess.
		expect(read.unnamed).toContain("Waiting");
		expect(read.holder).toContain("Needs you");
		expect(read.other).toContain("Waiting");
	});
});
