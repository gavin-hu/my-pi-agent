/**
 * The browse surface's opening: the bare landing's view choice, the card head's menu, and a folded
 * code row's own column.
 */

import { describe, expect, test, harness } from "../../../fixtures/test.ts";
import { BROWSE, viewHref } from "@gavin-hu/pi-bytefly-code/extensions/codebase/shell/views.ts";
import { type BrowseServer, browseRoot, BROWSE_PAINT_MS, mountBrowse } from "../../../fixtures/browse.ts";
import { BrowsePage } from "../../../pages/browse.page.ts";

describe("the bare landing", () => {
	type LandingKind = "tree" | "review";

	async function openLanding(
		address: string,
		stored: string | undefined,
		path: string,
		kind: LandingKind,
	): Promise<{ path: string; tree: number }> {
		const page = await harness().newPage({ viewport: { width: 1280, height: 900 } });
		const browse = new BrowsePage(page);
		try {
			if (stored !== undefined) await browse.seedStoredView(stored);
			await browse.goto(address);
			await browse.waitForPath(path);
			if (kind === "tree") await expect(browse.tree()).toHaveCount(1, { timeout: BROWSE_PAINT_MS });
			else await expect(browse.tree()).toHaveCount(0, { timeout: BROWSE_PAINT_MS });
			return { path: browse.pathname(), tree: await browse.treeCount() };
		} finally {
			await browse.close();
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

	test("a reader with nothing stored lands on the tree @smoke", async () => {
		await withServer(async (server) => {
			const landing = new URL(`${viewHref(BROWSE)}/`, server.origin).toString();
			const at = await openLanding(`${landing}?opening=none`, undefined, "/code/", "tree");
			expect(at.path).toBe("/code/");
			expect(at.tree).toBe(1);
		});
	});

	test("a reader whose last view was the diff lands on the diff, without the tree", async () => {
		await withServer(async (server) => {
			const landing = new URL(`${viewHref(BROWSE)}/`, server.origin).toString();
			const at = await openLanding(`${landing}?opening=stored`, "review", "/code/review", "review");
			expect(at.path).toBe("/code/review");
			expect(at.tree).toBe(0);
		});
	});

	test("a reader whose last view was the tree lands on the tree's own door", async () => {
		await withServer(async (server) => {
			const landing = new URL(`${viewHref(BROWSE)}/`, server.origin).toString();
			const at = await openLanding(`${landing}?opening=browse`, "browse", "/code/browse", "tree");
			expect(at.path).toBe("/code/browse");
			expect(at.tree).toBe(1);
		});
	});

	test("an address that already names a view is left alone", async () => {
		await withServer(async (server) => {
			const at = await openLanding(
				new URL("review?opening=asked", server.url).toString(),
				"browse",
				"/code/review",
				"review",
			);
			expect(at.path).toBe("/code/review");
			expect(at.tree).toBe(0);
		});
	});
});

describe("the card head's menu", () => {
	const PHONE = 390;
	const AT = 1;

	function headFiles(): Record<string, string> {
		return {
			"README.md": "# Aurora Gateway\n\nA small, dependency-free API gateway.\n",
			"src/gateway.ts": "export const port = 8787;\n",
		};
	}

	test("opens from the keyboard, and lands the panel inside the control row", async () => {
		const fixture = browseRoot("pi-browse-head-menu-", headFiles());
		const server = await mountBrowse(fixture.root);
		const page = await harness().newPage({ viewport: { width: PHONE, height: 800 }, deviceScaleFactor: 1 });
		const browse = new BrowsePage(page);
		try {
			await browse.goto(new URL("view/README.md", server.url).toString());
			await expect(browse.fileMenuTrigger()).toBeVisible({ timeout: BROWSE_PAINT_MS });
			const row = await browse.headActionsBox();
			expect(row.clipped).toBe(0);

			await browse.focusFileMenuTrigger();
			await browse.pressKey("Enter");
			await expect(browse.fileMenuPanel()).toBeVisible({ timeout: BROWSE_PAINT_MS });

			const panel = await browse.fileMenuPanelBox();
			const bar = await browse.controlBarBox();
			expect(panel.width).toBeGreaterThan(0);
			expect(panel.clipped).toBe(0);
			expect(panel.left).toBeGreaterThanOrEqual(bar.left - AT);
			expect(panel.right).toBeLessThanOrEqual(bar.right + AT);
			expect(panel.right).toBeLessThanOrEqual(PHONE);

			await browse.pressKey("Escape");
			expect(await browse.fileMenuPanelVisible()).toBe(false);
			expect(await browse.focusedId()).toBe("file-menu-trigger");
		} finally {
			await browse.close();
			await server.close();
			fixture.remove();
		}
	});
});

describe("a folded code row", () => {
	const WIDE = 1280;
	const BAND = 700;
	const AT = 1;
	const LINE =
		'export const HEALTH = "http://127.0.0.1:8787/healthz?probe=gateway&verbose=false&upstream=payments&upstream=orders&upstream=identity&timeout=2500&retries=3&backoff=exponential&trace=all";';

	async function leftsAt(server: BrowseServer, width: number): Promise<number[]> {
		const page = await harness().newPage({ viewport: { width, height: 900 }, deviceScaleFactor: 1 });
		const browse = new BrowsePage(page);
		try {
			await browse.goto(new URL("view/src/long.ts", server.url).toString());
			await expect(browse.codeLine()).toBeAttached({ timeout: BROWSE_PAINT_MS });
			return await browse.codeLineLefts();
		} finally {
			await browse.close();
		}
	}

	async function withLongServer(run: (server: BrowseServer) => Promise<void>): Promise<void> {
		const fixture = browseRoot("pi-browse-panel-", {
			"src/long.ts": [LINE, "export const SMALL = 1;", ""].join("\n"),
		});
		const server = await mountBrowse(fixture.root);
		try {
			await run(server);
		} finally {
			await server.close();
			fixture.remove();
		}
	}

	for (const width of [WIDE, BAND]) {
		test(`resumes on its own column at ${width}`, async () => {
			await withLongServer(async (server) => {
				const lefts = await leftsAt(server, width);
				expect(lefts.length, `the row folded into ${lefts.length} line boxes`).toBeGreaterThan(1);
				const [first] = lefts;
				for (const left of lefts) {
					expect(Math.abs(left - (first as number)), "a continuation starts where the row began").toBeLessThanOrEqual(
						AT,
					);
				}
			});
		});
	}
});
