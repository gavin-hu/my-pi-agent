/**
 * The browse surface in a browser: the landing, the card head's menu, the palette's empty
 * states, the sidebar's reveal and the tree's change marks.
 *
 * Carries the retired browser suites `opening.test.ts` (its four Chrome-driven cases),
 * `head-menu.test.ts`, `palette.test.ts` (its four rendered cases), `reveal.test.ts` and
 * `tree-marks.test.ts`. The Chrome-free claims from `opening` and `palette` stay in gate suites.
 */

import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import type { Browser as TestBrowser, Page } from "@playwright/test";
import { DEFAULT_CONFIG } from "@gavin-hu/pi-bytefly-code/extensions/codebase/config/browse.ts";
import type { GitDiffProvider } from "@gavin-hu/pi-bytefly-code/extensions/codebase/diff/repo.ts";
import type { ChangedFile } from "@gavin-hu/pi-bytefly-code/extensions/codebase/diff/status.ts";
import { BROWSE, viewHref } from "@gavin-hu/pi-bytefly-code/extensions/codebase/shell/views.ts";
import { HOOK_TIMEOUT_MS } from "../../playwright.config.ts";
import { type BrowseServer, browseRoot, BROWSE_PAINT_MS, mountBrowse, openBrowseTab } from "../../fixtures/browse.ts";
import { findChrome, launchChrome } from "../../fixtures/chrome.ts";
import { focusedId, holds, rowBox, textOf } from "../../fixtures/dom.ts";
import { BrowsePage } from "../../pages/browse.page.ts";

const CHROME = findChrome();

let browser: TestBrowser;

beforeAll(async () => {
	if (CHROME !== undefined) browser = await launchChrome(CHROME);
}, HOOK_TIMEOUT_MS);

afterAll(async () => {
	await browser?.close();
}, HOOK_TIMEOUT_MS);

const KEY = "codebase-view";
const TREE = "nav.bf-tree";

describe.skipIf(CHROME === undefined)("the bare landing", () => {
	async function openLanding(address: string, stored: string | undefined): Promise<{ path: string; tree: number }> {
		const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
		try {
			if (stored !== undefined) {
				await page.addInitScript(
					`try { localStorage.setItem(${JSON.stringify(KEY)}, ${JSON.stringify(stored)}); } catch (e) {}`,
				);
			}
			await page.goto(address, { waitUntil: "load" });
			await page.waitForSelector("h1", { state: "attached", timeout: 2000 }).catch(() => undefined);
			return { path: new URL(page.url()).pathname, tree: await page.locator(TREE).count() };
		} finally {
			await page.close();
		}
	}

	async function withServer(run: (server: BrowseServer) => Promise<void>): Promise<void> {
		const fixture = browseRoot("pi-codebase-opening-", { "README.txt": "read first\n" });
		const server = await mountBrowse(fixture.root);
		try {
			await run(server);
		} finally {
			await server.close();
			fixture.remove();
		}
	}

	test("a reader with nothing stored lands on the tree", async () => {
		await withServer(async (server) => {
			const landing = new URL(`${viewHref(BROWSE)}/`, server.origin).toString();
			const at = await openLanding(`${landing}?opening=none`, undefined);
			expect(at.path).toBe("/code/");
			expect(at.tree).toBe(1);
		});
	});

	test("a reader whose last view was the diff lands on the diff, without the tree", async () => {
		await withServer(async (server) => {
			const landing = new URL(`${viewHref(BROWSE)}/`, server.origin).toString();
			const at = await openLanding(`${landing}?opening=stored`, "review");
			expect(at.path).toBe("/code/review");
			expect(at.tree).toBe(0);
		});
	});

	test("a reader whose last view was the tree lands on the tree's own door", async () => {
		await withServer(async (server) => {
			const landing = new URL(`${viewHref(BROWSE)}/`, server.origin).toString();
			const at = await openLanding(`${landing}?opening=browse`, "browse");
			expect(at.path).toBe("/code/browse");
			expect(at.tree).toBe(1);
		});
	});

	test("an address that already names a view is left alone", async () => {
		await withServer(async (server) => {
			const at = await openLanding(new URL("review?opening=asked", server.url).toString(), "browse");
			expect(at.path).toBe("/code/review");
			expect(at.tree).toBe(0);
		});
	});
});

describe.skipIf(CHROME === undefined)("the card head's menu", () => {
	const PHONE = 390;
	const AT = 1;
	const TRIGGER = "#file-menu-trigger";
	const PANEL = ".bf-menu__list";

	function headFiles(): Record<string, string> {
		return {
			"README.md": "# Aurora Gateway\n\nA small, dependency-free API gateway.\n",
			"src/gateway.ts": "export const port = 8787;\n",
		};
	}

	test("opens from the keyboard, and lands the panel inside the control row", async () => {
		const fixture = browseRoot("pi-browse-head-menu-", headFiles());
		const server = await mountBrowse(fixture.root);
		const page = await browser.newPage({ viewport: { width: PHONE, height: 800 }, deviceScaleFactor: 1 });
		try {
			await page.goto(new URL("view/README.md", server.url).toString(), { waitUntil: "load" });
			await page.waitForSelector(TRIGGER, { state: "visible" });
			const row = await rowBox(page, ".browse-head-actions");
			expect(row.clipped).toBe(0);

			await page.focus(TRIGGER);
			await page.keyboard.press("Enter");
			await page.waitForSelector(PANEL, { state: "visible" });

			const panel = await rowBox(page, PANEL);
			const bar = await rowBox(page, ".bf-app__ctl");
			expect(panel.width).toBeGreaterThan(0);
			expect(panel.clipped).toBe(0);
			expect(panel.left).toBeGreaterThanOrEqual(bar.left - AT);
			expect(panel.right).toBeLessThanOrEqual(bar.right + AT);
			expect(panel.right).toBeLessThanOrEqual(PHONE);

			await page.keyboard.press("Escape");
			expect(await page.isVisible(PANEL)).toBe(false);
			expect(await focusedId(page)).toBe(TRIGGER.slice(1));
		} finally {
			await page.close();
			await server.close();
			fixture.remove();
		}
	});

	test("gives the disclosure a thumb's width on a finger, and the mouse's box under a mouse", async () => {
		const fixture = browseRoot("pi-browse-head-menu-", headFiles());
		const server = await mountBrowse(fixture.root);
		const finger = await browser.newPage({
			viewport: { width: PHONE, height: 800 },
			deviceScaleFactor: 1,
			hasTouch: true,
		});
		const desk = await browser.newPage({ viewport: { width: PHONE, height: 800 }, deviceScaleFactor: 1 });
		try {
			const url = new URL("view/README.md", server.url).toString();
			await finger.goto(url, { waitUntil: "load" });
			await finger.waitForSelector(TRIGGER, { state: "visible" });
			const touched = await finger.locator(TRIGGER).boundingBox();
			expect(Math.round(touched?.width ?? 0), "a thumb gets 44 across").toBeGreaterThanOrEqual(44);
			expect(Math.round(touched?.height ?? 0), "and 44 down").toBeGreaterThanOrEqual(44);

			await desk.goto(url, { waitUntil: "load" });
			await desk.waitForSelector(TRIGGER, { state: "visible" });
			const moused = await desk.locator(TRIGGER).boundingBox();
			expect(Math.round(moused?.width ?? 0), "a mouse keeps a box under the finger's 44").toBeLessThan(44);
		} finally {
			await finger.goto("about:blank");
			await finger.close();
			await desk.goto("about:blank");
			await desk.close();
			await server.close();
			fixture.remove();
		}
	});
});

describe.skipIf(CHROME === undefined)("the palette's empty state", () => {
	interface Status {
		text: string;
		clipped: boolean;
		height: number;
	}

	async function statusAt(server: BrowseServer, query: string): Promise<Status> {
		const page: Page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
		try {
			await page.goto(server.url, { waitUntil: "load" });
			const browse = new BrowsePage(page);
			await browse.openPalette();
			const before = await textOf(page, ".bf-dialog__status");
			await browse.search(query);
			await page.waitForFunction(
				(previous) => {
					const doc = (
						globalThis as unknown as { document: { querySelector(s: string): { textContent: string } | null } }
					).document;
					const text = doc.querySelector(".bf-dialog__status")?.textContent ?? "";
					return text !== "" && !text.startsWith("Searching") && text !== previous;
				},
				before,
				{ timeout: BROWSE_PAINT_MS },
			);
			const [text, row] = await Promise.all([textOf(page, ".bf-dialog__status"), rowBox(page, ".bf-dialog__status")]);
			return { text, clipped: row.clipped > 1, height: Math.round(row.height) };
		} finally {
			await page.close();
		}
	}

	/** One palette root: a dirty one with both refused directories, and a clean one with neither. */
	async function withRoots(run: (roots: { dirty: BrowseServer; clean: BrowseServer }) => Promise<void>): Promise<void> {
		const dirtyRoot = browseRoot("pi-palette-dirty-", { "README.md": "# dirty\n" });
		mkdirSync(join(dirtyRoot.root, ".git"), { recursive: true });
		mkdirSync(join(dirtyRoot.root, "node_modules"), { recursive: true });
		const cleanRoot = browseRoot("pi-palette-clean-", { "README.md": "# clean\n" });
		const dirty = await mountBrowse(dirtyRoot.root);
		const clean = await mountBrowse(cleanRoot.root);
		try {
			await run({ dirty, clean });
		} finally {
			await dirty.close();
			await clean.close();
			dirtyRoot.remove();
			cleanRoot.remove();
		}
	}

	test("names the folders the index refused, and how many files it did search", async () => {
		await withRoots(async ({ dirty }) => {
			const status = await statusAt(dirty, "zzzz");
			expect(status.text).toBe("No matches in 1 file; .git and node_modules not searched.");
			expect(status.clipped).toBe(false);
		});
	});

	test("says a query for an excluded folder is not indexed, rather than No matches", async () => {
		await withRoots(async ({ dirty }) => {
			expect((await statusAt(dirty, "node_modules/react")).text).toBe(
				"Not indexed: node_modules — open it from the tree.",
			);
			expect((await statusAt(dirty, "/.git/config")).text).toBe("Not indexed: .git — open it from the tree.");
		});
	});

	test("keeps the words it had for a root with nothing refused", async () => {
		await withRoots(async ({ clean }) => {
			expect((await statusAt(clean, "zzzz")).text).toBe("No matches");
		});
	});

	test("reports the palette's state on the button that opens it", async () => {
		await withRoots(async ({ clean }) => {
			const page: Page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
			try {
				await page.goto(clean.url, { waitUntil: "load" });
				const browse = new BrowsePage(page);
				await browse.paletteReady();
				expect(await page.getAttribute("#quick-open", "aria-expanded")).toBe("false");
				await browse.openPalette();
				expect(await page.getAttribute("#quick-open", "aria-expanded")).toBe("true");
				await browse.closePalette();
				expect(await page.getAttribute("#quick-open", "aria-expanded")).toBe("false");
			} finally {
				await page.close();
			}
		});
	});
});

describe.skipIf(CHROME === undefined)("the sidebar's reveal", () => {
	const WIDE = 1280;
	const HEIGHT = 900;
	const BAND = 840;
	const ABOVE = 45;
	const ROW = "nav.bf-tree .cb-rail-row[aria-current]";
	const RAIL_BOX = ".bf-rail__list";
	const SIDEBAR = ".bf-app__sidebar";
	const SUMMARY = ".bf-panel__summary";
	const AT = 1;

	interface Place {
		path: string;
		scroll: number;
		boxHeight: number;
		rowHeight: number;
		inside: boolean;
		open: boolean;
	}

	interface Laid {
		open?: boolean;
		scrollTop: number;
	}
	type Box = { document: { querySelector(selector: string): Laid | null } };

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

	function revealFiles(): Record<string, string> {
		const files: Record<string, string> = {};
		for (let index = 0; index < ABOVE; index++) {
			files[`sub/n${String(index).padStart(2, "0")}.txt`] = "row\n";
		}
		files["sub/zzz.txt"] = "the page this suite opens\n";
		files["README.txt"] = "read first\n";
		return files;
	}

	async function placeOf(server: BrowseServer, rel: string, width: number, box: string): Promise<Place> {
		const page = await browser.newPage({ viewport: { width, height: HEIGHT }, deviceScaleFactor: 1 });
		try {
			await page.goto(new URL(`view/${rel}`, server.url).toString(), { waitUntil: "load" });
			await page.waitForSelector(ROW, { state: "attached" });
			return (await page.evaluate(readPlace(box))) as Place;
		} finally {
			await page.close();
		}
	}

	async function withRevealServer(run: (server: BrowseServer) => Promise<void>): Promise<void> {
		const fixture = browseRoot("pi-browse-reveal-", revealFiles());
		const server = await mountBrowse(fixture.root);
		try {
			await run(server);
		} finally {
			await server.close();
			fixture.remove();
		}
	}

	test("opens the rail on the file the page draws", async () => {
		await withRevealServer(async (server) => {
			const place = await placeOf(server, "sub/zzz.txt", WIDE, RAIL_BOX);
			expect(place.path).toBe("sub/zzz.txt");
			expect(place.boxHeight).toBeGreaterThan(0);
			expect(place.scroll, "the rail's own box scrolled to the page's row").toBeGreaterThan(0);
			expect(place.inside, "a reader can see the row the page is about").toBe(true);
		});
	});

	test("leaves a tree that fits alone", async () => {
		await withRevealServer(async (server) => {
			const place = await placeOf(server, "README.txt", WIDE, RAIL_BOX);
			expect(place.path).toBe("README.txt");
			expect(place.inside).toBe(true);
			expect(place.scroll, "a row already in view is left where it is").toBe(0);
		});
	});

	test("waits for the band to be opened below the fold", async () => {
		await withRevealServer(async (server) => {
			const place = await placeOf(server, "sub/zzz.txt", BAND, SIDEBAR);
			expect(place.open).toBe(false);
			expect(place.boxHeight).toBe(45);
			expect(place.inside, "a closed band shows its summary, not a row of the tree").toBe(false);
			expect(place.scroll).toBe(0);
		});
	});

	test("reveals the row in the sidebar's own box once the band opens", async () => {
		await withRevealServer(async (server) => {
			const page = await browser.newPage({ viewport: { width: BAND, height: HEIGHT }, deviceScaleFactor: 1 });
			try {
				await page.goto(new URL("view/sub/zzz.txt", server.url).toString(), { waitUntil: "load" });
				await page.waitForSelector(ROW, { state: "attached" });
				await page.click(SUMMARY);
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
		});
	});
});

describe.skipIf(CHROME === undefined)("the tree's change marks", () => {
	const CHANGED: ChangedFile = { rel: "sub/a.txt", index: " ", worktree: "M", untracked: false };
	const DIFF: GitDiffProvider = {
		list: () => Promise.resolve({ mode: "head", files: [CHANGED], stat: "", insertions: 1, deletions: 0 }),
	};

	async function expandRow(server: BrowseServer, folder: string, child: string): Promise<Page> {
		const page = await openBrowseTab(browser, server.url, { width: 1280, height: 800 });
		await page.waitForSelector("#live-state", { state: "visible" });
		await new BrowsePage(page).expandFolder(folder, child);
		return page;
	}

	async function withMarksServer(run: (server: BrowseServer) => Promise<void>): Promise<void> {
		const fixture = browseRoot("pi-browse-marks-", {
			"sub/a.txt": "changed\n",
			"sub/b.txt": "untouched\n",
			"plain/c.txt": "untouched\n",
		});
		const server = await mountBrowse(fixture.root, { config: DEFAULT_CONFIG, diff: DIFF });
		try {
			await run(server);
		} finally {
			await server.close();
			fixture.remove();
		}
	}

	test("marks a changed file in a folder the reader expanded", async () => {
		await withMarksServer(async (server) => {
			const page = await expandRow(server, "sub", "sub/a.txt");
			try {
				expect(await holds(page, 'nav.bf-tree .cb-rail-row[data-path="sub/a.txt"]', ".browse-change")).toBe(true);
			} finally {
				await page.close();
			}
		});
	});

	test("leaves a folder with nothing changed unmarked", async () => {
		await withMarksServer(async (server) => {
			const page = await expandRow(server, "plain", "plain/c.txt");
			try {
				expect(await holds(page, 'nav.bf-tree .cb-rail-row[data-path="plain/c.txt"]', ".browse-change")).toBe(false);
			} finally {
				await page.close();
			}
		});
	});
});
