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
import { makeClock } from "../../../test/helpers/clock.ts";
import { type Doc, type ElementLike } from "../../../test/helpers/board-dom.ts";
import { LEAD, seedWorkingBoard } from "../../../test/helpers/board-fixture.ts";
import type { RosterSession } from "../../../lib/record/session/roster.ts";
import {
	BOARD_CHROME as CHROME,
	BOARD_PAINT_MS as PAINT_MS,
	type BoardBrowser,
	drawn,
	openBoardBrowser,
} from "../../../test/helpers/board-browser.ts";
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

/** The sliver of a drawn name a case reads: the word, and the address the row answers to. */
interface NamedNode {
	textContent: string | null;
	getAttribute(name: string): string | null;
}

async function census(page: Page): Promise<Census> {
	return page.evaluate(() => {
		const document = (globalThis as unknown as { document: Doc }).document;
		const root = document.getElementById("board-team") as unknown as {
			querySelectorAll(selector: string): ArrayLike<ElementLike>;
		} | null;
		if (root === null) throw new Error("the Team tab is not on the page");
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
		for (const node of Array.from(root.querySelectorAll("*"))) {
			const element = node as unknown as { tagName: string; className: string };
			const name = `${element.tagName.toLowerCase()}${element.className ? "." + String(element.className).trim().split(/\s+/).join(".") : ""}`;
			const style = computed(node);
			if (style.borderBottomStyle !== "none" && Number.parseFloat(style.borderBottomWidth) > 0) bottoms.push(name);
			if (style.borderLeftStyle !== "none" && Number.parseFloat(style.borderLeftWidth) > 0) lefts.push(name);
		}
		const rows: Record<string, number> = {};
		for (const family of ["board-agent", "board-queue__row", "board-row", "board-event", "board-mail"]) {
			rows[family] = Array.from(
				(globalThis as unknown as { document: Doc }).document.querySelectorAll(`#board-team .${family}`),
			).length;
		}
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

	test("lists sessions only: a machine is a line under the roster, never a row", async () => {
		const page = await board.reuse();
		await page.click("#board-view-team");
		await page.waitForSelector("#board-team .board-agent", { timeout: PAINT_MS });
		// A machine used to draw a card shaped like a teammate's — a monogram, a chip, and a "last seen"
		// mission — so the column answered "who is here" with two populations, and a host counted as a
		// member. Nothing in the list carries a host now.
		expect(await page.$$eval("li[data-host]", (nodes) => nodes.length)).toBe(0);
		// And with no machine that no row names, the line under the roster is not drawn at all.
		expect(await page.$$eval(".board-team__elsewhere", (nodes) => nodes.length)).toBe(0);
	});

	test("reads a session by the team's word, and keeps its address as the title", async () => {
		const page = await board.reuse();
		await page.click("#board-view-team");
		await page.waitForSelector("#board-team .board-agent", { timeout: PAINT_MS });
		await drawn(page);
		const names = await page.evaluate(() => {
			const document = (
				globalThis as unknown as { document: { querySelectorAll(selector: string): ArrayLike<NamedNode> } }
			).document;
			return Array.from(document.querySelectorAll("#board-team .board-agent__name")).map((node) => [
				node.textContent,
				node.getAttribute("title"),
			]);
		});
		// The heading is the name a person knows, and the address is a hover away: `session send`
		// answers the address whatever the team calls the session, so neither word can be dropped.
		expect(names).toContainEqual(["tom", "Addressed as billing-peer on the bus."]);
		// A row with no slot keeps the address it was handed, and claims no second spelling of it.
		expect(names).toContainEqual(["billing-core-renamed", null]);
	});

	test("separates its rows with space, and draws no rule on one", async () => {
		const page = await board.reuse();
		await page.click("#board-view-team");
		await page.waitForSelector("#board-team .bf-section__cap", { timeout: PAINT_MS });
		await drawn(page);
		const { bottoms, lefts, rows } = await census(page);
		// The families this fixture fills: two agents, a decision (the executing card has not been
		// spot-checked), its swimlane row, and the history the seeded moves left behind.
		for (const family of ["board-agent", "board-queue__row", "board-row", "board-event"]) {
			expect(rows[family] ?? 0, family).toBeGreaterThan(0);
		}
		expect(bottoms.filter((name) => name.includes(".bf-row"))).toEqual([]);
		// A tag is a chip in a sentence here, not a path in a list: no bar, no rule.
		expect(lefts).toEqual([]);
	});

	test("keeps one rule for each caption, and no more", async () => {
		const page = await board.reuse();
		await page.click("#board-view-team");
		await page.waitForSelector("#board-team .bf-section__cap", { timeout: PAINT_MS });
		await drawn(page);
		const { bottoms } = await census(page);
		// Three columns and two panes: the tab's five landmarks, and the only lines it draws.
		expect(bottoms).toHaveLength(5);
		expect(bottoms.filter((name) => !name.includes(".bf-section__cap"))).toEqual([]);
	});

	test("draws the board's lane head as its own caption, so a tab switch moves nothing", async () => {
		const page = await board.reuse();
		// A reload reopens the tab the URL names, so the board half is asked for rather than assumed.
		await page.click("#board-view-board");
		await page.waitForSelector(".board-lane .board-row", { timeout: PAINT_MS });
		await drawn(page);
		const lanes = await heads(page, ".board-lane .bf-lane__head");
		expect(lanes).toHaveLength(5);
		const laneBelow = await below(page, '.board-lane[data-lane="backlog"] .bf-lane__head');
		await page.click("#board-view-team");
		await page.waitForSelector("#board-team .bf-section__cap", { timeout: PAINT_MS });
		await drawn(page);
		const captions = await heads(page, "#board-team .bf-section__cap");
		const captionBelow = await below(page, '#board-team .board-team__column[data-column="agents"] .bf-section__cap');
		// The caption's 8px is the head's own margin, not a re-tuning of the column: the sections
		// under it still sit on the tab's 12px, so nothing else on the page moved.
		const sectionsBelow = await below(page, '#board-team .bf-section[data-pane="waiting"]');
		// One shape, so a reader toggling tabs cannot see the row move or darken: each tab's own
		// heads agree with each other, and the captions agree with the lane heads they answer to.
		expect(new Set(lanes.map((head) => JSON.stringify(head))).size, "the lane heads disagree").toBe(1);
		expect(new Set(captions.map((head) => JSON.stringify(head))).size, "the captions disagree").toBe(1);
		expect(captions[0]).toEqual(lanes[0]);
		// The mark is drawn, not reserved: an empty span still takes the gap on its right, so the
		// word started after a hole nothing had drawn in it.
		expect(lanes[0]?.mark).toBe("\u25a0");
		expect(lanes[0]?.markWidth).toBeGreaterThan(4);
		// The first card sits on the board's own 8px below the rule, not the column's 12.
		expect(laneBelow).toBe(8);
		expect(captionBelow).toBe(laneBelow);
		expect(sectionsBelow).toBe(12);
	});

	test("leaves one card one ground: the swimlane's, and no paper of the queue's own", async () => {
		const page = await board.reuse();
		await page.click("#board-view-team");
		await page.waitForSelector("#board-team .board-queue__row", { timeout: PAINT_MS });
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
				document.querySelectorAll("#board-team .board-queue__row") as unknown as ArrayLike<Asked>,
			).map((node) => {
				const described = node.querySelector(".bf-row__title")?.getAttribute("aria-describedby") ?? "";
				return { card: described.replace("team-why-", ""), paper: paper(node) };
			});
			const cards = Array.from(document.querySelectorAll("#board-team .bf-lane .board-row")).map((node) => ({
				card: node.getAttribute("data-card"),
				paper: paper(node),
			}));
			// The card this fixture puts in both places: the one whose contract nobody has read, so
			// the queue says the seat must sign it and its swimlane draws the card itself.
			const shared = rows.find((row) => cards.some((card) => card.card === row.card)) ?? null;
			const pill = document.querySelector("#board-team .board-queue__row .bf-tag");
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

	test("draws one row for a session that renamed after claiming a card", async () => {
		const page = await board.reuse();
		await page.click("#board-view-team");
		await page.waitForSelector("#board-team .board-agent", { timeout: PAINT_MS });
		await drawn(page);
		const { rows } = await census(page);
		// Four rows: three sessions, and the label the fixture leaves holding a card no record answers
		// to. The fixture's executing card is owned by `s-core`, whose record answers to
		// `billing-core-renamed`; a card that kept the label its claim wrote would draw a fifth row
		// here — that dead name, as an owner nothing answers to.
		expect(rows["board-agent"]).toBe(4);
		const labels = await page.$$eval("#board-team .board-agent", (nodes) =>
			Array.from(nodes as ArrayLike<ElementLike>).map(
				(node) => (node as unknown as { textContent: string | null }).textContent ?? "",
			),
		);
		expect(labels.filter((text) => text.includes("billing-core-renamed"))).toHaveLength(1);
	});
	test("names two sessions whose cards walk the same paths, on both rows", async () => {
		const mine = await board.store.create({ title: "Surface table", paths: ["lib/surface"] }, LEAD, clock.now());
		await board.store.mutate(mine.id, { kind: "claim" }, LEAD, clock.now());
		const theirs = await board.store.create({ title: "Web under it", paths: ["lib/surface/web"] }, LEAD, clock.now());
		await board.store.mutate(theirs.id, { kind: "claim" }, { id: "s-peer", label: "billing-peer" }, clock.now());
		const page = await board.reuse();
		await page.click("#board-view-team");
		await page.waitForSelector("#board-team .board-agent", { timeout: PAINT_MS });
		await page.waitForSelector("#board-team .bf-tag", { timeout: PAINT_MS });
		// A hint is a prefix, so lib/surface and lib/surface/web are the same directory in the end: both
		// rows say so, and each names the peer's card. A card nobody holds is not a collision.
		const chips = await page.$$eval("#board-team .bf-tag", (nodes) =>
			nodes
				.map((node) => node.getAttribute("title") ?? "")
				.filter((title) => title.indexOf("Another session here holds") === 0),
		);
		// Two rows, one mark each, and each mark names the other card: the pair is what a collision is.
		const named = chips.filter((title) => title.includes("#" + mine.id) || title.includes("#" + theirs.id));
		expect(named.length).toBe(2);
		expect(named.some((title) => title.includes("#" + theirs.id))).toBe(true);
		expect(named.some((title) => title.includes("#" + mine.id))).toBe(true);
	});

	test("says what a parked card waits on, and says nothing for a card that is only unsigned", async () => {
		const why = "the schema owner has not answered the retry question";
		const parked = await board.store.create({ title: "Parked on a decision", paths: [] }, LEAD, clock.now());
		await board.store.mutate(parked.id, { kind: "claim" }, LEAD, clock.now());
		await board.store.mutate(parked.id, { kind: "move", lane: "blocked", why }, LEAD, clock.now());
		const page = await board.reuse();
		await page.click("#board-view-team");
		await page.waitForSelector("#board-team .board-agent", { timeout: PAINT_MS });
		await page.waitForSelector(".board-team__mission-why", { timeout: PAINT_MS });
		// One mission in the column says a reason, because one card is parked: the park is the only reason
		// the roster is owed — an unsigned run and a note are the lane's own state, and they stay off a scan.
		const lines = await page.$$eval(".board-team__mission", (nodes) =>
			Array.from(nodes as unknown as ArrayLike<ElementLike>, (node) => ({
				lane: node.getAttribute("data-lane"),
				why: node.querySelector(".board-team__mission-why")?.textContent ?? "",
			})),
		);
		expect(lines.filter((line) => line.why !== "")).toEqual([{ lane: "blocked", why }]);
	});


});
