/**
 * What a session's activity word says, and what a frame is allowed to repaint.
 *
 * Two claims about the Agents column, both only a browser can hold: a session inside a turn prints
 * *how long*, on a stamp the age ticker owns rather than on text a frame would have to rewrite; and
 * the column's signature carries the facts its rows read, so a finished card leaving the board
 * repaints nothing that did not change.
 *
 * The ages here read as years, because the page draws them with the browser's clock against this
 * fixture's: that is what every age on a fixture page is, and it is why the case holds the stamp's
 * `data-at` — the turn's own start, which is the fact that reached the pill — rather than its
 * wording.
 */

import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Page } from "playwright-core";
import { makeClock } from "../../../../../test/helpers/clock.ts";
import type { Doc } from "../../../../../test/helpers/board-dom.ts";
import { CORE, seedWorkingBoard, seatFor } from "../../../../../test/helpers/board-fixture.ts";
import type { RosterSession } from "@gavin-hu/pi-bytefly/lib/record/session/roster.ts";
import { BOARD_CLIENT_JS } from "./client.ts";
import {
	BOARD_CHROME as CHROME,
	BOARD_PAINT_MS as PAINT_MS,
	type BoardBrowser,
	drawn,
	openBoardBrowser,
} from "../../../../../test/helpers/board-browser.ts";

/** A fixed clock: the page prints ages, and a case that read the wall clock would drift. */
const clock = makeClock(1_760_000_000_000);

/** How long the boot and the teardown may take: a browser, and the temp board behind it. */
const HOOK_MS = 30_000;

/** How long before the read the working session's turn began. */
const TURN_MS = 120_000;

/** The roster the Agents column draws: one session at work, two that are not. */
const sessions = (now: number): RosterSession[] => [
	{ id: "s-peer", label: "billing-peer", mode: "tui", lastSeen: now - 20_000, mail: 0 },
	// A heartbeat older than the bus's ten-minute window: the quiet branch, whose age is a minute count.
	// It carries a turn stamp, which is what a process that died mid-run leaves behind — and the case
	// below holds that a stale stamp is not a session at work (`extensions/team/roster/tab.ts` believes a stamp only
	// beside a fresh heartbeat).
	{
		id: "s-quiet",
		label: "billing-quiet",
		mode: "tui",
		lastSeen: now - 20 * 60_000,
		turnAt: now - 30 * 60_000,
		mail: 0,
	},
	// The executing card's owner, inside a turn: the one row whose pill has an age to print — and the
	// one row whose asks have sat past the bound, which the column draws as its own chip.
	{
		id: "s-core",
		label: "billing-core",
		mode: "tui",
		lastSeen: now - 5_000,
		mail: 0,
		turnAt: now - TURN_MS,
		overdue: { count: 2, age: "2h" },
	},
	// A record written before the bus carried a turn's clock: the word alone, and no age invented.
	{ id: "s-lead", label: "billing-lead", mode: "tui", lastSeen: now, mail: 0 },
];

let board: BoardBrowser;

describe.skipIf(CHROME === undefined)("a session's activity word", () => {
	beforeAll(async () => {
		board = await openBoardBrowser({
			now: clock.now,
			seed: seedWorkingBoard,
			roster: sessions,
			display: { repo: "my-pi-agent", root: "/Users/someone/my-pi-agent", where: "~/.pi/agent/board/agent-age" },
		});
	}, HOOK_MS);

	afterAll(async () => {
		await board?.close();
	}, HOOK_MS);

	/** One pill per session, as the page drew it. */
	async function pills(
		page: Page,
	): Promise<{ text: string; label: string | null; at: string | null; title: string | null }[]> {
		return page.$$eval("#board-fleet .board-agent__state", (nodes) =>
			Array.from(nodes as ArrayLike<Pill>).map((node) => ({
				text: node.textContent ?? "",
				label: node.getAttribute("aria-label"),
				at: node.querySelector("[data-at]")?.getAttribute("data-at") ?? null,
				title: node.getAttribute("title"),
			})),
		);
	}

	/** The sliver of a pill a case reads: its words, and the stamp inside it. */
	interface Pill {
		textContent: string | null;
		getAttribute(name: string): string | null;
		querySelector(selector: string): { getAttribute(name: string): string | null } | null;
	}

	test("says how long the turn has run, on a stamp the ticker owns", async () => {
		const page = await board.reuse();
		await page.click("#board-presence");
		await page.waitForSelector("#board-fleet .board-agent__state", { timeout: PAINT_MS });
		await drawn(page);
		const drawnPills = await pills(page);
		const working = drawnPills.filter((pill) => pill.text.startsWith("working"));
		// One row is inside a turn, and the word carries the turn's own age beside it: the age is a
		// stamp rather than text, which is what lets a minute pass without the column repainting.
		expect(working).toHaveLength(1);
		const pill = working[0];
		// A duration, not a moment: the words carry the age the eye reads, so "for" and "ago" are gone
		// from the text, the hover and the spoken name alike.
		expect(pill?.text).toMatch(/^working \d+[a-z]+$/);
		expect(pill?.at).toBe(String(clock.now() - TURN_MS));
		expect(pill?.title).toBe(pill?.text);
		expect(pill?.label).toBe(pill?.text);
		// Every other row keeps the word it had and claims no clock: two live sessions outside a turn,
		// and the owner the fixture leaves holding a card no record answers to.
		const others = drawnPills.filter((pill) => !pill.text.startsWith("working") && !pill.text.startsWith("quiet"));
		expect(others.map((pill) => pill.text).filter((text) => text === "free")).toHaveLength(2);
		expect(others.map((pill) => pill.at)).toEqual(others.map(() => null));
		// The quiet branch reads the same grammar: a heartbeat past the bus's window, its age in the
		// words the stamp draws rather than a moment phrase.
		const quiet = drawnPills.find((entry) => entry.text.startsWith("quiet"));
		expect(quiet?.text).toMatch(/^quiet \d+[a-z]+$/);
		expect(quiet?.title).toBe(quiet?.text);
		expect(quiet?.label).toBe(quiet?.text);
	});

	/** The sliver of an Agents card a case reads: its name, and the two attributes a state lives in. */
	interface AgentCard {
		getAttribute(name: string): string | null;
		querySelector(selector: string): { textContent: string | null } | null;
	}

	test("draws presence and the turn as two attributes, so the paper stays presence's", async () => {
		const page = await board.reuse();
		await page.click("#board-presence");
		await page.waitForSelector("#board-fleet .board-agent", { timeout: PAINT_MS });
		await drawn(page);
		const cards = await page.$$eval("#board-fleet .board-agent", (nodes) =>
			Array.from(nodes as ArrayLike<AgentCard>).map((node) => ({
				name: node.querySelector(".board-agent__name")?.textContent ?? "",
				state: node.getAttribute("data-state"),
				working: node.getAttribute("data-working"),
			})),
		);
		const of = (name: string) => cards.find((card) => card.name === name);
		// A session inside a turn is `live`, and the turn is a second fact in an attribute of its own:
		// that split is what lets the card's paper answer presence alone, which is what the card's
		// stylesheet has claimed since it first painted a mid-turn paper it could never reach.
		expect(of("billing-core")).toEqual({ name: "billing-core", state: "live", working: "1" });
		// The stamp a dead or sleeping process left behind is not a turn, and the page says nothing it
		// was not handed: the row is `quiet`, and claims no work.
		expect(of("billing-quiet")?.state).toBe("quiet");
		expect(of("billing-quiet")?.working ?? null).toBeNull();
		// No card's state is ever the turn's word: the attribute carries presence, and a page that wrote
		// `working` there is the rule this case exists to keep out of the stylesheet.
		expect(cards.map((card) => card.state)).not.toContain("working");
	});

	test("says the same word on the ask row that names the session", async () => {
		const page = await board.reuse();
		await page.click("#board-presence");
		await page.waitForSelector("#board-band .board-owner", { timeout: PAINT_MS });
		await drawn(page);
		const read = await page.evaluate(() => {
			const document = (globalThis as unknown as { document: Doc }).document;
			/** The word a pill or a cell starts with: `working 4m` reads as `working`. */
			const wordOf = (node: { textContent: string | null } | null) =>
				(node?.textContent ?? "").trim().split(" ")[0] ?? "";
			/** Every agent card's word, by the name the card prints. */
			const pills: Record<string, string> = {};
			for (const card of Array.from(document.querySelectorAll("#board-fleet .board-agent")) as unknown as Array<{
				querySelector(selector: string): { textContent: string | null } | null;
			}>) {
				const name = (card.querySelector(".board-agent__name")?.textContent ?? "").trim();
				pills[name] = wordOf(card.querySelector(".board-agent__state"));
			}
			const cells = (
				Array.from(document.querySelectorAll("#board-band .board-owner")) as unknown as Array<{
					textContent: string | null;
					getAttribute(name: string): string | null;
				}>
			)
				.map((cell) => ({ label: (cell.textContent ?? "").trim(), title: cell.getAttribute("title") ?? "" }))
				.filter((cell) => cell.title !== "");
			return { cells, pills };
		});
		expect(read.cells.length, "owner cells carrying a state").toBeGreaterThan(0);
		for (const cell of read.cells) {
			const word = read.pills[cell.label];
			expect(word, `an agent card for ${cell.label}`).toBeDefined();
			// One word, read by both columns: the cell's title is the name and the word its card prints.
			expect(cell.title, `owner cell for ${cell.label}`).toBe(`${cell.label}, ${word}`);
		}
		// The one session inside a turn says so in the column that names it as well as on its card: the
		// row used to read `free` off the state table while the card read `working 4m` (#1357).
		expect(read.cells.find((cell) => cell.label === "billing-core")?.title).toBe("billing-core, working");
	});

	test("rings the card a turn is running on, and no other", async () => {
		const page = await board.reuse();
		await page.click("#board-presence");
		await page.waitForSelector("#board-fleet .board-agent", { timeout: PAINT_MS });
		await drawn(page);
		// The box the sheet promises, read painted rather than declared: a rule a later one overrides draws
		// nothing at all, which is exactly what the mark's predecessor shipped — a comment promising an
		// accent ground that no fragment could select. The ring is the one a card a peer's write just
		// moved wears (`[data-changed]`), held here for the whole turn.
		const cards = await page.evaluate(() => {
			const document = (globalThis as unknown as { document: Doc }).document;
			const style = (
				globalThis as unknown as {
					getComputedStyle(node: unknown): { outlineStyle: string; outlineWidth: string; outlineOffset: string };
				}
			).getComputedStyle;
			const nodes = document.querySelectorAll("#board-fleet .board-agent") as unknown as ArrayLike<AgentCard>;
			return Array.from(nodes, (node) => {
				const look = style(node);
				return {
					name: node.querySelector(".board-agent__name")?.textContent ?? "",
					outline: { style: look.outlineStyle, width: look.outlineWidth, offset: look.outlineOffset },
				};
			});
		});
		const of = (name: string) => cards.find((card) => card.name === name);
		// The one session inside a turn is boxed, at the geometry the lane's arriving-write ring states.
		expect(of("billing-core")?.outline).toEqual({ style: "solid", width: "2px", offset: "-2px" });
		for (const card of cards.filter((entry) => entry.name !== "billing-core")) {
			expect(card.outline.style, `${card.name} is not inside a turn`).toBe("none");
		}
	});

	test("draws how far behind a session is, in one chip whose title names the age", async () => {
		const page = await board.reuse();
		await page.click("#board-presence");
		await page.waitForSelector("#board-fleet .board-agent", { timeout: PAINT_MS });
		await drawn(page);
		// The word is the terminal's own, so a reader comparing the two surfaces sees one fact; the
		// count is what the column is scanned for and the age — no room in a chip row that already
		// carries a state pill — is the title.
		const chip = '#board-fleet .board-agent:has(.board-agent__name:text-is("billing-core")) .board-agent__mail';
		expect(await page.textContent(chip)).toBe("2 overdue");
		expect(await page.getAttribute(chip, "title")).toBe("2 asks past the bound \u00b7 oldest 2h");
		// The sessions that named no asks carry no chip, rather than one reading zero.
		const peers = await page.$$eval(
			'#board-fleet .board-agent:not(:has(.board-agent__name:text-is("billing-core"))) .board-agent__mail',
			(nodes) => Array.from(nodes as ArrayLike<{ textContent: string | null }>).map((node) => node.textContent),
		);
		expect(peers).toEqual([]);
	});

	test("does not repaint the Agents column when a finished card leaves the board", async () => {
		const page = await board.reuse();
		await page.click("#board-presence");
		await page.waitForSelector("#board-fleet .board-agent", { timeout: PAINT_MS });
		await drawn(page);
		const agents = '#board-fleet [data-column="agents"]';
		const sig = () => page.getAttribute(agents, "data-sig");
		const before = await sig();
		// A finished card this session holds: archiving it moves the owner's landed count and nothing
		// the column draws, so a signature carrying that count rebuilds a column whose pixels did not
		// change — which is exactly what the entry's removal says it should not.
		const doneCount = '.board-lane[data-lane="done"] .bf-lane__count';
		const counted = await page.textContent(doneCount);
		const archived = await board.store.mutate("6", { kind: "archive" }, CORE, clock.now() + 60_000);
		if (!archived.ok) throw new Error(archived.error);
		expect(archived.archived).toBe(true);
		// The frame has landed once the done lane counts something else: the write's own news, rather
		// than a sleep asserting the machine was fast enough.
		await page.waitForFunction(
			({ was, selector }: { was: string | null; selector: string }) =>
				((globalThis as unknown as { document: Doc }).document.querySelector(selector)?.textContent ?? "") !== was,
			{ was: counted, selector: doneCount },
			{ timeout: PAINT_MS },
		);
		await drawn(page);
		expect(await sig()).toBe(before);
	});

	test("speaks the age it draws, and moves with it", async () => {
		const page = await board.reuse();
		await page.click("#board-presence");
		await page.waitForSelector("#board-fleet .board-agent__state [data-at]", { timeout: PAINT_MS });
		await drawn(page);
		const spokes = () => pills(page);
		const before = (await spokes()).find((pill) => pill.text.startsWith("working"));
		// One clock at the paint: the pill is spoken from the stamp beside its word, so the label is the
		// sentence the stamp's own hover carries.
		expect(before?.label).toBe(before?.title);
		// The clock is folded rather than waited on: moving the stamp an hour back is what a minute of a
		// loaded machine would otherwise have to pass for, and the boundary is one this case chose.
		await page.evaluate(() => {
			const document = (globalThis as unknown as { document: Doc }).document;
			const stamp = document.querySelector("#board-fleet .board-agent__state [data-at]") as unknown as {
				getAttribute(name: string): string | null;
				setAttribute(name: string, value: string): void;
			} | null;
			// Ninety days further back, read off the stamp itself: the age crosses a unit boundary the
			// case chose, which is what a fixed wall clock could not promise on a loaded machine.
			stamp?.setAttribute("data-at", String(Number(stamp.getAttribute("data-at")) - 90 * 24 * 3_600_000));
		});
		await board.ticked(page);
		const after = (await spokes()).find((pill) => pill.text.startsWith("working"));
		// The drawn age moved, and the spoken one moved with it: a label written once at build keeps the
		// age it was built with, which is the defect this case exists for.
		expect(after?.text).not.toBe(before?.text);
		expect(after?.title).not.toBe(before?.title);
		expect(after?.label).toBe(after?.title);
		expect(after?.label).toBe(after?.text);
	});

	test("builds no spoken age of its own, and marks the groups the ticker speaks", () => {
		// The quiet branch's age is measured in tens of minutes, so no fast case can watch its text move
		// — what is held instead is that neither branch keeps a label of its own to freeze with, and that
		// both hand the job to the one body: `board.speak`.
		expect(BOARD_CLIENT_JS).not.toContain('"working for {age}"');
		expect(BOARD_CLIENT_JS).not.toContain('"quiet for {age}"');
		expect(BOARD_CLIENT_JS).toContain('"working {age}"');
		expect(BOARD_CLIENT_JS).toContain('"quiet {age}"');
		expect(BOARD_CLIENT_JS).toContain("data-at-label");
		expect(BOARD_CLIENT_JS).not.toContain("data-at-spoken");
		expect(BOARD_CLIENT_JS).toContain("function speak(node) {");
	});
});

describe.skipIf(CHROME === undefined)("the seat with nobody in it", () => {
	/** The sliver of a row this case reads: one attribute, or a stamp inside it. */
	interface VacancyPill {
		textContent: string | null;
		getAttribute(name: string): string | null;
		querySelector(selector: string): { getAttribute(name: string): string | null } | null;
	}

	/** A board whose lease had already run out when the page read it. */
	let vacant: BoardBrowser;

	beforeAll(async () => {
		vacant = await openBoardBrowser({
			now: clock.now,
			// Taken long enough ago that the lease is over: a lapse is the ordinary case — ten minutes
			// after the holder stops renewing — and it was the one the column drew as silence (#1329).
			seed: async (store, now) => {
				await seedWorkingBoard(store, now);
				await seatFor(store, "s-peer", now - 30 * 60_000);
			},
			roster: sessions,
			display: { repo: "my-pi-agent", root: "/Users/someone/my-pi-agent", where: "~/.pi/agent/board/agent-age" },
		});
	}, HOOK_MS);

	afterAll(async () => {
		await vacant?.close();
	}, HOOK_MS);

	test("says the office is free, where the lead's row would have been", async () => {
		const page = await vacant.reuse();
		await page.click("#board-presence");
		await page.waitForSelector("#board-fleet [data-seat='vacant']", { timeout: PAINT_MS });
		await drawn(page);
		// No row wears the lead's mark, because the lease that made one is over — and that is the state
		// the page used to draw as nothing at all, over a queue only that office can clear.
		expect(await page.$$eval("#board-fleet [data-lead='1']", (nodes) => nodes.length)).toBe(0);
		// The vacancy takes the column's first place, where the lead's card would have been — and it is
		// not one of the cards: the column counts sessions, and this row is the office they would hold.
		const order = await page.$$eval("#board-fleet .board-team__agents > li", (nodes) =>
			Array.from(nodes as ArrayLike<VacancyPill>).map((node) => node.getAttribute("data-seat")),
		);
		expect(order[0]).toBe("vacant");
		// The vacancy is not one of the cards: the column counts sessions, and this row is the office
		// they would hold.
		expect(await page.$$eval("#board-fleet .board-agent[data-seat]", (nodes) => nodes.length)).toBe(0);
		expect(await page.textContent("#board-fleet [data-seat='vacant'] .board-agent__name")).toBe(
			"no one holds the seat",
		);
		// Its pill is what a record that is not there wears — a ring and a word, never a hue — and its
		// age is the lease's own end, which is what tells a reader how long the queue has waited.
		const pill = await page.$$eval("#board-fleet [data-seat='vacant'] .board-agent__state", (nodes) =>
			Array.from(nodes as ArrayLike<VacancyPill>).map((node) => ({
				text: node.textContent ?? "",
				at: node.querySelector("[data-at]")?.getAttribute("data-at") ?? null,
			})),
		);
		expect(pill[0]?.text.startsWith("unheld ")).toBe(true);
		expect(Number(pill[0]?.at)).toBeLessThan(clock.now());
	});
});
