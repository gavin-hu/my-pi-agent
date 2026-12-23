/**
 * The tree's sidebar reveal and its change marks.
 */

import { describe, expect, test, harness } from "../../../fixtures/test.ts";
import { DEFAULT_CONFIG } from "@gavin-hu/pi-bytefly-code/extensions/codebase/config/browse.ts";
import type { GitDiffProvider } from "@gavin-hu/pi-bytefly-code/extensions/codebase/diff/repo.ts";
import type { ChangedFile } from "@gavin-hu/pi-bytefly-code/extensions/codebase/diff/status.ts";
import {
	type BrowseServer,
	browseRoot,
	BROWSE_PAINT_MS,
	mountBrowse,
	openBrowseTab,
} from "../../../fixtures/browse.ts";
import { BrowsePage, type Place } from "../../../pages/browse.page.ts";

describe("the sidebar's reveal", () => {
	const WIDE = 1280;
	const HEIGHT = 900;
	const BAND = 840;
	const ABOVE = 45;

	function revealFiles(): Record<string, string> {
		const files: Record<string, string> = {};
		for (let index = 0; index < ABOVE; index++) {
			files[`sub/n${String(index).padStart(2, "0")}.txt`] = "row\n";
		}
		files["sub/zzz.txt"] = "the page this suite opens\n";
		files["README.txt"] = "read first\n";
		return files;
	}

	async function placeOf(server: BrowseServer, rel: string, width: number, box: "rail" | "sidebar"): Promise<Place> {
		const page = await harness().newPage({ viewport: { width, height: HEIGHT }, deviceScaleFactor: 1 });
		const browse = new BrowsePage(page);
		try {
			await browse.goto(new URL(`view/${rel}`, server.url).toString());
			await expect(browse.treeCurrentRow()).toBeAttached({ timeout: BROWSE_PAINT_MS });
			return await browse.place(box);
		} finally {
			await browse.close();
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
			const place = await placeOf(server, "sub/zzz.txt", WIDE, "rail");
			expect(place.path).toBe("sub/zzz.txt");
			expect(place.boxHeight).toBeGreaterThan(0);
			expect(place.scroll, "the rail's own box scrolled to the page's row").toBeGreaterThan(0);
			expect(place.inside, "a reader can see the row the page is about").toBe(true);
		});
	});

	test("leaves a tree that fits alone", async () => {
		await withRevealServer(async (server) => {
			const place = await placeOf(server, "README.txt", WIDE, "rail");
			expect(place.path).toBe("README.txt");
			expect(place.inside).toBe(true);
			expect(place.scroll, "a row already in view is left where it is").toBe(0);
		});
	});

	test("waits for the band to be opened below the fold", async () => {
		await withRevealServer(async (server) => {
			const place = await placeOf(server, "sub/zzz.txt", BAND, "sidebar");
			expect(place.open).toBe(false);
			expect(place.boxHeight).toBe(45);
			expect(place.inside, "a closed band shows its summary, not a row of the tree").toBe(false);
			expect(place.scroll).toBe(0);
		});
	});

	test("reveals the row in the sidebar's own box once the band opens", async () => {
		await withRevealServer(async (server) => {
			const page = await harness().newPage({ viewport: { width: BAND, height: HEIGHT }, deviceScaleFactor: 1 });
			const browse = new BrowsePage(page);
			try {
				await browse.goto(new URL("view/sub/zzz.txt", server.url).toString());
				await expect(browse.treeCurrentRow()).toBeAttached({ timeout: BROWSE_PAINT_MS });
				await browse.openBand();
				await expect(browse.sidebar()).toHaveJSProperty("open", true, { timeout: 5_000 });
				await expect.poll(() => browse.sidebarScrollTop(), { timeout: 5_000 }).toBeGreaterThan(0);
				const place = await browse.place("sidebar");
				expect(place.open).toBe(true);
				expect(place.boxHeight).toBeGreaterThan(0);
				expect(place.scroll, "the sidebar itself is the box below the fold").toBeGreaterThan(0);
				expect(place.inside, "the row the page is about is in the band a reader can see").toBe(true);
			} finally {
				await browse.close();
			}
		});
	});
});

describe("the tree's change marks", () => {
	const CHANGED: ChangedFile = { rel: "sub/a.txt", index: " ", worktree: "M", untracked: false };
	const DIFF: GitDiffProvider = {
		list: () => Promise.resolve({ mode: "head", files: [CHANGED], stat: "", insertions: 1, deletions: 0 }),
	};

	async function expandRow(server: BrowseServer, folder: string, child: string): Promise<BrowsePage> {
		const page = await openBrowseTab(server.url, { width: 1280, height: 800 });
		const browse = new BrowsePage(page);
		await expect(browse.liveState()).toBeVisible({ timeout: BROWSE_PAINT_MS });
		await browse.expandFolder(folder, child);
		return browse;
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
			const browse = await expandRow(server, "sub", "sub/a.txt");
			try {
				const mark = browse.changeMark("sub/a.txt");
				await expect(mark).toHaveCount(1);
				const row = browse.treeRow("sub/a.txt");
				const nameBox = await row.locator(".cb-rail-row__name").boundingBox();
				const markBox = await mark.boundingBox();
				const rowBox = await row.boundingBox();
				if (!nameBox || !markBox || !rowBox) throw new Error("the row did not draw its name and mark");
				// The dot sits beside the name on its line, never in a second grid row under the icon.
				expect(markBox.y).toBeGreaterThanOrEqual(nameBox.y - 1);
				expect(markBox.y + markBox.height).toBeLessThanOrEqual(nameBox.y + nameBox.height + 1);
				expect(markBox.x).toBeGreaterThanOrEqual(nameBox.x);
				expect(rowBox.height).toBeLessThan(nameBox.height + 12);
			} finally {
				await browse.close();
			}
		});
	});

	test("leaves a folder with nothing changed unmarked", async () => {
		await withMarksServer(async (server) => {
			const browse = await expandRow(server, "plain", "plain/c.txt");
			try {
				await expect(browse.changeMark("plain/c.txt")).toHaveCount(0);
			} finally {
				await browse.close();
			}
		});
	});
});
