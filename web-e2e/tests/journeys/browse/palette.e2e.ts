/**
 * The quick-open palette's empty states and the state its trigger reports.
 */

import { describe, expect, test, harness } from "../../../fixtures/test.ts";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { type BrowseServer, browseRoot, BROWSE_PAINT_MS, mountBrowse } from "../../../fixtures/browse.ts";
import { BrowsePage, type StatusReading } from "../../../pages/browse.page.ts";

describe("the palette's empty state", () => {
	async function statusAt(server: BrowseServer, query: string): Promise<StatusReading> {
		const page = await harness().newPage({ viewport: { width: 1280, height: 800 } });
		const browse = new BrowsePage(page);
		try {
			await browse.goto(server.url);
			await browse.openPalette();
			const before = await browse.paletteStatusText();
			await browse.search(query);
			const status = browse.paletteStatus();
			await expect(status).not.toHaveText(before, { timeout: BROWSE_PAINT_MS });
			await expect(status).toHaveText(/^(?!Searching)[\s\S]+$/, { timeout: BROWSE_PAINT_MS });
			return await browse.paletteStatusReading();
		} finally {
			await browse.close();
		}
	}

	/** One palette root: a dirty one with both refused directories, or a clean one with neither. */
	async function withRoot(kind: "dirty" | "clean", run: (root: BrowseServer) => Promise<void>): Promise<void> {
		const root = browseRoot(`pi-palette-${kind}-`, { "README.md": `# ${kind}\n` });
		if (kind === "dirty") {
			mkdirSync(join(root.root, ".git"), { recursive: true });
			mkdirSync(join(root.root, "node_modules"), { recursive: true });
		}
		const server = await mountBrowse(root.root);
		try {
			await run(server);
		} finally {
			await server.close();
			root.remove();
		}
	}

	test("names the folders the index refused, and how many files it did search", async () => {
		await withRoot("dirty", async (dirty) => {
			const status = await statusAt(dirty, "zzzz");
			expect(status.text).toBe("No matches in 1 file; .git and node_modules not searched.");
			expect(status.clipped).toBe(false);
		});
	});

	test("says a query for an excluded folder is not indexed, rather than No matches", async () => {
		await withRoot("dirty", async (dirty) => {
			expect((await statusAt(dirty, "node_modules/react")).text).toBe(
				"Not indexed: node_modules — open it from the tree.",
			);
			expect((await statusAt(dirty, "/.git/config")).text).toBe("Not indexed: .git — open it from the tree.");
		});
	});

	test("keeps the words it had for a root with nothing refused", async () => {
		await withRoot("clean", async (clean) => {
			expect((await statusAt(clean, "zzzz")).text).toBe("No matches");
		});
	});

	test("reports the palette's state on the button that opens it", async () => {
		await withRoot("clean", async (clean) => {
			const page = await harness().newPage({ viewport: { width: 1280, height: 800 } });
			const browse = new BrowsePage(page);
			try {
				await browse.goto(clean.url);
				await browse.paletteReady();
				expect(await browse.paletteExpanded()).toBe("false");
				await browse.openPalette();
				expect(await browse.paletteExpanded()).toBe("true");
				await browse.closePalette();
				expect(await browse.paletteExpanded()).toBe("false");
			} finally {
				await browse.close();
			}
		});
	});
});
