/**
 * The card face and the team surfaces it shares: the retired browser suites
 * `extensions/team/view/face.test.ts`, the browser half of `kind.test.ts`, `card-ring.test.ts`,
 * `path-holds.test.ts`, and `agent-age.test.ts`, carried on the web e2e fixture.
 *
 * Each case gets its own board, server and page in a single browser process per file.
 */

import { afterAll, afterEach, beforeAll, beforeEach, describe, test } from "bun:test";
import { type Browser, expect, type Page } from "@playwright/test";
import type { Actor } from "@gavin-hu/pi-bytefly/lib/record/board/contract.ts";
import { laneSince } from "@gavin-hu/pi-bytefly/lib/record/board/card.ts";
import type { RosterSession } from "@gavin-hu/pi-bytefly/lib/record/session/roster.ts";
import { BOARD_CLIENT_JS } from "@gavin-hu/pi-bytefly-team/extensions/team/view/client.ts";
import { findChrome, launchChrome } from "../../fixtures/chrome.ts";
import { NOW, type PageDisplay, type TeamBoardSession, openTeamBoard } from "../../fixtures/board.ts";
import { advance, CORE, LEAD, seatFor, seedWorkingBoard } from "../../fixtures/board-fixture.ts";
import { type Doc, type ElementLike, typeFilter } from "../../fixtures/dom.ts";
import { HOOK_TIMEOUT_MS } from "../../playwright.config.ts";

const chrome = findChrome();

/** How long a visible fact the page owes may take to appear. */
const WAIT_MS = 10_000;

/** How long one case may take: a boot, a reload, a viewport change, and a read of the faces. */
const CASE_MS = 30_000;

/** How long before the read the working session's turn began. */
const TURN_MS = 120_000;

const clock = { now: () => NOW };

const DISPLAY_FACE: PageDisplay = {
	repo: "my-pi-agent",
	root: "/Users/someone/my-pi-agent",
	where: "~/.pi/agent/board/face",
};

const DISPLAY_KIND: PageDisplay = {
	repo: "my-pi-agent",
	root: "/Users/someone/my-pi-agent",
	where: "~/.pi/agent/board/kind",
};

const DISPLAY_RING: PageDisplay = {
	repo: "my-pi-agent",
	root: "/Users/someone/my-pi-agent",
	where: "~/.pi/agent/board/card-ring",
};

const DISPLAY_PATHS: PageDisplay = {
	repo: "my-pi-agent",
	root: "/Users/someone/my-pi-agent",
	where: "~/.pi/agent/board/paths",
};

const DISPLAY_AGE: PageDisplay = {
	repo: "my-pi-agent",
	root: "/Users/someone/my-pi-agent",
	where: "~/.pi/agent/board/agent-age",
};

/** A DOM element with the box and child reads the face suites add to `ElementLike`. */
interface Boxed extends ElementLike {
	id: string;
	firstElementChild: Boxed | null;
	scrollHeight: number;
	clientHeight: number;
	getBoundingClientRect(): { top: number; bottom: number; width: number; height: number };
	closest(selector: string): Boxed | null;
	querySelector(selector: string): Boxed | null;
	classList: { contains(name: string): boolean };
}

/** One face as a reader sees it: its box, and whether the content it holds fits inside it. */
interface Face {
	height: number;
	/** What the row needs, and what the row gives it: equal unless a card is clipped. */
	scroll: number;
	client: number;
}

/** One card's face, by the id the client reads it by. */
async function faceOf(page: Page, id: string): Promise<Face> {
	return page.locator(`.board-row[data-card="${id}"]`).evaluate((node: unknown) => {
		const card = node as unknown as Boxed;
		return {
			height: Math.round(card.getBoundingClientRect().height),
			scroll: card.scrollHeight,
			client: card.clientHeight,
		};
	});
}

/**
 * Every face a reader can see, to a tenth of a pixel.
 *
 * A folded lane keeps its rows in the document — hidden, so they measure nothing — and a zero would
 * make "nothing is clipped" true by accident.
 */
async function faces(page: Page): Promise<Face[]> {
	return page.locator(".board-row").evaluateAll((nodes: unknown) =>
		Array.from(nodes as unknown as ArrayLike<Boxed>, (node) => ({
			height: Math.round(node.getBoundingClientRect().height * 10) / 10,
			scroll: node.scrollHeight,
			client: node.clientHeight,
		})).filter((face) => face.height > 0),
	);
}

/** The faces whose content does not fit the card that draws it. */
function clipped(measured: readonly Face[]): Face[] {
	return measured.filter((face) => face.scroll > face.client + 1);
}

/** The roster the card-ring suite reads: one session inside a turn, one live outside, one quiet. */
const RING_SESSIONS = (now: number): RosterSession[] => [
	{ id: String(CORE.id), label: CORE.label, mode: "tui", lastSeen: now - 5_000, mail: 0, turnAt: now - TURN_MS },
	{ id: "s-idle", label: "billing-idle", mode: "tui", lastSeen: now - 10_000, mail: 0 },
	{
		id: "s-quiet",
		label: "billing-quiet",
		mode: "tui",
		lastSeen: now - 20 * 60_000,
		mail: 0,
		turnAt: now - 30 * 60_000,
	},
];

/** The roster the Agents column draws: one session at work, one quiet, two live outside a turn. */
const AGE_SESSIONS = (now: number): RosterSession[] => [
	{ id: "s-peer", label: "billing-peer", mode: "tui", lastSeen: now - 20_000, mail: 0 },
	// A heartbeat older than the bus's ten-minute window: the quiet branch, whose age is a minute count.
	// It carries a turn stamp, which is what a process that died mid-run leaves behind — and the case
	// below holds that a stale stamp is not a session at work.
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

/** One card's ring as this suite reads it: its lane, the mark, and the ornament inside it. */
interface Ring {
	lane: string | null;
	working: string | null;
	spin: boolean;
	/** Whether the kit's ring is on, which is the class the sheet draws rather than the row's attribute. */
	on: boolean;
	text: string;
}

/** The sessions the path-holds suite holds cards with, and one the roster does not hold at all. */
const ROW: Actor = { id: "s-lead", label: "ops-lead" };
const PEER: Actor = { id: "s-peer", label: "ops-peer" };
const GONE: Actor = { id: "s-gone", label: "ops-gone" };

/** The roster for the shared-path suite: two sessions here now, and no record for `s-gone`. */
const PATH_SESSIONS = (now: number): RosterSession[] => [
	{ id: "s-peer", label: "ops-peer", mode: "tui", lastSeen: now, mail: 0 },
	{ id: "s-lead", label: "ops-lead", mode: "tui", lastSeen: now, mail: 0 },
];

/** One hint chip as the page drew it: the path, the tone, the hover, and the sentence beside it. */
interface DrawnHint {
	text: string;
	className: string;
	title: string;
	note: string;
}

/** A hint's `li`, with the two children the path suite reads. */
interface HintItem extends ElementLike {
	querySelector(selector: string): ElementLike | null;
}

/** The hint chips one card draws, in the order the face drew them. */
async function hintsOf(page: Page, id: string): Promise<DrawnHint[]> {
	const row = `#board-lanes .bf-row[data-card="${id}"]`;
	const chips = page.locator(`${row} .board-row__paths li`);
	await expect(page.locator(`${row} .board-row__paths .bf-tag`).first()).toBeVisible({ timeout: WAIT_MS });
	const hints = await chips.evaluateAll((items: unknown) =>
		Array.from(items as unknown as ArrayLike<HintItem>, (item) => {
			const chip = item.querySelector(".bf-tag");
			return {
				text: chip?.textContent ?? "",
				className: chip?.getAttribute("class") ?? "",
				title: chip?.getAttribute("title") ?? "",
				note: item.querySelector(".sr-only")?.textContent ?? "",
			};
		}),
	);
	// The list's own text items carry no chip: a hint is what this reads, not the +N count.
	return hints.filter((hint) => hint.className !== "");
}

/** One card, held by `actor`: a card nobody holds never wears a mark, so every case claims its own. */
async function held(session: TeamBoardSession, title: string, paths: readonly string[], actor: Actor): Promise<string> {
	const card = await session.store.create({ title, paths: [...paths] }, actor, session.now());
	await session.mutate(card.id, { kind: "claim" }, actor, session.now());
	return card.id;
}

/** The "paths overlap" hovers the roster sheet draws, which is the same rule read on the other surface. */
async function overlapChips(page: Page): Promise<string[]> {
	await page.click("#board-presence");
	await expect(page.locator("#board-fleet .board-agent").first()).toBeVisible({ timeout: WAIT_MS });
	return page
		.locator("#board-fleet .bf-tag")
		.evaluateAll((nodes: unknown) =>
			Array.from(nodes as unknown as ArrayLike<ElementLike>, (node) => node.getAttribute("title") ?? "").filter(
				(title) => title.indexOf("Another session here holds") === 0,
			),
		);
}

/** The sliver of a pill a case reads: its words, and the stamp inside it. */
interface Pill {
	textContent: string | null;
	getAttribute(name: string): string | null;
	querySelector(selector: string): { getAttribute(name: string): string | null } | null;
}

/** One pill per session, as the Agents column drew it. */
async function pills(
	page: Page,
): Promise<{ text: string; label: string | null; at: string | null; title: string | null }[]> {
	return page.locator("#board-fleet .board-agent__state").evaluateAll((nodes: unknown) =>
		Array.from(nodes as unknown as ArrayLike<Pill>).map((node) => ({
			text: node.textContent ?? "",
			label: node.getAttribute("aria-label"),
			at: node.querySelector("[data-at]")?.getAttribute("data-at") ?? null,
			title: node.getAttribute("title"),
		})),
	);
}

/** The sliver of an Agents card a case reads: its name, and the two attributes a state lives in. */
interface AgentCard {
	getAttribute(name: string): string | null;
	querySelector(selector: string): { textContent: string | null } | null;
}

/** The sliver of a vacancy row this case reads: one attribute, or a stamp inside it. */
interface VacancyPill {
	textContent: string | null;
	getAttribute(name: string): string | null;
	querySelector(selector: string): { getAttribute(name: string): string | null } | null;
}

let browser: Browser;

beforeAll(async () => {
	if (chrome !== undefined) browser = await launchChrome(chrome);
}, HOOK_TIMEOUT_MS);

afterAll(async () => {
	await browser?.close();
}, HOOK_TIMEOUT_MS);

describe.skipIf(chrome === undefined)("the card face", () => {
	let session: TeamBoardSession;

	beforeEach(async () => {
		session = await openTeamBoard(browser, {
			now: clock.now,
			seed: seedWorkingBoard,
			display: DISPLAY_FACE,
		});
	}, HOOK_TIMEOUT_MS);

	afterEach(async () => {
		await session?.close();
	}, HOOK_TIMEOUT_MS);

	test(
		"draws a card as tall as its content, and never taller",
		async () => {
			const page = session.page.page;
			await expect(page.locator(".board-row").first()).toBeVisible({ timeout: WAIT_MS });
			// Four cards in one lane, differing in exactly one thing each: a title that needs its second
			// line, a path list, and a note that runs on.
			const short = await session.store.create({ title: "Short one", paths: ["src/a"] }, LEAD, clock.now());
			const long = await session.store.create(
				{
					title: "A title long enough to need the second line it is allowed, and then enough words to fill it",
					paths: ["src/a"],
				},
				LEAD,
				clock.now(),
			);
			const bare = await session.store.create({ title: "Short one", paths: [] }, LEAD, clock.now());
			const noted = await session.store.create(
				{ title: "Short one", paths: ["src/a"], note: "why this card waits. ".repeat(20) },
				LEAD,
				clock.now(),
			);
			await session.reload();
			await expect(page.locator(`.board-row[data-card="${noted.id}"]`)).toBeVisible({ timeout: WAIT_MS });
			const height = async (id: string) => (await faceOf(page, id)).height;
			// The height follows the content: a title taking both its lines is a taller note, and a card
			// with no hints is a shorter one.
			expect(await height(long.id)).toBeGreaterThan(await height(short.id));
			expect(await height(bare.id)).toBeLessThan(await height(short.id));
			// A note is prose and is not drawn, so twenty sentences are the same height as none.
			expect(await height(noted.id)).toBe(await height(short.id));
			// The row clips, so nothing may need more room than the card gives it — at either width.
			expect(clipped(await faces(page))).toEqual([]);
			await page.setViewportSize({ width: 860, height: 900 });
			// The narrow layout swaps the five lanes for the picker: wait for that visible switch.
			await expect(page.locator("#board-picker")).toBeVisible({ timeout: WAIT_MS });
			expect(clipped(await faces(page))).toEqual([]);
		},
		CASE_MS,
	);

	test(
		"draws a state row on every card, and keeps a note's words for the description",
		async () => {
			const page = session.page.page;
			await expect(page.locator(".board-row").first()).toBeVisible({ timeout: WAIT_MS });
			const nothing = await session.store.create({ title: "Nothing owed", paths: [] }, LEAD, clock.now());
			await session.reload();
			await expect(page.locator(`.board-row[data-card="${nothing.id}"]`)).toBeVisible({ timeout: WAIT_MS });
			// One read of one card's row: its box, its words, and how those words are drawn.
			const rowOf = (id: string) =>
				page.locator(`.board-row[data-card="${id}"] .bf-row__reason`).evaluate((node: unknown) => {
					const line = node as unknown as Boxed & { scrollWidth: number; clientWidth: number };
					const frame = line.getBoundingClientRect();
					const inner = line.firstElementChild;
					return {
						height: Math.round(frame.height),
						prose: line.textContent ?? "",
						hover: line.getAttribute("title") ?? "",
						innerWidth: inner === null ? 0 : Math.round(inner.getBoundingClientRect().width),
						// What the sentence needs and what the row gives it: equal unless the row clips.
						scroll: Math.round(line.scrollWidth),
						client: Math.round(line.clientWidth),
					};
				});
			// #3 owes a spot-check: the row draws the sentence, on one line.
			const owed = await rowOf("3");
			expect(owed.height).toBeGreaterThan(12);
			expect(owed.prose.length).toBeGreaterThan(10);
			expect(owed.hover).toBe(owed.prose);
			// #1's reason is its last note: the row is still there, and the prose inside it is a
			// one-pixel span — the hover and the description read it, the face does not.
			const noted = await rowOf("1");
			expect(noted.height).toBeGreaterThan(12);
			expect(noted.prose.length).toBeGreaterThan(10);
			expect(noted.hover).toBe(noted.prose);
			expect(noted.innerWidth).toBeLessThanOrEqual(1);
			// A card that owes nothing reserves the same row and says nothing in it: no words, no hover,
			// and nothing to describe the title with. The row is as tall as the sentence it draws, so a
			// blank one is never taller than the card that owes somebody something.
			const blank = await rowOf(nothing.id);
			expect(blank.height).toBeLessThanOrEqual(owed.height);
			expect(blank.prose).toBe("");
			expect(blank.hover).toBe("");
			const described = await page
				.locator(`.bf-row[data-card="${nothing.id}"] .bf-row__title`)
				.evaluate((node: unknown) => (node as unknown as ElementLike).getAttribute("aria-describedby") ?? "");
			expect(described).not.toContain(`card-reason-${nothing.id}`);
			// The two rows that do say something describe the title with the same words they draw or hide.
			const owedDescribed = await page
				.locator('.bf-row[data-card="3"] .bf-row__title')
				.evaluate((node: unknown) => (node as unknown as ElementLike).getAttribute("aria-describedby") ?? "");
			expect(owedDescribed).toContain("card-reason-3");
			const notedDescribed = await page
				.locator('.bf-row[data-card="1"] .bf-row__title')
				.evaluate((node: unknown) => (node as unknown as ElementLike).getAttribute("aria-describedby") ?? "");
			expect(notedDescribed).toContain("card-reason-1");
		},
		CASE_MS,
	);

	test(
		"lets a state row finish its sentence instead of ellipsising it",
		async () => {
			const page = session.page.page;
			await expect(page.locator(".board-row").first()).toBeVisible({ timeout: WAIT_MS });
			// The failure this rule exists for (#1327): the row was one line with an ellipsis, so a
			// blocked card's obligation read "waiting on the gateway owner to …" at the card's width.
			const why =
				"the gateway owner has not answered the retry question, and the fixture cannot be pinned until they do";
			const heldCard = await session.store.create({ title: "Held on a schema", paths: [] }, LEAD, clock.now());
			// A pool card is nobody's, and only an owned card parks: claim it, then set it aside.
			await session.mutate(heldCard.id, { kind: "claim" }, LEAD, clock.now());
			await session.mutate(heldCard.id, { kind: "move", lane: "blocked", why, reason: "judgment" }, LEAD, clock.now());
			await session.reload();
			const reason = page.locator(`.board-row[data-card="${heldCard.id}"] .bf-row__reason`);
			await expect(reason).toBeVisible({ timeout: WAIT_MS });
			const row = await reason.evaluate((node: unknown) => {
				const line = node as unknown as {
					textContent: string | null;
					getBoundingClientRect(): { height: number };
					scrollWidth: number;
					clientWidth: number;
					getAttribute(name: string): string | null;
				};
				return {
					height: Math.round(line.getBoundingClientRect().height),
					prose: line.textContent ?? "",
					hover: line.getAttribute("title") ?? "",
					scroll: line.scrollWidth,
					client: line.clientWidth,
				};
			});
			// The record's words, whole: the holder, the kind of hand, and the reason it is parked.
			expect(row.prose).toBe("held by " + LEAD.label + " (a session): " + why);
			expect(row.hover).toBe(row.prose);
			// Nothing is hidden: the row gives the sentence every column it asks for, which is the fact an
			// ellipsis would break, and the card that holds it is still never taller than its content.
			expect(row.scroll).toBeLessThanOrEqual(row.client + 1);
			expect(clipped(await faces(page))).toEqual([]);
		},
		CASE_MS,
	);

	test(
		"reads ready for a pool card that met its last dependency, and yields to a shelf and an offer",
		async () => {
			const page = session.page.page;
			await expect(page.locator(".board-row").first()).toBeVisible({ timeout: WAIT_MS });
			const finished = await session.store.create({ title: "Landed first", paths: [] }, LEAD, clock.now());
			await advance(session.store, finished.id, "done", { owner: LEAD }, clock.now());
			const met = await session.store.create(
				{ title: "Next one", paths: [], note: "a note the order outranks" },
				LEAD,
				clock.now(),
			);
			await session.mutate(met.id, { kind: "edit", dependsOn: [finished.id] }, LEAD, clock.now());
			// One read of one card's row: its words, its hover, and the tone it wears.
			const rowOf = (id: string) =>
				page.locator(`.board-row[data-card="${id}"] .bf-row__reason`).evaluate((node: unknown) => {
					const line = node as unknown as ElementLike;
					return {
						words: line.textContent ?? "",
						hover: line.getAttribute("title") ?? "",
						tone: line.getAttribute("data-tone") ?? "",
					};
				});
			const reload = async () => {
				await session.reload();
				await expect(page.locator(`.board-row[data-card="${met.id}"] .bf-row__reason`)).toBeVisible({
					timeout: WAIT_MS,
				});
			};

			await reload();
			// The dependency is named the way the waiting line names one, and the note gives up the row
			// to it: readiness is the decision, a note is history. Muted, because it asks nothing.
			const ready = await rowOf(met.id);
			expect(ready.words).toBe(`ready \u2014 waited on #${finished.id}`);
			expect(ready.hover).toBe(ready.words);
			expect(ready.tone).toBe("muted");

			// The two decisions the record puts ahead of it keep their own sentence.
			await session.mutate(met.id, { kind: "shelve", note: "after the release" }, LEAD, clock.now());
			await reload();
			expect((await rowOf(met.id)).words).toBe("shelved \u2014 after the release");
			await session.mutate(met.id, { kind: "unshelve" }, LEAD, clock.now());
			await session.mutate(met.id, { kind: "offer" }, LEAD, clock.now());
			await reload();
			const offered = await rowOf(met.id);
			expect(offered.words).toContain("offered");
			expect(offered.words).not.toContain("ready");
		},
		CASE_MS,
	);

	test(
		"names the holder once on a closed card, and not at all on a pool card",
		async () => {
			const page = session.page.page;
			await expect(page.locator(".board-row").first()).toBeVisible({ timeout: WAIT_MS });
			// A closed card: the meta line carries the name, and the state row above it says only that the
			// card is done — it used to say "done by <the same name>", two lines apart on one card.
			await page.click("#lane-head-done");
			const closedCard = page.locator('#lane-done .bf-row[data-card="6"]');
			await expect(closedCard).toBeVisible({ timeout: WAIT_MS });
			const closed = await closedCard.evaluate((node: unknown) => {
				const card = node as unknown as Boxed;
				return {
					owner: card.querySelector(".board-row__owner")?.textContent ?? "",
					reason: card.querySelector(".bf-row__reason")?.textContent ?? "",
				};
			});
			expect(closed.owner).toBe("billing-core");
			expect(closed.reason).toBe("\u2713 done");
			// The pool: no holder word at all, because the lane is the one that says nobody holds it — and
			// every card in it wore the same word. Every other lane holds a card somebody took.
			expect(await page.locator("#lane-backlog .board-row .board-row__owner").count()).toBe(0);
			await expect(page.locator("#lane-execute .board-row .board-row__owner")).toHaveText("billing-core");
		},
		CASE_MS,
	);

	test(
		"dates a card from the lane it entered, and dates the last note beside it",
		async () => {
			// A card claimed three days ago and noted five minutes ago: the write age reads 5m and looks fresh.
			const now = clock.now();
			const aged = await session.store.create({ title: "Sitting in plan", paths: [] }, LEAD, now - 3 * 86_400_000);
			await session.store.mutate(aged.id, { kind: "claim" }, LEAD, now - 3 * 86_400_000);
			await session.store.mutate(aged.id, { kind: "note", text: "still waiting on the review" }, LEAD, now - 300_000);
			await session.reload();
			const page = session.page.page;
			const row = page.locator(`.board-row[data-card="${aged.id}"]`);
			await expect(row).toBeVisible({ timeout: WAIT_MS });
			const face = await row.evaluate((node: unknown) => {
				const card = node as unknown as Boxed;
				const stamp = card.querySelector(".bf-row__meta [data-at]");
				return {
					at: Number(stamp?.getAttribute("data-at") ?? "0"),
					wording: stamp?.getAttribute("data-at-title") ?? "",
					notes: card.querySelector(".board-row__notes")?.textContent ?? "",
					noteWording: card.querySelector(".board-row__notes [data-at]")?.getAttribute("data-at-title") ?? "",
				};
			});
			const record = await session.store.read(aged.id);
			// The lane's moment, not the write's: the stamp is the transition this card entered its lane on,
			// in the dialog's own words, so one fact has one phrase on both surfaces.
			expect(face.wording).toBe("in this lane {age}");
			expect(face.at).toBe(laneSince(record as NonNullable<typeof record>) ?? -1);
			expect(face.at).not.toBe(record?.updatedAt);
			// And the note is a different fact, so it appears beside it rather than replacing it: the count's own
			// stamp names the note's age, and its hover says whose note it was.
			expect(face.notes).toContain("1 note");
			expect(face.noteWording.startsWith("last note {age} by ")).toBe(true);
		},
		CASE_MS,
	);

	test(
		"leads with the title, and sets the rank back beside it",
		async () => {
			const page = session.page.page;
			const execRow = page.locator("#lane-execute .board-row");
			await expect(execRow).toBeVisible({ timeout: WAIT_MS });
			// One face carries both: the seeded execute card has a priority and a title.
			const face = await execRow.evaluate((node: unknown) => {
				const card = node as unknown as Boxed;
				const computed = (globalThis as unknown as { getComputedStyle(n: unknown): Record<string, string> })
					.getComputedStyle;
				// A type step is two facts a reader sees at once, so the two are read together: a
				// title larger than its rank at a lighter weight would still leave the rank leading.
				const step = (selector: string) => {
					const found = card.querySelector(selector);
					if (found === null) return null;
					const style = computed(found);
					return {
						size: Number.parseFloat(style.fontSize ?? "0"),
						weight: Number.parseInt(style.fontWeight ?? "0", 10),
					};
				};
				return {
					title: step(".bf-row__title"),
					rank: step(".board-row__priority"),
					overflow: card.scrollHeight - card.clientHeight,
				};
			});
			expect(face.rank).not.toBeNull();
			expect(face.title).toEqual({ size: 15, weight: 500 });
			expect(face.rank).toEqual({ size: 12, weight: 400 });
			expect(face.title?.size ?? 0).toBeGreaterThan(face.rank?.size ?? 0);
			expect(face.title?.weight ?? 0).toBeGreaterThanOrEqual(face.rank?.weight ?? 999);
			expect(face.overflow).toBeLessThanOrEqual(1);
		},
		CASE_MS,
	);
});

describe.skipIf(chrome === undefined)("the kind on the served page", () => {
	let session: TeamBoardSession;

	beforeEach(async () => {
		session = await openTeamBoard(browser, {
			now: clock.now,
			seed: seedWorkingBoard,
			display: DISPLAY_KIND,
		});
	}, HOOK_TIMEOUT_MS);

	afterEach(async () => {
		await session?.close();
	}, HOOK_TIMEOUT_MS);

	test("labels the executing card with its kind, and breaks it inside the label", async () => {
		const page = session.page.page;
		const top = "#lane-execute .board-row .board-row__top";
		const kind = page.locator(`${top} .bf-row__kind`);
		await expect(kind).toBeVisible({ timeout: WAIT_MS });
		await expect(kind).toHaveText("feature \u00b7 breaking");
		// The word keeps the record's own case: the row's chrome is mono and quiet, and a kind
		// that shouted would read as a second mark beside the person's.
		const transform = await kind.evaluate(
			(node: unknown) =>
				(globalThis as unknown as { getComputedStyle(n: ElementLike): { textTransform: string } }).getComputedStyle(
					node as unknown as ElementLike,
				).textTransform,
		);
		expect(transform).toBe("none");
	});

	test("draws no kind on a card that recorded none", async () => {
		const page = session.page.page;
		const card = '#lane-backlog .board-row[data-card="1"]';
		await expect(page.locator(card)).toBeVisible({ timeout: WAIT_MS });
		await expect(page.locator(`${card} .bf-row__kind`)).toHaveCount(0);
	});

	test("wears the same label in the lead's queue", async () => {
		const page = session.page.page;
		await page.click("#board-view-works");
		const rows = page.locator("#board-view-panel-works:not([hidden]) .board-queue__row");
		await expect(rows.first()).toBeVisible({ timeout: WAIT_MS });
		const labels = await page
			.locator("#board-view-panel-works .board-queue__row .bf-row__kind")
			.evaluateAll((nodes: unknown) => Array.from(nodes as ArrayLike<ElementLike>, (node) => node.textContent ?? ""));
		expect(labels).toContain("feature \u00b7 breaking");
	});

	test("is a word the filter box matches, so a label a reader sees finds its card", async () => {
		// The executing card's title has no `feature` in it: the only thing that answers is the
		// kind it recorded, which is the point of teaching `matchesQuery` the word.
		const page = session.page.page;
		await expect(page.locator("#lane-execute .board-row").first()).toBeVisible({ timeout: WAIT_MS });
		await typeFilter(page, "feature");
		await expect(page.locator("#lane-execute .board-row")).toHaveCount(1);
		await expect(page.locator("#lane-backlog .board-row")).toHaveCount(0);
	});
});

describe.skipIf(chrome === undefined)("a card's ring", () => {
	let session: TeamBoardSession;

	beforeEach(async () => {
		session = await openTeamBoard(browser, {
			now: clock.now,
			seed: seedWorkingBoard,
			roster: RING_SESSIONS,
			display: DISPLAY_RING,
		});
	}, HOOK_TIMEOUT_MS);

	afterEach(async () => {
		await session?.close();
	}, HOOK_TIMEOUT_MS);

	/** Every lane's cards, as the page drew them. */
	async function rings(page: Page): Promise<Ring[]> {
		return page.locator(".board-row").evaluateAll((nodes: unknown) =>
			Array.from(nodes as unknown as ArrayLike<Boxed>, (node) => {
				const spin = node.querySelector(".bf-spin");
				return {
					lane: node.getAttribute("data-lane"),
					working: node.getAttribute("data-working"),
					spin: spin !== null,
					// The ring itself is the kit's (`components/turn.ts`): the span is the component and the
					// class is its state, so the case fails if the adoption stops turning the real mark.
					on: spin?.classList.contains("bf-spin--on") === true,
					text: spin?.textContent ?? "",
				};
			}),
		);
	}

	test("turns on the card whose holder is inside a turn, and on nothing else", async () => {
		const page = session.page.page;
		await expect(page.locator(".board-row").first()).toBeVisible({ timeout: WAIT_MS });
		// One turn holding two cards turns both: wait for the kit's ring to be on both marks.
		await expect(page.locator(".board-row[data-working] .bf-spin--on")).toHaveCount(2, { timeout: WAIT_MS });
		const marks = await rings(page);
		// The fixture's executing card is held by the session inside a turn, and so is the plan card that
		// session claimed: one turn holding two cards turns both — the imprecision the card states, drawn
		// here so a reader of this file sees it rather than discovering it on the page.
		const turning = marks.filter((ring) => ring.working !== null);
		expect(turning.map((ring) => ring.lane).sort()).toEqual(["execute", "plan"]);
		// The ornament is a mark, never a word: the sentence is the row's description below. And the
		// mark is the kit's ring, on — the class the sheet animates, not a page rule of this page's.
		expect(turning.every((ring) => ring.spin && ring.on && ring.text === "")).toBe(true);
		// Nothing in the pool draws one at all, and no card is inked without a turn.
		expect(marks.filter((ring) => ring.lane === "backlog").every((ring) => !ring.spin)).toBe(true);
		expect(marks.filter((ring) => ring.working === null).every((ring) => !ring.on && ring.text === "")).toBe(true);
	});

	test("says who is working in the row's description, from the column's own words", async () => {
		const page = session.page.page;
		const working = page.locator('[id^="card-working-"]').first();
		await expect(working).toBeVisible({ timeout: WAIT_MS });
		const clause =
			(await working.evaluate((node: unknown) => (node as unknown as ElementLike).textContent ?? "")) ?? "";
		// The name the roster answers to, then the word the Agents column prints for the same row — with
		// the turn's own age, because that is the course the two surfaces share (#1357). The number reads as
		// years here, which is what every age on a fixture page is: the browser's clock against this clock.
		expect(clause).toMatch(/billing-core \u2014 working \d+[a-z]+( ago)?$/);
		// And the row reaches it: the description names the clause, so a keyboard reader hears it.
		const described = await page
			.locator(".board-row[data-working]")
			.first()
			.evaluate((node: unknown) => {
				const row = node as unknown as Boxed;
				return (row.querySelector("[aria-describedby]") ?? row).getAttribute("aria-describedby");
			});
		const ids = (described ?? "").split(" ");
		const id = await working.evaluate((node: unknown) => (node as unknown as ElementLike).getAttribute("id") ?? "");
		expect(ids).toContain(id);
	});
});

describe.skipIf(chrome === undefined)("the mark a shared path hint wears", () => {
	let session: TeamBoardSession;

	beforeEach(async () => {
		session = await openTeamBoard(browser, {
			now: clock.now,
			seed: async () => {},
			roster: PATH_SESSIONS,
			display: DISPLAY_PATHS,
		});
	}, HOOK_TIMEOUT_MS);

	afterEach(async () => {
		await session?.close();
	}, HOOK_TIMEOUT_MS);

	test("marks a nested hint on both faces, and names the card on the other side", async () => {
		const mine = await held(session, "Surface table", ["lib/surface"], ROW);
		const theirs = await held(session, "Web under it", ["lib/surface/web"], PEER);
		await session.reload();
		const page = session.page.page;
		// Containment rather than equality: a card claiming a directory is the collision a reader hits,
		// and lib/surface under lib/surface/web is the same directory in the end.
		const one = (await hintsOf(page, mine))[0];
		const other = (await hintsOf(page, theirs))[0];
		expect(one.className).toContain("bf-tone--warn");
		expect(other.className).toContain("bf-tone--warn");
		// The sentence says *names*, never *holds*: the page draws the cards, and the claim is the door's
		// own sentence. The lane rides along, because plan's hint is intent and execute's is work.
		expect(one.title).toBe(`lib/surface \u2014 also named by #${theirs} (ops-peer, Plan)`);
		expect(other.title).toBe(`lib/surface/web \u2014 also named by #${mine} (ops-lead, Plan)`);
		// The accessibility half is the same sentence: a mark only a colour carries is a mark a reader
		// without a pointer never hears.
		expect(one.note).toBe(`also named by #${theirs} (ops-peer, Plan)`);
		expect(other.note).toBe(`also named by #${mine} (ops-lead, Plan)`);
	});

	test("draws plain for a session the roster no longer holds", async () => {
		const mine = await held(session, "Routes table", ["lib/routes"], ROW);
		const dead = await held(session, "Routes under it", ["lib/routes/web"], GONE);
		await session.reload();
		const page = session.page.page;
		// The claim this card still holds on the bus is exactly what a stale mark would draw: a name for
		// a session that is not here. The page reads the roster, so the hint stays a path.
		const one = (await hintsOf(page, mine))[0];
		const other = (await hintsOf(page, dead))[0];
		expect(one.className).not.toContain("bf-tone--warn");
		expect(one.title).toBe("lib/routes");
		expect(one.note).toBe("");
		expect(other.title).toBe("lib/routes/web");
	});

	test("leaves one session's two nested cards unmarked, on both tabs", async () => {
		const one = await held(session, "Seats table", ["lib/seats"], ROW);
		const two = await held(session, "Seats under it", ["lib/seats/deep"], ROW);
		await session.reload();
		const page = session.page.page;
		// The bus grants one session a path twice, so a mark here would refuse nothing and mean nothing.
		expect((await hintsOf(page, one))[0].className).not.toContain("bf-tone--warn");
		expect((await hintsOf(page, two))[0].className).not.toContain("bf-tone--warn");
		// And the Team tab answers the same way, because the two surfaces share one pair rule.
		const named = (await overlapChips(page)).flatMap((title) =>
			title
				.replace(/^.*paths: /, "")
				.split(", ")
				.map((part) => part.replace(/^#/, "")),
		);
		expect(named).not.toContain(one);
		expect(named).not.toContain(two);
	});

	test("leaves a card nobody holds out of the collision", async () => {
		const mine = await held(session, "Polls table", ["lib/polls"], ROW);
		const pooled = await session.store.create({ title: "Polls under it", paths: ["lib/polls/web"] }, PEER, clock.now());
		await session.reload();
		const page = session.page.page;
		// A card in the pool is work to pick up, not a collision: it is held by nobody.
		expect((await hintsOf(page, mine))[0].className).not.toContain("bf-tone--warn");
		expect((await hintsOf(page, pooled.id))[0].className).not.toContain("bf-tone--warn");
	});
});

describe.skipIf(chrome === undefined)("a session's activity word", () => {
	let session: TeamBoardSession;

	beforeEach(async () => {
		session = await openTeamBoard(browser, {
			now: clock.now,
			seed: seedWorkingBoard,
			roster: AGE_SESSIONS,
			display: DISPLAY_AGE,
		});
	}, HOOK_TIMEOUT_MS);

	afterEach(async () => {
		await session?.close();
	}, HOOK_TIMEOUT_MS);

	test("says how long the turn has run, on a stamp the ticker owns", async () => {
		const page = session.page.page;
		await page.click("#board-presence");
		await expect(page.locator("#board-fleet .board-agent__state").first()).toBeVisible({ timeout: WAIT_MS });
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
		const others = drawnPills.filter((entry) => !entry.text.startsWith("working") && !entry.text.startsWith("quiet"));
		expect(others.map((entry) => entry.text).filter((text) => text === "free")).toHaveLength(2);
		expect(others.map((entry) => entry.at)).toEqual(others.map(() => null));
		// The quiet branch reads the same grammar: a heartbeat past the bus's window, its age in the
		// words the stamp draws rather than a moment phrase.
		const quiet = drawnPills.find((entry) => entry.text.startsWith("quiet"));
		expect(quiet?.text).toMatch(/^quiet \d+[a-z]+$/);
		expect(quiet?.title).toBe(quiet?.text);
		expect(quiet?.label).toBe(quiet?.text);
	});

	test("draws presence and the turn as two attributes, so the paper stays presence's", async () => {
		const page = session.page.page;
		await page.click("#board-presence");
		await expect(page.locator("#board-fleet .board-agent").first()).toBeVisible({ timeout: WAIT_MS });
		const cards = await page.locator("#board-fleet .board-agent").evaluateAll((nodes: unknown) =>
			Array.from(nodes as unknown as ArrayLike<AgentCard>).map((node) => ({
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
		const page = session.page.page;
		await page.click("#board-presence");
		await expect(page.locator("#board-band .board-owner").first()).toBeAttached({ timeout: WAIT_MS });
		await expect(page.locator("#board-fleet .board-agent__state").first()).toBeVisible({ timeout: WAIT_MS });
		const read = await page.evaluate(() => {
			const document = (globalThis as unknown as { document: Doc }).document;
			/** The word a pill or a cell starts with: `working 4m` reads as `working`. */
			const wordOf = (node: { textContent: string | null } | null) =>
				(node?.textContent ?? "").trim().split(" ")[0] ?? "";
			/** Every agent card's word, by the name the card prints. */
			const agentPills: Record<string, string> = {};
			for (const card of Array.from(document.querySelectorAll("#board-fleet .board-agent")) as unknown as Array<{
				querySelector(selector: string): { textContent: string | null } | null;
			}>) {
				const name = (card.querySelector(".board-agent__name")?.textContent ?? "").trim();
				agentPills[name] = wordOf(card.querySelector(".board-agent__state"));
			}
			const cells = (
				Array.from(document.querySelectorAll("#board-band .board-owner")) as unknown as Array<{
					textContent: string | null;
					getAttribute(name: string): string | null;
				}>
			)
				.map((cell) => ({ label: (cell.textContent ?? "").trim(), title: cell.getAttribute("title") ?? "" }))
				.filter((cell) => cell.title !== "");
			return { cells, agentPills };
		});
		expect(read.cells.length, "owner cells carrying a state").toBeGreaterThan(0);
		for (const cell of read.cells) {
			const word = read.agentPills[cell.label];
			expect(word, `an agent card for ${cell.label}`).toBeDefined();
			// One word, read by both columns: the cell's title is the name and the word its card prints.
			expect(cell.title, `owner cell for ${cell.label}`).toBe(`${cell.label}, ${word}`);
		}
		// The one session inside a turn says so in the column that names it as well as on its card: the
		// row used to read `free` off the state table while the card read `working 4m` (#1357).
		expect(read.cells.find((cell) => cell.label === "billing-core")?.title).toBe("billing-core, working");
	});

	test("rings the card a turn is running on, and no other", async () => {
		const page = session.page.page;
		await page.click("#board-presence");
		await expect(page.locator("#board-fleet .board-agent").first()).toBeVisible({ timeout: WAIT_MS });
		// The box the sheet promises, read painted rather than declared: a rule a later one overrides draws
		// nothing at all, which is exactly what the mark's predecessor shipped — a comment promising an
		// accent ground that no fragment could select. The ring is the one a card a peer's write just
		// moved wears (`[data-changed]`), held here for the whole turn.
		const cards = await page.locator("#board-fleet .board-agent").evaluateAll((nodes: unknown) => {
			const style = (
				globalThis as unknown as {
					getComputedStyle(node: unknown): { outlineStyle: string; outlineWidth: string; outlineOffset: string };
				}
			).getComputedStyle;
			return Array.from(nodes as unknown as ArrayLike<AgentCard>, (node) => {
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
		const page = session.page.page;
		await page.click("#board-presence");
		await expect(page.locator("#board-fleet .board-agent").first()).toBeVisible({ timeout: WAIT_MS });
		// The word is the terminal's own, so a reader comparing the two surfaces sees one fact; the
		// count is what the column is scanned for and the age — no room in a chip row that already
		// carries a state pill — is the title.
		const chip = page.locator(
			'#board-fleet .board-agent:has(.board-agent__name:text-is("billing-core")) .board-agent__mail',
		);
		await expect(chip).toHaveText("2 overdue");
		await expect(chip).toHaveAttribute("title", "2 asks past the bound \u00b7 oldest 2h");
		// The sessions that named no asks carry no chip, rather than one reading zero.
		const peers = await page
			.locator('#board-fleet .board-agent:not(:has(.board-agent__name:text-is("billing-core"))) .board-agent__mail')
			.allTextContents();
		expect(peers).toEqual([]);
	});

	test("does not repaint the Agents column when a finished card leaves the board", async () => {
		const page = session.page.page;
		await page.click("#board-presence");
		await expect(page.locator("#board-fleet .board-agent").first()).toBeVisible({ timeout: WAIT_MS });
		const agents = page.locator('#board-fleet [data-column="agents"]');
		const sig = () => agents.evaluate((node: unknown) => (node as unknown as ElementLike).getAttribute("data-sig"));
		const before = await sig();
		// A finished card this session holds: archiving it moves the owner's landed count and nothing
		// the column draws, so a signature carrying that count rebuilds a column whose pixels did not
		// change — which is exactly what the entry's removal says it should not.
		const doneCount = page.locator('.board-lane[data-lane="done"] .bf-lane__count');
		const counted = await doneCount.textContent();
		const archived = await session.store.mutate("6", { kind: "archive" }, CORE, clock.now() + 60_000);
		if (!archived.ok) throw new Error(archived.error);
		expect(archived.archived).toBe(true);
		// The frame has landed once the done lane counts something else: the write's own news, rather
		// than a sleep asserting the machine was fast enough.
		await expect(doneCount).not.toHaveText(counted ?? "", { timeout: WAIT_MS });
		expect(await sig()).toBe(before);
	});

	test("speaks the age it draws, and moves with it", async () => {
		const page = session.page.page;
		await page.click("#board-presence");
		await expect(page.locator("#board-fleet .board-agent__state [data-at]").first()).toBeVisible({
			timeout: WAIT_MS,
		});
		const before = (await pills(page)).find((pill) => pill.text.startsWith("working"));
		expect(before).toBeDefined();
		// One clock at the paint: the pill is spoken from the stamp beside its word, so the label is the
		// sentence the stamp's own hover carries.
		expect(before?.label).toBe(before?.title);
		// The clock is folded rather than waited on: moving the stamp an hour back is what a minute of a
		// loaded machine would otherwise have to pass for, and the boundary is one this case chose.
		const workingPill = page.locator(
			'#board-fleet .board-agent:has(.board-agent__name:text-is("billing-core")) .board-agent__state',
		);
		await page.evaluate(() => {
			const document = (globalThis as unknown as { document: Doc }).document;
			const states = Array.from(document.querySelectorAll("#board-fleet .board-agent__state")) as unknown as Array<{
				textContent: string | null;
				querySelector(selector: string): {
					getAttribute(name: string): string | null;
					setAttribute(name: string, value: string): void;
				} | null;
			}>;
			const working = states.find((state) => (state.textContent ?? "").startsWith("working"));
			const stamp = working?.querySelector("[data-at]") ?? null;
			// Ninety days further back, read off the stamp itself: the age crosses a unit boundary the
			// case chose, which is what a fixed wall clock could not promise on a loaded machine.
			stamp?.setAttribute("data-at", String(Number(stamp.getAttribute("data-at")) - 90 * 24 * 3_600_000));
		});
		// The ticker's next pass rewrites the drawn age: wait for that visible text to move.
		await expect(workingPill).not.toHaveText(before?.text ?? "", { timeout: WAIT_MS });
		const after = (await pills(page)).find((pill) => pill.text.startsWith("working"));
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

describe.skipIf(chrome === undefined)("the seat with nobody in it", () => {
	let session: TeamBoardSession;

	beforeEach(async () => {
		session = await openTeamBoard(browser, {
			now: clock.now,
			// Taken long enough ago that the lease is over: a lapse is the ordinary case — ten minutes
			// after the holder stops renewing — and it was the one the column drew as silence (#1329).
			seed: async (store, now) => {
				await seedWorkingBoard(store, now);
				await seatFor(store, "s-peer", now - 30 * 60_000);
			},
			roster: AGE_SESSIONS,
			display: DISPLAY_AGE,
		});
	}, HOOK_TIMEOUT_MS);

	afterEach(async () => {
		await session?.close();
	}, HOOK_TIMEOUT_MS);

	test("says the office is free, where the lead's row would have been", async () => {
		const page = session.page.page;
		await page.click("#board-presence");
		const vacant = page.locator("#board-fleet [data-seat='vacant']");
		await expect(vacant).toBeVisible({ timeout: WAIT_MS });
		// No row wears the lead's mark, because the lease that made one is over — and that is the state
		// the page used to draw as nothing at all, over a queue only that office can clear.
		expect(await page.locator("#board-fleet [data-lead='1']").count()).toBe(0);
		// The vacancy takes the column's first place, where the lead's card would have been — and it is
		// not one of the cards: the column counts sessions, and this row is the office they would hold.
		const order = await page
			.locator("#board-fleet .board-team__agents > li")
			.evaluateAll((nodes: unknown) =>
				Array.from(nodes as unknown as ArrayLike<VacancyPill>, (node) => node.getAttribute("data-seat")),
			);
		expect(order[0]).toBe("vacant");
		// The vacancy is not one of the cards: the column counts sessions, and this row is the office
		// they would hold.
		expect(await page.locator("#board-fleet .board-agent[data-seat]").count()).toBe(0);
		await expect(page.locator("#board-fleet [data-seat='vacant'] .board-agent__name")).toHaveText(
			"no one holds the seat",
		);
		// Its pill is what a record that is not there wears — a ring and a word, never a hue — and its
		// age is the lease's own end, which is what tells a reader how long the queue has waited.
		const pill = await page
			.locator("#board-fleet [data-seat='vacant'] .board-agent__state")
			.evaluateAll((nodes: unknown) =>
				Array.from(nodes as unknown as ArrayLike<VacancyPill>).map((node) => ({
					text: node.textContent ?? "",
					at: node.querySelector("[data-at]")?.getAttribute("data-at") ?? null,
				})),
			);
		expect(pill[0]?.text.startsWith("unheld ")).toBe(true);
		expect(Number(pill[0]?.at)).toBeLessThan(clock.now());
	});
});
