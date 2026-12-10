/**
 * The card face: what a lane draws, how tall it draws it, and the one line every card carries.
 *
 * `pages.test.ts` holds the names and the rules a reader cannot see; `behaviour.test.ts` holds
 * what the page does when a reader drives it. This holds the shape of the face itself, which
 * neither can measure: a card is as tall as its content — a title that wraps makes a taller
 * note, a card with no hints a shorter one — and the state row is on every card, drawn when the
 * card owes somebody something and blank when it owes nothing, with a note's prose kept in it
 * for the description and out of the face.
 *
 * The heights are asserted as relations, never as numbers of pixels: the boxes are computed from
 * the type tokens, so a suite that pinned 146 would fail the day a token moved. The one absolute
 * fact is that a card is as tall as its content, so nothing may be taller than the card holding it.
 *
 * It needs a browser; where the machine has none it skips, naming `PI_CHROME`.
 */

import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Page } from "playwright-core";
import { makeClock } from "../../../test/helpers/clock.ts";
import { advance } from "../../../test/helpers/board-flow.ts";
import { type ElementLike } from "../../../test/helpers/board-dom.ts";
import { LEAD, seedWorkingBoard } from "../../../test/helpers/board-fixture.ts";
import { laneSince } from "../../../lib/record/board/card.ts";
import {
	BOARD_CHROME as CHROME,
	BOARD_PAINT_MS as PAINT_MS,
	type BoardBrowser,
	drawn,
	openBoardBrowser,
} from "../../../test/helpers/board-browser.ts";

/** A fixed clock: the page prints ages, and a test that read the wall clock would drift. */
const clock = makeClock(1_760_000_000_000);

/** How long one case may take: a boot, a reload, a viewport change, and a read of the faces. */
const CASE_MS = 30_000;

/**
 * The element a read measures.
 *
 * `ElementLike` is the DOM a suite reads text and attributes through; a box is the one fact
 * this suite adds, so it names it here rather than widening the helper every card suite shares.
 */
interface Boxed extends ElementLike {
	id: string;
	firstElementChild: Boxed | null;
	getBoundingClientRect(): { top: number; bottom: number; width: number; height: number };
	closest(selector: string): Boxed | null;
	querySelector(selector: string): Boxed | null;
}

/** The board the suite reads. */
let board: BoardBrowser;

/** The suite's one tab, its document reloaded for each case. */
const openPage = (): Promise<Page> => board.reuse();

/** One face as a reader sees it: its box, and whether the content it holds fits inside it. */
interface Face {
	height: number;
	/** What the row needs, and what the row gives it: equal unless a card is clipped. */
	scroll: number;
	client: number;
}

/** One card's face, by the id the client reads it by. */
async function faceOf(page: Page, id: string): Promise<Face> {
	return page.$eval(`.board-row[data-card="${id}"]`, (node) => {
		const card = node as unknown as Boxed & { scrollHeight: number; clientHeight: number };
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
	return page.$$eval(".board-row", (nodes) =>
		Array.from(nodes as unknown as ArrayLike<Boxed & { scrollHeight: number; clientHeight: number }>, (node) => ({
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

describe.skipIf(CHROME === undefined)("the card face", () => {
	beforeAll(async () => {
		board = await openBoardBrowser({
			now: clock.now,
			seed: seedWorkingBoard,
			display: { repo: "my-pi-agent", root: "/Users/someone/my-pi-agent", where: "~/.pi/agent/board/face" },
		});
	}, 30_000);

	afterAll(async () => {
		await board?.close();
	}, 30_000);

	test(
		"draws a card as tall as its content, and never taller",
		async () => {
			const page = await openPage();
			await page.waitForSelector(".board-row", { timeout: PAINT_MS });
			// Four cards in one lane, differing in exactly one thing each: a title that needs its second
			// line, a path list, and a note that runs on.
			const short = await board.store.create({ title: "Short one", paths: ["src/a"] }, LEAD, clock.now());
			const long = await board.store.create(
				{
					title: "A title long enough to need the second line it is allowed, and then enough words to fill it",
					paths: ["src/a"],
				},
				LEAD,
				clock.now(),
			);
			const bare = await board.store.create({ title: "Short one", paths: [] }, LEAD, clock.now());
			const noted = await board.store.create(
				{ title: "Short one", paths: ["src/a"], note: "why this card waits. ".repeat(20) },
				LEAD,
				clock.now(),
			);
			await page.reload({ waitUntil: "load" });
			await page.waitForSelector(".board-row", { timeout: PAINT_MS });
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
			await drawn(page);
			expect(clipped(await faces(page))).toEqual([]);
		},
		CASE_MS,
	);

	test(
		"draws a state row on every card, and keeps a note's words for the description",
		async () => {
			const page = await openPage();
			await page.waitForSelector(".board-row", { timeout: PAINT_MS });
			const nothing = await board.store.create({ title: "Nothing owed", paths: [] }, LEAD, clock.now());
			await page.reload({ waitUntil: "load" });
			await page.waitForSelector(".board-row", { timeout: PAINT_MS });
			// One read of one card's row: its box, its words, and how those words are drawn.
			const rowOf = (id: string) =>
				page.$eval(`.board-row[data-card="${id}"] .bf-row__reason`, (node) => {
					const line = node as unknown as Boxed;
					const frame = line.getBoundingClientRect();
					const inner = line.firstElementChild;
					return {
						height: Math.round(frame.height),
						prose: line.textContent ?? "",
						hover: line.getAttribute("title") ?? "",
						innerWidth: inner === null ? 0 : Math.round(inner.getBoundingClientRect().width),
						// What the sentence needs and what the row gives it: equal unless the row clips.
						scroll: Math.round((line as unknown as { scrollWidth: number }).scrollWidth),
						client: Math.round((line as unknown as { clientWidth: number }).clientWidth),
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
			const described = await page.$eval(
				`.bf-row[data-card="${nothing.id}"] .bf-row__title`,
				(node) => node.getAttribute("aria-describedby") ?? "",
			);
			expect(described).not.toContain(`card-reason-${nothing.id}`);
			// The two rows that do say something describe the title with the same words they draw or hide.
			const owedDescribed = await page.$eval(
				'.bf-row[data-card="3"] .bf-row__title',
				(node) => node.getAttribute("aria-describedby") ?? "",
			);
			expect(owedDescribed).toContain("card-reason-3");
			const notedDescribed = await page.$eval(
				'.bf-row[data-card="1"] .bf-row__title',
				(node) => node.getAttribute("aria-describedby") ?? "",
			);
			expect(notedDescribed).toContain("card-reason-1");
			await page.setViewportSize({ width: 1280, height: 900 });
		},
		CASE_MS,
	);

	test(
		"lets a state row finish its sentence instead of ellipsising it",
		async () => {
			const page = await openPage();
			await page.waitForSelector(".board-row", { timeout: PAINT_MS });
			// The failure this rule exists for (#1327): the row was one line with an ellipsis, so a
			// blocked card's obligation read "waiting on the gateway owner to …" at the card's width.
			const why =
				"the gateway owner has not answered the retry question, and the fixture cannot be pinned until they do";
			const held = await board.store.create({ title: "Held on a schema", paths: [] }, LEAD, clock.now());
			// A pool card is nobody's, and only an owned card parks: claim it, then set it aside.
			await board.store.mutate(held.id, { kind: "claim" }, LEAD, clock.now());
			await board.store.mutate(held.id, { kind: "move", lane: "blocked", why }, LEAD, clock.now());
			await page.reload({ waitUntil: "load" });
			await page.waitForSelector(".board-row", { timeout: PAINT_MS });
			const row = await page.$eval(`.board-row[data-card="${held.id}"] .bf-row__reason`, (node) => {
				const line = node as unknown as { textContent: string | null } & {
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
			const page = await openPage();
			await page.waitForSelector(".board-row", { timeout: PAINT_MS });
			const finished = await board.store.create({ title: "Landed first", paths: [] }, LEAD, clock.now());
			await advance(board.store, finished.id, "done", { owner: LEAD }, clock.now());
			const met = await board.store.create(
				{ title: "Next one", paths: [], note: "a note the order outranks" },
				LEAD,
				clock.now(),
			);
			await board.store.mutate(met.id, { kind: "edit", dependsOn: [finished.id] }, LEAD, clock.now());
			// One read of one card's row: its words, its hover, and the tone it wears.
			const rowOf = (id: string) =>
				page.$eval(`.board-row[data-card="${id}"] .bf-row__reason`, (node) => ({
					words: node.textContent ?? "",
					hover: node.getAttribute("title") ?? "",
					tone: node.getAttribute("data-tone") ?? "",
				}));
			const reload = async () => {
				await page.reload({ waitUntil: "load" });
				await page.waitForSelector(".board-row", { timeout: PAINT_MS });
			};

			await reload();
			// The dependency is named the way the waiting line names one, and the note gives up the row
			// to it: readiness is the decision, a note is history. Muted, because it asks nothing.
			const ready = await rowOf(met.id);
			expect(ready.words).toBe(`ready \u2014 waited on #${finished.id}`);
			expect(ready.hover).toBe(ready.words);
			expect(ready.tone).toBe("muted");

			// The two decisions the record puts ahead of it keep their own sentence.
			await board.store.mutate(met.id, { kind: "shelve", note: "after the release" }, LEAD, clock.now());
			await reload();
			expect((await rowOf(met.id)).words).toBe("shelved \u2014 after the release");
			await board.store.mutate(met.id, { kind: "unshelve" }, LEAD, clock.now());
			await board.store.mutate(met.id, { kind: "offer" }, LEAD, clock.now());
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
			const page = await openPage();
			await page.waitForSelector(".board-row", { timeout: PAINT_MS });
			// A closed card: the meta line carries the name, and the state row above it says only that the
			// card is done — it used to say "done by <the same name>", two lines apart on one card.
			await page.click("#lane-head-done");
			await page.waitForSelector('#lane-done .bf-row[data-card="6"]', { timeout: PAINT_MS });
			const closed = await page.$eval('#lane-done .bf-row[data-card="6"]', (node) => ({
				owner: node.querySelector(".board-row__owner")?.textContent ?? "",
				reason: node.querySelector(".bf-row__reason")?.textContent ?? "",
			}));
			expect(closed.owner).toBe("billing-core");
			expect(closed.reason).toBe("\u2713 done");
			// The pool: no holder word at all, because the lane is the one that says nobody holds it — and
			// every card in it wore the same word. Every other lane holds a card somebody took.
			expect(await page.$$eval("#lane-backlog .board-row .board-row__owner", (nodes) => nodes.length)).toBe(0);
			expect(await page.textContent("#lane-execute .board-row .board-row__owner")).toBe("billing-core");
		},
		CASE_MS,
	);

	test(
		"dates a card from the lane it entered, and dates the last note beside it",
		async () => {
			// A card claimed three days ago and noted five minutes ago: the write age reads "5m" and the card
			// looks freshly touched, which is the lie this stamp exists to stop.
			const now = clock.now();
			const aged = await board.store.create({ title: "Sitting in plan", paths: [] }, LEAD, now - 3 * 86_400_000);
			await board.store.mutate(aged.id, { kind: "claim" }, LEAD, now - 3 * 86_400_000);
			await board.store.mutate(aged.id, { kind: "note", text: "still waiting on the review" }, LEAD, now - 300_000);
			const page = await openPage();
			await page.waitForSelector(`.board-row[data-card="${aged.id}"]`, { timeout: PAINT_MS });
			const face = await page.$eval(`.board-row[data-card="${aged.id}"]`, (node) => {
				const stamp = node.querySelector(".bf-row__meta [data-at]");
				return {
					at: Number(stamp?.getAttribute("data-at") ?? "0"),
					wording: stamp?.getAttribute("data-at-title") ?? "",
					notes: node.querySelector(".board-row__notes")?.textContent ?? "",
					noteWording: node.querySelector(".board-row__notes [data-at]")?.getAttribute("data-at-title") ?? "",
				};
			});
			const record = await board.store.read(aged.id);
			// The lane's moment, not the write's: the stamp is the transition this card entered its lane on,
			// in the dialog's own words, so one fact has one phrase on both surfaces.
			expect(face.wording).toBe("in this lane {age}");
			expect(face.at).toBe(laneSince(record as NonNullable<typeof record>));
			expect(face.at).not.toBe(record?.updatedAt);
			// And the note is a different fact, so it appears beside it rather than replacing it: the count's own
			// stamp names the note's age, and its hover says whose note it was.
			expect(face.notes).toContain("1 note");
			expect(face.noteWording).toStartWith("last note {age} by ");
		},
		CASE_MS,
	);

	test(
		"leads with the title, and sets the rank back beside it",
		async () => {
			const page = await openPage();
			await page.waitForSelector(".board-row", { timeout: PAINT_MS });
			// One face carries both: the seeded execute card has a priority and a title.
			const face = await page.$eval("#lane-execute .board-row", (node) => {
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
				// The card's own box is the check that the height reserved for the title still fits it:
				// it is `overflow:hidden`, so a bigger title that outgrew the face would clip quietly.
				const box = card as unknown as { scrollHeight: number; clientHeight: number };
				return {
					title: step(".bf-row__title"),
					rank: step(".board-row__priority"),
					overflow: box.scrollHeight - box.clientHeight,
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
