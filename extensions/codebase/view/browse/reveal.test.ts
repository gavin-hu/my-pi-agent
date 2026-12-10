/**
 * The sidebar opens on the page's own row.
 *
 * A click is a whole document, so the rail is rebuilt on every navigation and opens at the top —
 * but the server draws the current path's ancestors open and marks the row, so the page's own row
 * is already in the tree. What was missing is the reveal: `aria-current` had one consumer, the tab
 * stop, and the rail stayed at zero however deep the file. Every string assertion in `view/client.test.ts`
 * is green on that defect, because the row was in the markup and only a laid-out page says where.
 *
 * The two boxes are named here rather than discovered: the shell makes `.bf-rail__list` the scroller
 * above the fold and the sidebar itself the scroller in the band, and it is the client's walk that
 * has to land on them. A suite that re-ran the walk would agree with a wrong answer.
 *
 * It needs a browser; where the machine has none it skips, naming `PI_CHROME`.
 */

import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { findChrome } from "../../../../scripts/capture/chrome.ts";
import { launchBrowser, type TestBrowser } from "../../../../test/helpers/browser.ts";
import { testMountSource } from "../../../../test/helpers/serve.ts";
import { DEFAULT_CONFIG } from "../../config/browse.ts";
import { createFileServer, type FileServer } from "../../transport/browse/server.ts";

/** The browser this machine has; absent means the suite is skipped, naming `PI_CHROME`. */
const CHROME = findChrome();

/** How long one case may take: a boot, a load, and a read of one box. */
const CASE_MS = 30_000;

/** The window the page is read at: tall enough that the rail scrolls, and the band's own width. */
const WIDE = 1280;
const HEIGHT = 900;
const BAND = 840;

/** How many rows the current file has above it, so it cannot be on screen when the page opens. */
const ABOVE = 45;

/** The row the page draws as current, and the sidebar's two states. */
const ROW = "nav.bf-tree .bf-tree__row[aria-current]";
const RAIL_BOX = ".bf-rail__list";
const SIDEBAR = ".bf-app__sidebar";
const SUMMARY = ".bf-panel__summary";

/** The subpixel a rect comparison allows: both boxes are read at `deviceScaleFactor: 1`. */
const AT = 1;

/** What one read of the page says: the box's own offset, and where the row landed in it. */
interface Place {
	/** The path the row names, so a read cannot pass by finding the wrong row. */
	path: string;
	/** The box's scroll offset. */
	scroll: number;
	/** The box's height: the summary's own row for the closed band, which draws no list at all. */
	boxHeight: number;
	/** The row's height: a closed band's content keeps its layout boxes without being painted. */
	rowHeight: number;
	/** Whether the row is wholly inside the box's band, with a subpixel of slack. */
	inside: boolean;
	/** Whether the sidebar's disclosure is open. */
	open: boolean;
}

/**
 * The slice of the page a predicate touches, declared rather than assumed: this project compiles
 * without a DOM lib, and the page guarantees the element it asks for.
 */
interface Laid {
	open?: boolean;
	scrollTop: number;
}

/** A box read from inside the page by `waitForFunction`, which cannot be handed a string. */
type Box = { document: { querySelector(selector: string): Laid | null } };

/**
 * Read one page as the browser laid it out.
 *
 * The expression is a string for the same reason the project's other browser suites write them:
 * this compiles without a DOM lib, so a predicate over `document` is text, not TypeScript.
 */
function readPlace(box: string): string {
	return `(function () {
	var row = document.querySelector(${JSON.stringify(ROW)});
	var box = document.querySelector(${JSON.stringify(box)});
	var panel = document.querySelector(${JSON.stringify(SIDEBAR)});
	if (!row || !box) throw new Error("the page drew no row, or no box, to read");
	var outer = box.getBoundingClientRect();
	var inner = row.getBoundingClientRect();
	return {
		path: row.getAttribute("data-path") || "",
		scroll: box.scrollTop,
		boxHeight: outer.height,
		rowHeight: inner.height,
		inside: inner.top >= outer.top - ${AT} && inner.bottom <= outer.bottom + ${AT},
		open: !!(panel && panel.open)
	};
})()`;
}

let browser: TestBrowser | undefined;
let server: FileServer | undefined;
let base = "";

/** Load one page at one width, and read the named box once it has stopped moving. */
async function placeOf(rel: string, width: number, box: string): Promise<Place> {
	if (server === undefined || browser === undefined) throw new Error("the suite's page was not served");
	const page = await browser.newPage({ viewport: { width, height: HEIGHT }, deviceScaleFactor: 1 });
	try {
		await page.goto(new URL(`view/${rel}`, server.url).toString(), { waitUntil: "load" });
		await page.waitForSelector(ROW, { state: "attached" });
		return (await page.evaluate(readPlace(box))) as Place;
	} finally {
		await page.close();
	}
}

describe.skipIf(CHROME === undefined)("the sidebar's reveal", () => {
	beforeAll(async () => {
		base = mkdtempSync(join(tmpdir(), "pi-browse-reveal-"));
		const write = (rel: string, content: string): void => {
			const path = join(base, ...rel.split("/"));
			mkdirSync(dirname(path), { recursive: true });
			writeFileSync(path, content);
		};
		// The current row has to be below the fold to prove anything: folders sort first, so the
		// deep row is the last child of the first folder rather than a folder's only child.
		for (let index = 0; index < ABOVE; index++) write(`sub/n${String(index).padStart(2, "0")}.txt`, "row\n");
		write("sub/zzz.txt", "the page this suite opens\n");
		// A root-level file, and a second folder after the first in name order: the guard's case, where
		// nothing is below the fold and a reveal would be a warp.
		write("README.txt", "read first\n");
		const outcome = await createFileServer({
			root: base,
			config: { ...DEFAULT_CONFIG, live: false },
			mount: testMountSource(),
			session: "reveal",
		});
		if (outcome.kind !== "served") throw new Error(outcome.reason);
		server = outcome.server;
		browser = await launchBrowser(CHROME);
	}, CASE_MS);

	afterAll(async () => {
		await browser?.close();
		await server?.close();
		if (base !== "") rmSync(base, { recursive: true, force: true });
	}, CASE_MS);

	test(
		"opens the rail on the file the page draws",
		async () => {
			// The rail starts at the top of the document, so the reveal is the only thing that can
			// have moved it — and the row it reveals is the page's own, not the first row it found.
			const place = await placeOf("sub/zzz.txt", WIDE, RAIL_BOX);
			expect(place.path).toBe("sub/zzz.txt");
			expect(place.boxHeight).toBeGreaterThan(0);
			expect(place.scroll, "the rail's own box scrolled to the page's row").toBeGreaterThan(0);
			expect(place.inside, "a reader can see the row the page is about").toBe(true);
		},
		CASE_MS,
	);

	test(
		"leaves a tree that fits alone",
		async () => {
			// The same page shape, with its row in the band the box already shows: a reveal that moved
			// unconditionally would centre this row and say it had kept a place nobody lost.
			const place = await placeOf("README.txt", WIDE, RAIL_BOX);
			expect(place.path).toBe("README.txt");
			expect(place.inside).toBe(true);
			expect(place.scroll, "a row already in view is left where it is").toBe(0);
		},
		CASE_MS,
	);

	test(
		"waits for the band to be opened below the fold",
		async () => {
			// The band is a closed disclosure at load, so the 45px a reader sees is the summary row and
			// nothing else: the tree inside it keeps its layout boxes without being painted, which is why
			// the row has a height and is still not in the band. Nothing has moved it either — the reveal
			// is the opener's, not the load's.
			const place = await placeOf("sub/zzz.txt", BAND, SIDEBAR);
			expect(place.open).toBe(false);
			expect(place.boxHeight).toBe(45);
			expect(place.inside, "a closed band shows its summary, not a row of the tree").toBe(false);
			expect(place.scroll).toBe(0);
		},
		CASE_MS,
	);

	test(
		"reveals the row in the sidebar's own box once the band opens",
		async () => {
			// Below the fold the list stops scrolling and the sidebar is the box, so the client's walk
			// is what has to find it: a reveal pinned to `.bf-rail__list` scrolls nothing here.
			if (server === undefined || browser === undefined) throw new Error("the suite's page was not served");
			const page = await browser.newPage({ viewport: { width: BAND, height: HEIGHT }, deviceScaleFactor: 1 });
			try {
				await page.goto(new URL("view/sub/zzz.txt", server.url).toString(), { waitUntil: "load" });
				await page.waitForSelector(ROW, { state: "attached" });
				await page.click(SUMMARY);
				// The disclosure dispatches its toggle after the click returns, so the reveal is waited
				// for rather than sampled. The predicate is a function and not a string: the served page's
				// CSP has no `unsafe-eval`, so a string is refused by the browser rather than run.
				await page.waitForFunction(
					(selector: string) => {
						const box = (globalThis as unknown as Box).document.querySelector(selector);
						return box !== null && box.open === true && box.scrollTop > 0;
					},
					SIDEBAR,
					{ timeout: 5_000 },
				);
				const place = (await page.evaluate(readPlace(SIDEBAR))) as Place;
				expect(place.open).toBe(true);
				expect(place.boxHeight).toBeGreaterThan(0);
				expect(place.scroll, "the sidebar itself is the box below the fold").toBeGreaterThan(0);
				expect(place.inside, "the row the page is about is in the band a reader can see").toBe(true);
			} finally {
				await page.close();
			}
		},
		CASE_MS,
	);
});
