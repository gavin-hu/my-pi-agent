/**
 * The Team tab's round in headless Chrome: its ink, the Agents column's facts, the other
 * machines, a session's name, a card's holder, a presented ask, and the ask band's rows.
 *
 * Carries the retired browser suites under
 * `packages/pi-bytefly-team/extensions/team/view/`:
 *   - `team.test.ts` — the five browser cases in "the Team tab's ink" (its three Chrome-free
 *     cases stay with their own suites);
 *   - `team-roster.test.ts` (all four cases);
 *   - `machines.test.ts` (the one browser case);
 *   - `named-owners.test.ts` (all four cases);
 *   - `owner-join.test.ts` (both cases);
 *   - `presented-ask.test.ts` (both cases);
 *   - `queue.test.ts` (all five cases);
 *   - `queue-row-facts.test.ts` (all seven cases, both width loops and the fact rows).
 *
 * One browser is shared by the file; every case gets its own freshly seeded board, server and
 * page, and a temp bus directory of its own is removed after the case.
 */

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, beforeAll, beforeEach, describe, test } from "bun:test";
import { type Browser, expect, type Page } from "@playwright/test";
import type { Actor } from "@gavin-hu/pi-bytefly/lib/record/board/contract.ts";
import {
	BUS_DIR_NAME,
	HOSTS_DIR_NAME,
	MAIL_DIR_NAME,
	MEMBERS_DIR_NAME,
} from "@gavin-hu/pi-bytefly/lib/record/session/layout.ts";
import type { RosterSession } from "@gavin-hu/pi-bytefly/lib/record/session/roster.ts";
import { UNTOUCHED_MS } from "@gavin-hu/pi-bytefly-team/extensions/team/board/round.ts";
import { BOARD_CSS } from "@gavin-hu/pi-bytefly-team/extensions/team/view/styles.ts";
import { NOW, openTeamBoard, type PageDisplay, type TeamBoardSession } from "../../fixtures/board.ts";
import {
	advance,
	CORE,
	LEAD,
	seedWorkingBoard,
	TEST_CONTRACT,
	untouchedExecution,
} from "../../fixtures/board-fixture.ts";
import { filedBy, landMessage, writeBusRecord } from "../../fixtures/bus.ts";
import { findChrome, launchChrome } from "../../fixtures/chrome.ts";
import { type Doc, type ElementLike, drawn } from "../../fixtures/dom.ts";
import { TeamPage } from "../../pages/team.page.ts";
import { HOOK_TIMEOUT_MS } from "../../playwright.config.ts";

const chrome = findChrome();

/** A node with the children the ask-row reads query. */
interface AskNode extends ElementLike {
	querySelector(selector: string): ElementLike | null;
}

/** One ask row's facts, read once. */
interface AskRow {
	card: string;
	pill: string;
	said: string;
	hover: string;
	stamp: string;
	tone: string;
	dot: string;
}

/** Every ask row on the page, tied to its card the way the page ties it. */
async function readAsks(page: Page): Promise<AskRow[]> {
	return page.locator("#team-asks .board-queue__row").evaluateAll((nodes) =>
		Array.from(nodes as unknown as ArrayLike<AskNode>, (row) => {
			const described = row.querySelector(".bf-row__title")?.getAttribute("aria-describedby") ?? "";
			const why = row.querySelector(".board-queue__why");
			return {
				card: described.replace("team-why-", ""),
				pill: row.querySelector(".bf-tag")?.textContent ?? "",
				said: why?.textContent ?? "",
				hover: why?.getAttribute("title") ?? "",
				stamp: row.querySelector(".board-stamp")?.textContent ?? "",
				tone: row.getAttribute("data-tone") ?? "",
				dot: row.querySelector(".board-dot")?.getAttribute("data-state") ?? "",
			};
		}),
	);
}

/** One head as the browser draws it: its box, its inks, its mark and its rule. */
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

interface HeadNode {
	textContent: string | null;
	nextElementSibling: HeadNode | null;
	getBoundingClientRect(): { y: number; bottom: number; width: number; height: number };
	querySelector(selector: string): HeadNode | null;
}

async function heads(page: Page, selector: string): Promise<Head[]> {
	return page.locator(selector).evaluateAll((nodes) =>
		Array.from(nodes as unknown as ArrayLike<HeadNode>, (head) => {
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
		}),
	);
}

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

/** The sliver of an element the queue-fact geometry reads. */
interface Boxed {
	getBoundingClientRect(): { x: number; top: number; width: number; height: number };
	querySelector(selector: string): Boxed | null;
	textContent: string | null;
	getAttribute?(name: string): string | null;
}

interface Facts {
	card: string;
	row: { w: number; h: number };
	why: { x: number; w: number; h: number } | null;
	sizes: { pill: string; kind: string; why: string; owner: string; stamp: string };
}

async function factsOf(page: Page): Promise<Facts[]> {
	return page.locator("#board-band .board-queue__row").evaluateAll((nodes) => {
		const style = (globalThis as unknown as { getComputedStyle(n: unknown): { fontSize: string } }).getComputedStyle;
		const box = (node: Boxed) => node.getBoundingClientRect();
		const round = (value: number) => Math.round(value * 10) / 10;
		return Array.from(nodes as unknown as ArrayLike<Boxed>, (row) => {
			const why = row.querySelector(".board-queue__why");
			const size = (selector: string) => {
				const found = row.querySelector(selector);
				return found === null ? "" : style(found).fontSize;
			};
			return {
				card: (row.querySelector(".bf-row__title")?.getAttribute?.("aria-describedby") ?? "").replace("team-why-", ""),
				row: { w: round(box(row).width), h: round(box(row).height) },
				why:
					why === null ? null : { x: Math.round(box(why).x), w: Math.round(box(why).width), h: round(box(why).height) },
				sizes: {
					pill: size(".bf-tag"),
					kind: size(".bf-row__kind"),
					why: size(".board-queue__why"),
					owner: size(".board-owner"),
					stamp: size(".board-stamp"),
				},
			};
		});
	});
}

/** The roster the team ink cases draw: peers and the lead-bearing session, besides the cards' owners. */
const INK_ROSTER = (now: number): RosterSession[] => [
	{ id: "s-peer", label: "billing-peer", mode: "tui", lastSeen: now - 20_000, mail: 0 },
	{ id: "s-core", label: "billing-core-renamed", mode: "tui", lastSeen: now - 5_000, mail: 0 },
	{ id: "s-lead", label: "billing-lead", mode: "tui", lastSeen: now, mail: 0 },
];

const INK_DISPLAY: PageDisplay = {
	repo: "my-pi-agent",
	root: "/Users/someone/my-pi-agent",
	where: "~/.pi/agent/board/team-ink",
};

describe.skipIf(chrome === undefined)("the Team tab in headless Chrome", () => {
	let browser: Browser;

	beforeAll(async () => {
		browser = await launchChrome(chrome ?? "");
	}, HOOK_TIMEOUT_MS);

	afterAll(async () => {
		await browser?.close();
	}, HOOK_TIMEOUT_MS);

	describe("the Team tab's ink", () => {
		let session: TeamBoardSession;

		beforeEach(async () => {
			session = await openTeamBoard(browser, {
				now: () => NOW,
				seed: seedWorkingBoard,
				roster: INK_ROSTER,
				names: new Map([["billing-peer", "tom"]]),
				display: INK_DISPLAY,
			});
		}, HOOK_TIMEOUT_MS);

		afterEach(async () => {
			await session?.close();
		}, HOOK_TIMEOUT_MS);

		test("reads a session by the team's word, and keeps its address as the title", async () => {
			const page = session.page.page;
			const team = new TeamPage(page);
			await team.openRoster();
			const nameNodes = team.fleet().locator(".board-agent__name");
			await expect(nameNodes).toHaveCount(5);
			await expect(team.agents().first()).toBeVisible();
			const names = await nameNodes.evaluateAll((nodes) =>
				Array.from(nodes as unknown as ArrayLike<ElementLike>, (node) => [
					node.textContent,
					node.getAttribute("title"),
				]),
			);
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
			const page = session.page.page;
			const team = new TeamPage(page);
			await team.openRoster();
			await expect(team.agentsCaption()).toBeVisible();
			await expect(team.agents().first()).toBeVisible();
			await expect(team.queueRows().first()).toBeVisible();
			await expect(page.locator("#board-lanes .board-row").first()).toBeVisible();
			await drawn(page);
			const census = await page.evaluate(() => {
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
				for (const host of ["#board-band", "#board-fleet", "#board-desk"]) {
					const root = document.querySelector(host) as unknown as {
						querySelectorAll(selector: string): ArrayLike<ElementLike>;
					} | null;
					if (root === null) throw new Error(`the round has no ${host}`);
					for (const node of Array.from(root.querySelectorAll("*"))) {
						const element = node as unknown as { tagName: string; className: string };
						const name = `${element.tagName.toLowerCase()}${element.className ? "." + String(element.className).trim().split(/\s+/).join(".") : ""}`;
						const style = computed(node);
						if (style.borderBottomStyle !== "none" && Number.parseFloat(style.borderBottomWidth) > 0) {
							bottoms.push(name);
						}
						if (style.borderLeftStyle !== "none" && Number.parseFloat(style.borderLeftWidth) > 0) {
							lefts.push(name);
						}
					}
				}
				const homes = [
					["board-agent", "#board-fleet"],
					["board-queue__row", "#board-band"],
					["board-row", "#board-lanes"],
					["board-mail", "#board-desk"],
				];
				const rows: Record<string, number> = {};
				for (const [family, host] of homes) rows[family] = document.querySelectorAll(`${host} .${family}`).length;
				return { bottoms, lefts, rows };
			});
			for (const family of ["board-agent", "board-queue__row", "board-row"]) {
				expect(census.rows[family] ?? 0, family).toBeGreaterThan(0);
			}
			expect(census.bottoms.filter((name) => name.includes(".bf-row"))).toEqual([]);
			expect(census.lefts).toEqual([]);
		});

		test("draws the board's lane head as its own caption, so a tab switch moves nothing", async () => {
			const page = session.page.page;
			const team = new TeamPage(page);
			await session.page.switchView("works");
			await expect(page.locator(".board-lane .board-row").first()).toBeVisible();
			await expect(team.queueCaption()).toBeVisible();
			await drawn(page);
			const lanes = await heads(page, ".board-lane .bf-lane__head");
			expect(lanes).toHaveLength(5);
			const laneBelow = await below(page, '.board-lane[data-lane="backlog"] .bf-lane__head');
			const band = await heads(page, '#board-band .board-team__column[data-column="active"] > .bf-section__cap');
			const bandBelow = await below(page, '#board-band .board-team__column[data-column="active"] > .bf-section__cap');
			await session.page.switchView("mails");
			await expect(session.page.viewPanel("mails")).toBeVisible();
			await expect(page.locator("#board-view-panel-mails:not([hidden]) #board-desk-list")).toBeVisible();
			await drawn(page);
			expect(BOARD_CSS).toContain(".board-desk__head{position:sticky;top:0;");
			expect(BOARD_CSS).toContain("border-bottom:2px solid var(--lane-role,var(--border))");
			expect(new Set(lanes.map((head) => JSON.stringify(head))).size, "the lane heads disagree").toBe(1);
			for (const head of band) expect(head).toEqual(lanes[0]);
			expect(lanes[0]?.mark).toBe("\u25a0");
			expect(lanes[0]?.markWidth).toBeGreaterThan(4);
			expect(laneBelow).toBe(8);
			expect(bandBelow).toBe(laneBelow);
		});

		test("leaves one card one ground: the swimlane's, and no paper of the queue's own", async () => {
			const page = session.page.page;
			const team = new TeamPage(page);
			await session.page.switchView("works");
			await expect(team.queueRows().first()).toBeVisible();
			await expect(page.locator("#board-lanes .bf-lane .board-row").first()).toBeVisible();
			await drawn(page);
			const paint = await page.evaluate(() => {
				const document = (globalThis as unknown as { document: Doc }).document;
				const computed = (globalThis as unknown as { getComputedStyle(node: ElementLike): { backgroundColor: string } })
					.getComputedStyle;
				const paper = (node: ElementLike) => computed(node).backgroundColor;
				const rows = Array.from(
					document.querySelectorAll("#board-band .board-queue__row") as unknown as ArrayLike<
						ElementLike & { querySelector(selector: string): ElementLike | null }
					>,
				).map((node) => {
					const described = node.querySelector(".bf-row__title")?.getAttribute("aria-describedby") ?? "";
					return { card: described.replace("team-why-", ""), paper: paper(node) };
				});
				const cards = Array.from(document.querySelectorAll("#board-lanes .bf-lane .board-row")).map((node) => ({
					card: node.getAttribute("data-card"),
					paper: paper(node),
				}));
				const shared = rows.find((row) => cards.some((card) => card.card === row.card)) ?? null;
				const pill = document.querySelector("#board-band .board-queue__row .bf-tag");
				return {
					row: shared,
					card: shared === null ? null : (cards.find((card) => card.card === shared.card) ?? null),
					pill: {
						text: pill?.textContent ?? "",
						classes: (pill as unknown as { className: string })?.className ?? "",
					},
				};
			});
			expect(paint.card).not.toBeNull();
			expect(paint.row?.paper).toBe("rgba(0, 0, 0, 0)");
			expect(paint.card?.paper).not.toBe(paint.row?.paper);
			expect(paint.pill.text).toBe("needs approval");
			expect(paint.pill.classes).toContain("bf-tone--warn");
		});

		test("titles the band for its reader: the seat's session reads Needs you, every other Waiting", async () => {
			const page = session.page.page;
			const team = new TeamPage(page);
			await expect(team.queueCaption()).toBeVisible();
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
			expect(read.unnamed).toContain("Waiting");
			expect(read.holder).toContain("Needs you");
			expect(read.other).toContain("Waiting");
		});
	});

	describe("the Agents column's own facts", () => {
		const ROW: Actor = { id: "s-lead", label: "ops-lead" };
		const PEER: Actor = { id: "s-peer", label: "ops-peer" };
		const roster = (now: number): RosterSession[] => [
			{ id: "s-peer", label: "ops-peer", mode: "tui", lastSeen: now - 20_000, mail: 0 },
			{ id: "s-core", label: "ops-core", mode: "tui", lastSeen: now - 5_000, mail: 0 },
			{ id: "s-lead", label: "ops-lead", mode: "tui", lastSeen: now, mail: 0 },
		];
		let session: TeamBoardSession;

		beforeEach(async () => {
			session = await openTeamBoard(browser, {
				now: () => NOW,
				seed: seedWorkingBoard,
				roster,
				display: {
					repo: "my-pi-agent",
					root: "/Users/someone/my-pi-agent",
					where: "~/.pi/agent/board/roster",
				},
			});
		}, HOOK_TIMEOUT_MS);

		afterEach(async () => {
			await session?.close();
		}, HOOK_TIMEOUT_MS);

		test("says what a parked card waits on, and says nothing for a card that is only unsigned", async () => {
			const why = "the schema owner has not answered the retry question";
			const parked = await session.store.create({ title: "Parked on a decision", paths: [] }, ROW, NOW);
			await session.mutate(parked.id, { kind: "claim" }, ROW, NOW);
			await session.mutate(parked.id, { kind: "move", lane: "blocked", why, reason: "judgment" }, ROW, NOW);
			const page = session.page.page;
			const team = new TeamPage(page);
			await team.openRoster();
			await expect(team.agents().first()).toBeVisible();
			await expect(team.fleet().locator(".board-team__mission-why")).toBeVisible();
			const lines = await team
				.fleet()
				.locator(".board-team__mission")
				.evaluateAll((nodes) =>
					Array.from(nodes as unknown as ArrayLike<AskNode>, (node) => ({
						lane: node.getAttribute("data-lane"),
						why: node.querySelector(".board-team__mission-why")?.textContent ?? "",
					})),
				);
			expect(lines.filter((line) => line.why !== "")).toEqual([{ lane: "blocked", why }]);
		});

		test("names two sessions whose cards walk the same paths, on both rows", async () => {
			const mine = await session.store.create({ title: "Surface table", paths: ["lib/surface"] }, ROW, NOW);
			await session.mutate(mine.id, { kind: "claim" }, ROW, NOW);
			const theirs = await session.store.create({ title: "Web under it", paths: ["lib/surface/web"] }, ROW, NOW);
			await session.mutate(theirs.id, { kind: "claim" }, PEER, NOW);
			const page = session.page.page;
			const team = new TeamPage(page);
			await team.openRoster();
			await expect(team.agents().first()).toBeVisible();
			const clashTags = team.fleet().locator('.bf-tag[title^="Another session here holds"]');
			await expect(clashTags).toHaveCount(2);
			const chips = await clashTags.evaluateAll((nodes) =>
				Array.from(nodes as unknown as ArrayLike<ElementLike>, (node) => node.getAttribute("title") ?? ""),
			);
			const named = chips.filter((title) => title.includes("#" + mine.id) || title.includes("#" + theirs.id));
			expect(named.length).toBe(2);
			expect(named.some((title) => title.includes("#" + theirs.id))).toBe(true);
			expect(named.some((title) => title.includes("#" + mine.id))).toBe(true);
		});

		test("lists sessions only: a machine is a line under the roster, never a row", async () => {
			const page = session.page.page;
			const team = new TeamPage(page);
			await team.openRoster();
			await expect(team.agents().first()).toBeVisible();
			await expect(page.locator("li[data-host]")).toHaveCount(0);
			await expect(team.rosterElsewhere()).toHaveCount(0);
		});

		test("reports the sheet's state on the button that opens it", async () => {
			const page = session.page.page;
			const team = new TeamPage(page);
			await expect(team.presence()).toHaveAttribute("aria-expanded", "false");
			await team.openRoster();
			await expect(team.rosterSheet()).toBeVisible();
			await expect(team.presence()).toHaveAttribute("aria-expanded", "true");
			await team.closeRoster();
			await expect(team.presence()).toHaveAttribute("aria-expanded", "false");
		});
	});

	describe("the Team tab's other machines", () => {
		const HERE = "aaaaaaaaaaaaaaa1";
		const STUDIO = "bbbbbbbbbbbbbbb2";
		const RIG = "ccccccccccccccc3";
		const HOUR = 60 * 60 * 1_000;
		const BUS_NOW = 1_700_000_000_000;
		let session: TeamBoardSession;
		let busRoot = "";

		function busWithStudio(now: number): { root: string; bus: string } {
			const root = mkdtempSync(join(tmpdir(), "web-e2e-machines-"));
			const bus = join(root, BUS_DIR_NAME);
			mkdirSync(join(bus, MEMBERS_DIR_NAME), { recursive: true });
			mkdirSync(join(bus, MAIL_DIR_NAME), { recursive: true });
			mkdirSync(join(bus, HOSTS_DIR_NAME), { recursive: true });
			writeFileSync(
				join(bus, MEMBERS_DIR_NAME, "s-there.json"),
				JSON.stringify({
					id: "s-there",
					label: "billing-api",
					mode: "tui",
					pid: 0,
					cwd: "/repo",
					repoRoot: "/repo",
					startedAt: now - 600_000,
					lastSeen: now - 60_000,
					host: STUDIO,
					watching: { armed: true, wake: true },
				}),
			);
			writeFileSync(
				join(bus, HOSTS_DIR_NAME, `${STUDIO}.json`),
				JSON.stringify({ host: STUDIO, name: "studio", lastSeen: now - 3 * HOUR }),
			);
			writeFileSync(
				join(bus, HOSTS_DIR_NAME, `${RIG}.json`),
				JSON.stringify({ host: RIG, name: "rig", lastSeen: now - 2 * HOUR }),
			);
			return { root, bus };
		}

		beforeEach(async () => {
			const built = busWithStudio(BUS_NOW);
			busRoot = built.root;
			try {
				session = await openTeamBoard(browser, {
					now: () => BUS_NOW,
					seed: seedWorkingBoard,
					bus: built.bus,
					host: HERE,
				});
			} catch (error) {
				rmSync(busRoot, { recursive: true, force: true });
				busRoot = "";
				throw error;
			}
		}, HOOK_TIMEOUT_MS);

		afterEach(async () => {
			await session?.close();
			if (busRoot !== "") rmSync(busRoot, { recursive: true, force: true });
			busRoot = "";
		}, HOOK_TIMEOUT_MS);

		test("says which machine a session is on, and keeps the machine off the roster", async () => {
			const page = session.page.page;
			const team = new TeamPage(page);
			await team.openRoster();
			const api = team.agent("billing-api");
			await expect(api).toBeVisible();
			await expect(api).toContainText("on studio");
			await expect(team.agents().filter({ hasText: "another machine" })).toHaveCount(0);
			await expect(page.locator("li[data-host]")).toHaveCount(0);
			await expect(team.rosterElsewhere()).toBeVisible();
			await expect(team.rosterElsewhere()).toContainText("rig");
			expect((await team.rosterElsewhere().textContent()) ?? "").toMatch(/\d/);
		});
	});

	describe("a session's name, on every surface that prints one", () => {
		const NAME = "kate";
		const ADDRESS = CORE.label;
		let session: TeamBoardSession;
		let busRoot = "";
		let heldByName = "";

		beforeEach(async () => {
			heldByName = "";
			busRoot = mkdtempSync(join(tmpdir(), "web-e2e-names-"));
			try {
				writeBusRecord(busRoot, { id: String(LEAD.id ?? LEAD.label), label: LEAD.label, lastSeen: NOW });
				writeBusRecord(busRoot, { id: String(CORE.id ?? CORE.label), label: ADDRESS, lastSeen: NOW });
				const message = filedBy(LEAD, NOW - 60_000, {
					id: "m-hand",
					to: CORE.id ?? ADDRESS,
					toLabel: ADDRESS,
					kind: "handoff",
					text: "the gateway is yours",
				});
				await landMessage(busRoot, message, NOW - 60_000);
				session = await openTeamBoard(browser, {
					now: () => NOW,
					seed: async (store, at) => {
						await seedWorkingBoard(store, at);
						const card = await store.create({ title: "Claimed by name", paths: ["src/named"] }, LEAD, at);
						const claimed = await store.mutate(card.id, { kind: "claim" }, { label: NAME }, at);
						if (!claimed.ok) throw new Error(claimed.error);
						heldByName = card.id;
					},
					names: new Map([[ADDRESS, NAME]]),
					bus: busRoot,
				});
			} catch (error) {
				rmSync(busRoot, { recursive: true, force: true });
				busRoot = "";
				throw error;
			}
		}, HOOK_TIMEOUT_MS);

		afterEach(async () => {
			await session?.close();
			if (busRoot !== "") rmSync(busRoot, { recursive: true, force: true });
			busRoot = "";
			heldByName = "";
		}, HOOK_TIMEOUT_MS);

		test("draws the lane row's holder by the team's name, with the address on the hover", async () => {
			const page = session.page.page;
			const owner = page.locator("#lane-execute .bf-row .board-row__owner");
			await expect(owner).toBeVisible();
			await expect(owner).toHaveText(NAME);
			await expect(owner).toHaveAttribute("title", `Addressed as ${ADDRESS} on the bus.`);
		});

		test("keeps the address on the hover when the card recorded the team's word alone", async () => {
			const page = session.page.page;
			const owner = page.locator(`[data-card="${heldByName}"] .board-row__owner`);
			await expect(owner).toBeVisible();
			await expect(owner).toHaveText(NAME);
			await expect(owner).toHaveAttribute("title", `Addressed as ${ADDRESS} on the bus.`);
		});

		test("draws the card dialog's holder the same way", async () => {
			const page = session.page.page;
			await expect(page.locator("#lane-execute .bf-row__title")).toBeVisible();
			await page.locator("#lane-execute .bf-row__title").click();
			await expect(session.page.dialog()).toBeVisible();
			const owner = page.locator("#card-dialog-owner");
			await expect(owner).toContainText(NAME);
			await expect(owner).not.toContainText(ADDRESS);
			await expect(owner.locator("[title]").first()).toHaveAttribute("title", new RegExp(ADDRESS));
			await page.keyboard.press("Escape");
			await expect(session.page.dialog()).toBeHidden();
		});

		test("names the mail's recipient by the team's name, and keeps the address on its hover", async () => {
			const page = session.page.page;
			const thread = page.locator('#board-desk-list [data-thread="none"]');
			await expect(thread).toBeAttached();
			await session.page.switchView("mails");
			await expect(session.page.viewPanel("mails")).toBeVisible();
			await thread.click();
			const to = page.locator("#board-desk-read .board-mail__to");
			await expect(to).toBeVisible();
			await expect(to).toHaveText(NAME);
			await expect(to).toHaveAttribute("title", `Addressed to ${NAME} (${ADDRESS}).`);
			await expect(page.locator("#board-desk-read .board-mail__from")).toHaveText(LEAD.label);
		});
	});

	describe("a card's holder, as the roster names it", () => {
		const NAME = "tom";
		const roster = (at: number): RosterSession[] => [
			{ id: "s-tom", label: "billing-core", mode: "tui", lastSeen: at, turnAt: at, mail: 0 },
			{ id: "s-sam", label: "ops-dead", mode: "tui", lastSeen: at - 5_000, pid: 999_999_998, mail: 0 },
		];
		const names = new Map([
			["billing-core", NAME],
			["ops-dead", "sam"],
		]);
		let session: TeamBoardSession;
		let seeded = { quiet: "", signing: "", dead: "" };

		beforeEach(async () => {
			seeded = { quiet: "", signing: "", dead: "" };
			session = await openTeamBoard(browser, {
				now: () => NOW,
				roster,
				names,
				seed: async (store, at) => {
					const quiet = await untouchedExecution(store, { label: NAME }, at - UNTOUCHED_MS - 6 * 60_000);
					const record = "~/.pi/agent/plans/8872d3adda0e/signed.md";
					const plan = await store.create({ title: "Contract nobody read", paths: ["src/plan"] }, LEAD, at);
					const owner = { label: NAME };
					const claimed = await store.mutate(plan.id, { kind: "claim" }, owner, at);
					if (!claimed.ok) throw new Error(claimed.error);
					const contract = await store.mutate(
						plan.id,
						{ kind: "contract", artifact: { record }, ...TEST_CONTRACT },
						owner,
						at + 1,
					);
					if (!contract.ok) throw new Error(contract.error);
					const gone = await store.create({ title: "Held by a dead name", paths: ["src/dead"] }, LEAD, at);
					const held = await store.mutate(gone.id, { kind: "claim" }, { label: "sam" }, at);
					if (!held.ok) throw new Error(held.error);
					seeded = { quiet: quiet.id, signing: plan.id, dead: gone.id };
				},
			});
		}, HOOK_TIMEOUT_MS);

		afterEach(async () => {
			await session?.close();
		}, HOOK_TIMEOUT_MS);

		test("does not chase a holder the page knows by name, and draws the row's state beside it", async () => {
			const page = session.page.page;
			const team = new TeamPage(page);
			await expect(team.askRow(seeded.signing)).toBeVisible();
			const seen = await readAsks(page);
			expect(seen.find((row) => row.card === seeded.signing)?.dot).toBe("live");
			expect(seen.map((row) => row.card)).not.toContain(seeded.quiet);
			expect(seen.map((row) => row.card)).toContain(seeded.signing);
			await expect(team.askRow(seeded.quiet)).toHaveCount(0);
		});

		test("frees a card held by a name whose process is dead, and says so in that word", async () => {
			const page = session.page.page;
			const team = new TeamPage(page);
			await expect(team.askRow(seeded.dead)).toBeVisible();
			const seen = await readAsks(page);
			expect(seen.map((row) => row.card)).toContain(seeded.dead);
			expect(seen.find((row) => row.card === seeded.dead)?.said).toBe("sam is not running \u2014 the card is free");
		});
	});

	describe("a presented card's ask row", () => {
		const HOLDER: Actor = { id: "s-holder", label: "billing-core" };
		const SENTENCE = "presented by billing-core \u2014 a person signs";
		let planned = "";
		let executing = "";
		let session: TeamBoardSession;

		beforeEach(async () => {
			planned = "";
			executing = "";
			session = await openTeamBoard(browser, {
				now: () => NOW,
				seed: async (store, now) => {
					const card = await store.create({ title: "Presented for approval", paths: ["src/plan"] }, HOLDER, now);
					planned = String(card.id);
					const artifact = { record: `${card.id}.md` };
					const claim = await store.mutate(card.id, { kind: "claim" }, HOLDER, now);
					if (!claim.ok) throw new Error(claim.error);
					const contract = await store.mutate(card.id, { kind: "contract", artifact, ...TEST_CONTRACT }, HOLDER, now);
					if (!contract.ok) throw new Error(contract.error);
					const asked = await store.mutate(card.id, { kind: "present", sign: "approve", artifact }, HOLDER, now);
					if (!asked.ok) throw new Error(asked.error);
					const running = await store.create(
						{ title: "Presented for its spot-check", paths: ["src/run"] },
						HOLDER,
						now,
					);
					executing = String(running.id);
					await advance(store, running.id, "execute", { owner: HOLDER }, now);
					const reviewed = await store.mutate(running.id, { kind: "present", sign: "review" }, HOLDER, now);
					if (!reviewed.ok) throw new Error(reviewed.error);
				},
			});
		}, HOOK_TIMEOUT_MS);

		afterEach(async () => {
			await session?.close();
		}, HOOK_TIMEOUT_MS);

		test("prints the reason's sentence in both lanes a request is made in", async () => {
			const page = session.page.page;
			const team = new TeamPage(page);
			for (const id of [planned, executing]) {
				const row = team.askRow(id);
				await expect(row, `the column drew no ask about card ${id}`).toBeVisible();
				await expect(row.locator(".bf-tag"), `pill for card ${id}`).toHaveText("presented");
				await expect(row.locator(".board-queue__why"), `sentence for card ${id}`).toHaveText(SENTENCE);
				await expect(row.locator(".board-queue__why"), `hover for card ${id}`).toHaveAttribute("title", SENTENCE);
			}
		});

		test("prints no ask row an object", async () => {
			const page = session.page.page;
			const team = new TeamPage(page);
			await expect(team.queueRows().first()).toBeVisible();
			const said = await page.locator("#team-asks .board-queue__why").allTextContents();
			expect(said.length).toBeGreaterThan(0);
			expect(said.filter((text) => text.includes("[object Object]"))).toEqual([]);
			expect(said.filter((text) => text.trim() === "")).toEqual([]);
		});
	});

	describe("the Needs you column", () => {
		const roster = (now: number): RosterSession[] => [
			{ id: "s-lead", label: LEAD.label, mode: "tui", lastSeen: now, mail: 0 },
			{ id: "s-core", label: "billing-core", mode: "tui", lastSeen: now, mail: 0 },
			{ id: "s-gone", label: "ops-gone", mode: "tui", lastSeen: now - 5_000, pid: 999_999_998, mail: 0 },
		];

		async function unreadContract(session: TeamBoardSession, index: number): Promise<void> {
			const owner: Actor = { id: "s-unread-" + index, label: "unread-" + index };
			const record = "~/.pi/agent/plans/8872d3adda0e/unread-" + index + ".md";
			const card = await session.store.create(
				{ title: "Unread contract " + index, paths: ["src/unread"] },
				LEAD,
				NOW + index,
			);
			const claim = await session.store.mutate(card.id, { kind: "claim" }, owner, NOW + index);
			if (!claim.ok) throw new Error(claim.error);
			const contract = await session.store.mutate(
				card.id,
				{ kind: "contract", artifact: { record }, ...TEST_CONTRACT },
				owner,
				NOW + index,
			);
			if (!contract.ok) throw new Error(contract.error);
		}

		describe("over the working board", () => {
			let session: TeamBoardSession;

			beforeEach(async () => {
				session = await openTeamBoard(browser, {
					now: () => NOW,
					roster,
					seed: seedWorkingBoard,
				});
			}, HOOK_TIMEOUT_MS);

			afterEach(async () => {
				await session?.close();
			}, HOOK_TIMEOUT_MS);

			test("draws each ask once, under one caption and one list", async () => {
				const page = session.page.page;
				const team = new TeamPage(page);
				await expect(team.queueRows().first()).toBeVisible();
				const asked = (await readAsks(page)).map((row) => row.card);
				expect(asked).not.toContain("");
				expect(new Set(asked).size).toBe(asked.length);
				expect(asked.length).toBeGreaterThan(0);
				await expect(team.queueCaption()).toBeVisible();
				await expect(team.queueCaption()).toContainText("Waiting");
				await expect(team.queueCaption()).not.toContainText("Needs you");
				await expect(team.queueCaption()).not.toContainText("Unclaimed");
				await expect(team.queueCaption()).not.toContainText("Stalled");
				await expect(team.queueRows()).toHaveCount(asked.length);
			});

			test("files only the moves the seat can finish, and says each in a pill", async () => {
				const page = session.page.page;
				const team = new TeamPage(page);
				await expect(team.queueRows().first()).toBeVisible();
				const filed = await readAsks(page);
				expect(filed.map((row) => row.pill).sort()).toEqual(["needs approval", "owner gone"]);
				expect(filed.map((row) => row.tone).sort()).toEqual(["danger", "warn"]);
				const held = new Map((await session.store.list()).map((card) => [String(card.id), card]));
				expect(filed.map((row) => row.card)).not.toContain("");
				expect(new Set(filed.map((row) => row.card)).size).toBe(filed.length);
				expect(filed.filter((row) => !held.has(row.card))).toEqual([]);
				for (const row of filed) expect(held.get(row.card)?.owner?.label).not.toBe(LEAD.label);
				const said = await page
					.locator("#team-asks .board-queue__why")
					.evaluateAll((nodes) =>
						Array.from(nodes as unknown as ArrayLike<ElementLike>, (node) => node.textContent ?? ""),
					);
				for (const sentence of ["nobody holds it", "no contract yet", "no spot-check yet", "waits on"]) {
					expect(
						said.some((text) => text.includes(sentence)),
						sentence,
					).toBe(false);
				}
			});

			test("asks for a silent execution, and not for one being written to", async () => {
				const page = session.page.page;
				const team = new TeamPage(page);
				await expect(team.queueRows().first()).toBeVisible();
				const asking = (await readAsks(page)).map((row) => row.card);
				const writing = (await session.store.list())
					.filter((card) => card.lane === "execute" && NOW - card.updatedAt < UNTOUCHED_MS)
					.map((card) => String(card.id));
				expect(writing.length).toBeGreaterThan(0);
				expect(asking.length).toBeGreaterThan(0);
				expect(asking.filter((id) => writing.includes(id))).toEqual([]);
				const quiet = await untouchedExecution(
					session.store,
					{ id: "s-silent", label: "silent-holder" },
					NOW - UNTOUCHED_MS - 6 * 60_000,
				);
				const row = team.askRow(quiet.id);
				await expect(row).toBeVisible();
				await expect(row.locator(".bf-tag")).toHaveText("untouched");
				await expect(row.locator(".board-queue__why")).toHaveText(/^last write \d+[a-z]+( \d+[a-z]+)? ago$/);
				await expect(row).toHaveAttribute("data-tone", "dim");
				await expect(row.locator(".board-stamp")).toHaveCount(0);
				expect(quiet.at).toBeLessThan(NOW - UNTOUCHED_MS);
			});

			test("folds the list at five rows, and says how many are behind the control", async () => {
				const page = session.page.page;
				const team = new TeamPage(page);
				await expect(team.queueRows().first()).toBeVisible();
				await expect(team.queueFold()).toHaveCount(0);
				const before = await team.queueRows().count();
				for (let index = 0; index < 6; index++) await unreadContract(session, index);
				const behind = before + 6 - 5;
				const fold = team.queueFold();
				await expect(fold).toBeVisible();
				await expect(fold).toHaveText("Show " + behind + " more");
				await expect(team.queueRows()).toHaveCount(5);
				const described = await page.locator("#team-asks .board-queue__row").evaluateAll((nodes) => {
					const document = (globalThis as unknown as { document: { getElementById(id: string): ElementLike | null } })
						.document;
					return Array.from(nodes as unknown as ArrayLike<AskNode>, (row) => {
						const id = row.querySelector(".bf-row__title")?.getAttribute("aria-describedby") ?? "";
						return { row: id.replace("team-why-", ""), id, said: document.getElementById(id)?.textContent ?? "" };
					});
				});
				expect(described.length).toBe(5);
				for (const row of described) expect(row.id).toBe("team-why-" + row.row);
				expect(described[0]?.said).toBe("ops-gone is not running \u2014 the card is free");
				for (const row of described.slice(1)) {
					expect(row.said).toBe("contract ready \u2014 needs approval \u00b7 a person");
				}
				await fold.click();
				await expect(team.queueRows()).toHaveCount(before + 6);
				await expect(fold).toHaveText("Show fewer");
				await fold.click();
				await expect(team.queueRows()).toHaveCount(5);
			});
		});

		describe("over a quiet board", () => {
			let session: TeamBoardSession;

			beforeEach(async () => {
				session = await openTeamBoard(browser, {
					now: () => NOW,
					seed: async (store, now) => {
						await store.create({ title: "Pool card one", paths: ["src/pool"] }, LEAD, now);
						await store.create({ title: "Pool card two", paths: ["src/pool"] }, LEAD, now);
						const card = await store.create({ title: "Fresh plan", paths: ["src/plan"] }, LEAD, now);
						const claimed = await store.mutate(
							card.id,
							{ kind: "claim" },
							{ id: "s-core", label: "billing-core" },
							now,
						);
						if (!claimed.ok) throw new Error(claimed.error);
					},
				});
			}, HOOK_TIMEOUT_MS);

			afterEach(async () => {
				await session?.close();
			}, HOOK_TIMEOUT_MS);

			test("says a column with nothing to sign in one sentence", async () => {
				const page = session.page.page;
				const team = new TeamPage(page);
				await expect(team.queuePane()).toBeVisible();
				await expect(team.queueRows()).toHaveCount(0);
				await expect(team.queueEmpty()).toHaveText("nothing to sign");
			});
		});
	});

	describe("the ask row's facts", () => {
		const roster = (now: number): RosterSession[] => [
			{ id: "s-lead", label: LEAD.label, mode: "tui", lastSeen: now, mail: 0 },
			{ id: "s-core", label: CORE.label, mode: "tui", lastSeen: now, mail: 0 },
			{ id: "s-quiet", label: "ops-quiet", mode: "tui", lastSeen: now - 42 * 60_000, mail: 0 },
			{ id: "s-gone", label: "ops-gone", mode: "tui", lastSeen: now - 5_000, pid: 999_999_998, mail: 0 },
		];
		let session: TeamBoardSession;

		beforeEach(async () => {
			session = await openTeamBoard(browser, {
				now: () => NOW,
				seed: seedWorkingBoard,
				roster,
			});
		}, HOOK_TIMEOUT_MS);

		afterEach(async () => {
			await session?.close();
		}, HOOK_TIMEOUT_MS);

		for (const width of [1280, 1440] as const) {
			test(`sets one type on the facts line at ${width}`, async () => {
				const page = session.page.page;
				await expect(page.locator("#board-band .board-queue__row").first()).toBeVisible();
				await page.setViewportSize({ width, height: 900 });
				await drawn(page);
				const rows = await factsOf(page);
				expect(rows.length).toBeGreaterThan(1);
				for (const row of rows) {
					const sizes = Object.entries(row.sizes).filter(([, size]) => size !== "");
					expect(sizes.length, `card ${row.card}`).toBeGreaterThan(1);
					for (const [part, size] of sizes) expect(size, `card ${row.card} ${part}`).toBe("12px");
				}
				const reasons = rows.map((row) => (row.why === null ? 0 : row.why.h));
				expect(Math.max(...reasons), `a reason at most two lines at ${width}`).toBeLessThanOrEqual(33);
				const oneLine = rows.filter((row) => row.why !== null && row.why.h <= 16);
				if (oneLine.length === 0) return;
				const heights = [...new Set(oneLine.map((row) => row.row.h))];
				expect(Math.max(...heights) - Math.min(...heights), `one-line height spread at ${width}`).toBeLessThanOrEqual(
					1,
				);
				expect(Math.min(...heights), `one-line heights at ${width}`).toBeGreaterThanOrEqual(44);
			});

			test(`starts every reason at one x at ${width}`, async () => {
				const page = session.page.page;
				await expect(page.locator("#board-band .board-queue__row").first()).toBeVisible();
				await page.setViewportSize({ width, height: 900 });
				await drawn(page);
				const xs = (await factsOf(page)).flatMap((row) => (row.why === null ? [] : [row.why.x]));
				expect(xs.length).toBeGreaterThanOrEqual(2);
				expect(Math.max(...xs) - Math.min(...xs), `reason starts at ${width}`).toBeLessThanOrEqual(4);
			});
		}

		test("says the owner's state in the resolver's words, on both columns that print it", async () => {
			const page = session.page.page;
			await expect(page.locator("#board-band .board-owner").first()).toBeVisible();
			await expect(page.locator("#board-fleet .board-agent").first()).toBeAttached();
			const read = await page.evaluate(() => {
				const document = (globalThis as unknown as { document: Doc }).document;
				const text = (node: Boxed | null) => (node?.textContent ?? "").trim();
				const cells = Array.from(document.querySelectorAll("#board-band .board-queue__row .board-owner"), (node) => {
					const cell = node as unknown as Boxed;
					const dot = cell.querySelector(".board-dot");
					return {
						label: text(cell),
						state: dot?.getAttribute?.("data-state") ?? "",
						dotHidden: dot?.getAttribute?.("aria-hidden") ?? "",
						title: cell.getAttribute?.("title") ?? "",
						name: cell.getAttribute?.("aria-label") ?? "",
					};
				});
				const pills = Array.from(document.querySelectorAll("#board-fleet .board-agent"), (node) => {
					const card = node as unknown as Boxed;
					const pill = card.querySelector(".board-agent__state");
					return {
						who: text(card.querySelector(".board-agent__name")),
						state: pill?.getAttribute?.("data-state") ?? "",
						word: text(pill),
					};
				});
				const resolve = (globalThis as unknown as { bfBoard: { wordOf: (row: unknown) => { word: string } } }).bfBoard
					.wordOf;
				const word: Record<string, string> = {};
				for (const state of new Set([...cells.map((cell) => cell.state), ...pills.map((pill) => pill.state)])) {
					if (state !== "") word[state] = resolve({ state }).word;
				}
				return { word, cells, pills };
			});
			const owners = read.cells.filter((cell) => cell.state !== "");
			expect(owners.length, "owner cells carrying a dot").toBeGreaterThan(0);
			for (const cell of owners) {
				const state = read.word[cell.state];
				expect(state, `state ${cell.state} is in the published table`).toBeDefined();
				expect(cell.title, `title for ${cell.label}`).toBe(`${cell.label}, ${state}`);
				expect(cell.name, `accessible name for ${cell.label}`).toBe(`${cell.label}, ${state}`);
				expect(cell.dotHidden, `dot for ${cell.label}`).toBe("true");
			}
			expect(
				owners.some((cell) => read.word[cell.state] !== cell.state),
				"a word that is not its state's name",
			).toBe(true);
			expect(read.pills.length, "agent pills").toBeGreaterThan(1);
			for (const pill of read.pills) {
				const state = read.word[pill.state];
				expect(state, `agent state ${pill.state} is in the published table`).toBeDefined();
				expect(pill.word.startsWith(state), `${pill.who}: "${pill.word}" starts with "${state}"`).toBe(true);
			}
			const words = new Set(read.pills.map((pill) => read.word[pill.state]));
			expect(words.size, "the roster shows more than one state").toBeGreaterThan(1);
		});

		test("gives a phone the reason a full line", async () => {
			const page = session.page.page;
			await expect(page.locator("#board-band .board-queue__row").first()).toBeVisible();
			await page.setViewportSize({ width: 420, height: 900 });
			await drawn(page);
			const rows = await factsOf(page);
			const withReason = rows.filter((row) => row.why !== null);
			expect(withReason.length).toBeGreaterThan(1);
			for (const row of withReason) {
				expect(Math.abs((row.why?.w ?? 0) - row.row.w), `card ${row.card}`).toBeLessThanOrEqual(1);
			}
			const signature = rows.find((row) => row.sizes.kind !== "");
			expect(signature?.why?.h ?? 0).toBeLessThanOrEqual(16);
		});

		test("names the lane its card is in, in that lane's own word and colour", async () => {
			const page = session.page.page;
			await expect(page.locator("#board-band .board-queue__row").first()).toBeVisible();
			await drawn(page);
			const read = await page.evaluate(() => {
				const dom = globalThis as unknown as {
					document: Doc;
					getComputedStyle(n: unknown): { color: string };
				};
				const style = dom.getComputedStyle;
				const rows = Array.from(dom.document.querySelectorAll("#board-band .board-queue__row"), (node) => {
					const row = node as unknown as Boxed;
					const word = row.querySelector(".board-lane-word");
					if (word === null) return undefined;
					const lane = word.getAttribute?.("data-lane") ?? "";
					const head = dom.document.querySelector(`.bf-lane[data-lane="${lane}"]`) as unknown as Boxed | null;
					const label = head?.querySelector(".board-lane__toggle")?.textContent ?? "";
					const dot = head?.querySelector(".bf-lane__dot") ?? null;
					return {
						word: (word.textContent ?? "").trim(),
						label,
						wordColour: style(word).color,
						dotColour: dot === null ? "" : style(dot).color,
						focusable:
							word.getAttribute?.("tabindex") !== null || row.querySelector("button .board-lane-word") !== null,
					};
				});
				return rows.filter((each) => each !== undefined);
			});
			expect(read.length, "every ask row names its lane").toBeGreaterThan(0);
			for (const each of read) {
				if (each === undefined) continue;
				expect(each.word, "the row's word is the head's word").toContain(each.label);
				expect(each.wordColour, `${each.label} wears the lane's role`).toBe(each.dotColour);
				expect(each.focusable, `${each.label} is not focusable`).toBe(false);
			}
			expect(read.length, "more than one row names its lane").toBeGreaterThan(1);
		});
	});
});
