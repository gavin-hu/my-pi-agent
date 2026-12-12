/**
 * The shipped board page in a browser, over a fixture store a suite seeds.
 *
 * `board-page.ts` serves the page; this boots the reader's side of it — a temp board, a
 * headless Chrome with no profile of its own, and a tab waited until its first frame has
 * landed. Four suites drive that page now (what a reader can do on it, the card dialog, the
 * kind a face wears, and what a frame repaints), each through the one tab `reuse()` hands
 * out, and a bootstrap written twice is how one of them ends up waiting on something the
 * other has moved: a suite passes the board it wants and the clock it is read against, and
 * everything below that is one statement.
 *
 * A machine with no browser has `BOARD_CHROME === undefined`, which a suite hands to
 * `describe.skipIf` so `bun run check` stays green there and still says why nothing ran.
 */

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type Page } from "playwright-core";
import { findChrome } from "../../scripts/capture/chrome.ts";
import type { BoardPeriods } from "@gavin-hu/pi-bytefly-team/extensions/team/view/client.ts";
import { boardConfig } from "@gavin-hu/pi-bytefly-team/extensions/team/card/config.ts";
import { MAX_WIP } from "@gavin-hu/pi-bytefly/lib/record/board/settings.ts";
import type { RosterSession } from "@gavin-hu/pi-bytefly/lib/record/session/roster.ts";
import { type BoardStore, createStore } from "@gavin-hu/pi-bytefly-team/extensions/team/card/door.ts";
import { guarded, launchBrowser, SUITE_VIEWPORT } from "./browser.ts";
import { type PageDisplay, serveBoardPage } from "./board-page.ts";

/** The browser this machine has; absent means a browser suite is skipped, naming `PI_CHROME`. */
export const BOARD_CHROME = findChrome();

/**
 * How long a page gets to show what its fixture holds.
 *
 * Ten seconds, and its reason is narrow: it detects a page that never painted at all. It is not a
 * budget for a slow machine, and it cannot be: the case that spent twenty-five seconds of this
 * (#1607's raise) was not short of time — it waited for a note count the fixture already seeds, which
 * no write could reach (`1b06d6f0e`). A wait that means *the frame landed* says so through
 * {@link awaitFrame} and reds in two seconds naming the count it wanted; this number is left for the
 * paints that must simply happen.
 */
export const BOARD_PAINT_MS = 10_000;

/**
 * How long a frame takes to arrive, when a case is waiting for the frame itself.
 *
 * A frame lands in a couple of hundred milliseconds — the whole rail suite draws five cases in 1.4 s —
 * so two seconds detects a frame that never came without budgeting a loaded machine. That is the
 * distinction {@link BOARD_PAINT_MS} cannot make: this one measures the page, the paint budget measures
 * a failure.
 */
export const FRAME_MS = 2_000;

/**
 * The periods a fixture drives the page on: a mark that clears in half a second, and a tick ten
 * times a second.
 *
 * The mark window has to outlast a store write, an SSE frame and a paint, or a case that waits for
 * the mark to *arrive* races the timer that removes it — 500 ms keeps a frame's latency at roughly
 * a third of the window. A suite that asserts what a reader sees on the shipped page leaves
 * `periods` unset and gets the product's own 1500/1000.
 */
export const SUITE_PERIODS: BoardPeriods = { changeMs: 500, ageTickMs: 100 };

/**
 * Wait until the page has painted twice: once for the change just made, once for the layout behind it.
 *
 * A click or a viewport change leaves the document to the browser to re-lay out, and every assertion
 * after it reads boxes. Two animation frames are that condition — the first callback runs once the
 * browser has painted, the second once the layout that paint asked for has settled — where the
 * `waitForTimeout(100)` these suites used to take was a guess that a loaded four-worker gate overran.
 */
export async function typeFilter(page: Page, text: string): Promise<void> {
	const open = await page.evaluate(
		() => (globalThis as unknown as { bfBoard?: { paletteOpen?: () => boolean } }).bfBoard?.paletteOpen?.() ?? false,
	);
	if (!open) await page.click("#board-quick-open");
	await page.fill("#board-filter", text);
	// The gesture is type-then-close, and closing keeps the query: the page every assertion below
	// reads is the narrowed board, with the bar's trigger saying what it is narrowed to.
	await page.keyboard.press("Escape");
}

export async function drawn(page: Page): Promise<void> {
	await page.evaluate(
		() =>
			new Promise<void>((resolve) => {
				const frame = (globalThis as unknown as { requestAnimationFrame(run: () => void): void }).requestAnimationFrame;
				frame(() => frame(() => resolve()));
			}),
	);
}

/**
 * Wait until the page has ticked: its own count of the times time moved is higher than it was.
 *
 * The tick redraws the ages from the browser's clock, and on a fixture page those stamps carry the
 * fixture's clock — so the redraw changes no text and the only evidence is the count. That is still
 * the product's own doing rather than a sleep asserting the machine was fast enough, which is what
 * this replaces.
 */
async function ticked(page: Page): Promise<void> {
	const ticks = (): Promise<number> =>
		page.evaluate(() => (globalThis as unknown as { bfBoard?: { ticks?: number } }).bfBoard?.ticks ?? 0);
	const before = await ticks();
	await page.waitForFunction(
		(was) => ((globalThis as unknown as { bfBoard?: { ticks?: number } }).bfBoard?.ticks ?? 0) > was,
		before,
		{ timeout: BOARD_PAINT_MS },
	);
}

/**
 * Wait until the page has painted a frame after the count a case read.
 *
 * The page counts its applied frames (`board.frames`, beside `board.ticks`) for exactly this: a case that
 * means *a frame landed* can say so instead of waiting for some content it hopes the frame will change,
 * which reports a missing frame as a content miss at the end of a budget. Read the count before the write
 * and pass it as `after` — the wait then ends on the next frame, and a frame that never comes fails in
 * {@link FRAME_MS} with the count it last saw rather than "timed out".
 *
 * It waits for *a* frame and not for a particular write's: a 5 s sweep also counts. A case that must know
 * its own write landed reads the fact first and waits for it to move (`hold.test.ts`, `1b06d6f0e`) — the
 * frame wait is the weaker question, and saying it out loud is the point.
 */
export async function awaitFrame(page: Page, options: { after?: number; timeoutMs?: number } = {}): Promise<number> {
	const budget = options.timeoutMs ?? FRAME_MS;
	const before = options.after ?? (await frames(page));
	try {
		await page.waitForFunction(
			(was) => ((globalThis as unknown as { bfBoard?: { frames?: number } }).bfBoard?.frames ?? 0) > was,
			before,
			{ timeout: budget, polling: 16 },
		);
	} catch {
		// A frame that never came is the one failure this helper exists to name: say which count it waited
		// for and what it last saw, rather than the runtime's "timed out".
		const seen = await frames(page).catch(() => before);
		throw new Error(
			`no frame in ${String(budget)} ms: waited past ${String(before)}, the page last painted ${String(seen)}`,
		);
	}
	return await frames(page);
}

/** The page's own count of the frames it has applied, or 0 before the client defines the board. */
export async function frames(page: Page): Promise<number> {
	return await page.evaluate(() => (globalThis as unknown as { bfBoard?: { frames?: number } }).bfBoard?.frames ?? 0);
}

/** The window every tab opens at: wide enough for the five lanes, tall enough for the board. */
const VIEWPORT = SUITE_VIEWPORT;

/** What a suite tells the helper about its own board. */
export interface BoardBrowserOptions {
	/** Register the cards the page draws: called once, over the store and the clock. */
	seed: (store: BoardStore, now: number) => Promise<void>;
	/**
	 * The clock every snapshot and every seed reads.
	 *
	 * A page prints ages, so this is what keeps an assertion off the wall clock.
	 */
	now: () => number;
	/** What the page prints for the repository and its store, when the fixture is not a checkout. */
	display?: PageDisplay;
	/** The bus's records to draw, or nothing at all for a page with no bus here. */
	roster?: (now: number) => RosterSession[];
	/**
	 * The team's word for a record, by the address the record carries.
	 *
	 * The page reads a name from the board's `standings/`, and this helper's board is a fixture with
	 * none: a suite that asks what a row is *called* states the slots instead, which is the whole of
	 * what that mapping would have carried.
	 */
	names?: ReadonlyMap<string, string>;
	/**
	 * A bus directory the page reads its roster and its mail queue from.
	 *
	 * A case about who is here and what is waiting draws the rows it hands over; a case about
	 * what those rows *count* has to read files, because a stub cannot disagree with itself.
	 */
	bus?: string;
	/** This machine's host id, so a foreign record is drawn as being elsewhere. */
	host?: string;
	/**
	 * The page's two clocks, in ms; omitted, the shipped pair.
	 *
	 * {@link SUITE_PERIODS} is the short pair for a suite that asserts a mark leaving or an age
	 * moving, and a suite that asserts what a reader sees should leave it alone.
	 */
	periods?: BoardPeriods;
}

/** One board in one browser: the store behind it, and fresh tabs on it. */
export interface BoardBrowser {
	/** The store the page reads, seeded by the suite. */
	store: BoardStore;
	/** The store's directory, for a suite that writes a file beside the cards. */
	directory: string;
	/**
	 * The served address, token and all, for a case that opens a document of its own.
	 *
	 * `reuse()` always reloads this one, and the address is what a tab opens on: a page that answers a
	 * `?view=` has no other way to be opened there, so the suffix is a case's to append.
	 */
	url: string;
	/**
	 * Wait until the page's clock has moved: the badge beside the stream state names a newer age.
	 *
	 * A case that asserts nothing *else* changed needs the page to have ticked, and this is that
	 * evidence — the age tick's own effect, rather than a sleep asserting the machine was fast.
	 */
	ticked(page: Page): Promise<void>;
	/**
	 * The one tab this suite reads, its document reloaded for every case.
	 *
	 * A tab is the expensive half of a boot — measured on a machine with Chrome, ~230 ms against
	 * ~30 ms to reload one already open — so a suite buys one and reloads its document. That is
	 * what a case needs anyway: a document that inherited nothing from the last, with no stream,
	 * no repaint in flight, no filter, fold, tab, mark, or focus. The one thing Playwright keeps
	 * across a reload — the viewport, because it belongs to the tab and not to the document — is
	 * put back before it. The caller must not close the page: `close()` closes the browser, which
	 * closes it.
	 */
	reuse(): Promise<Page>;
	/**
	 * A fresh tab on another page in the same browser, for a suite that serves a second one.
	 *
	 * The browser is the expensive half of a boot, and a second board — a bus's records, a
	 * longer history — is a different store served beside the first rather than a second
	 * machine's worth of Chrome.
	 */
	tab(url: string): Promise<Page>;
	/** Close the browser, the listener, and the temp board; idempotent enough for `afterAll`. */
	close(): Promise<void>;
}

/** The sliver of the DOM the first-frame wait reads. */
interface Lanes {
	hasAttribute(name: string): boolean;
}

/**
 * Wait until the page's first frame has landed, which is what a suite's first assertion needs: a
 * lane drawn from the snapshot rather than from the document's head. The marker is what is read
 * rather than the panel, because the panel is hidden on the tab a suite may have asked for.
 */
async function landed(page: Page): Promise<Page> {
	await page.waitForFunction(
		() =>
			(globalThis as unknown as { document: { getElementById(id: string): Lanes | null } }).document
				.getElementById("board-lanes")
				?.hasAttribute("data-skeleton") === false,
		undefined,
		{ timeout: BOARD_PAINT_MS },
	);
	return page;
}

/** Boot one board and one browser, and hand back the tabs on it. */
export async function openBoardBrowser(options: BoardBrowserOptions): Promise<BoardBrowser> {
	const directory = mkdtempSync(join(tmpdir(), "pi-board-page-"));
	// The caps are out of the way: a page suite seeds many cards under one owner and more than a lane
	// holds, because this fixture is about what the page draws — the limits have their own suites.
	const config = boardConfig({ wip: { perOwner: MAX_WIP, plan: MAX_WIP, execute: MAX_WIP } });
	const store = createStore(directory, { config });
	await store.ensure();
	await options.seed(store, options.now());
	const server = await serveBoardPage({
		store,
		now: options.now,
		...(options.display === undefined ? {} : { display: options.display }),
		...(options.roster === undefined ? {} : { roster: options.roster }),
		// The names ride beside the roster rather than inside it: the page may read its rows from a bus
		// directory instead, and the team's word for a row is a fact about the row either way.
		...(options.names === undefined ? {} : { names: options.names }),
		...(options.bus === undefined ? {} : { bus: options.bus }),
		...(options.host === undefined ? {} : { host: options.host }),
		...(options.periods === undefined ? {} : { periods: options.periods }),
	});
	const browser = await launchBrowser(BOARD_CHROME);
	const tab = async (url: string): Promise<Page> =>
		guarded(browser, async () => {
			const page = await browser.newPage({ viewport: VIEWPORT, reducedMotion: "reduce" });
			await page.goto(url, { waitUntil: "load" });
			return landed(page);
		});
	/** The tab `reuse()` hands out, made on the first call and reloaded on every one after it. */
	let shared: Page | undefined;
	return {
		store,
		directory,
		url: server.url,
		tab,
		ticked,
		reuse: async () =>
			// A dead browser is met here first: this is the reload of a tab that outlives its case, so
			// without the guard the death surfaces as this case's own timeout in a file nothing touched.
			guarded(browser, async () => {
				if (shared === undefined) {
					shared = await tab(server.url);
					return shared;
				}
				// The viewport is the tab's, not the document's, so a case that shrank it would draw the
				// next one's document at that width: put it back before the reload.
				await shared.setViewportSize(VIEWPORT);
				// The tab is the address's too, and a reload keeps the query: a case that switched to Team
				// would open the next one on the Team tab, and a row it drew there is not the row the next
				// case clicked. The view goes with the viewport; the token that makes the page answer stays.
				await shared.evaluate(() => {
					const url = new URL((globalThis as unknown as { location: { href: string } }).location.href);
					url.searchParams.delete("view");
					(
						globalThis as unknown as { history: { replaceState(data: null, title: string, url: string): void } }
					).history.replaceState(null, "", url.toString());
				});
				await shared.reload({ waitUntil: "load" });
				return landed(shared);
			}),
		close: async () => {
			await browser.close();
			await server.close();
			rmSync(directory, { recursive: true, force: true });
		},
	};
}
