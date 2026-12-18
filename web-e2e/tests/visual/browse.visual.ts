/**
 * The browse surface's visual matrix: the listing and one file at 390, 900 and 1280, in both
 * appearances, over one fixed tree.
 */

import { describe, expect, test, harness } from "../../fixtures/test.ts";
import { type BrowseServer, browseRoot, BROWSE_PAINT_MS, mountBrowse } from "../../fixtures/browse.ts";
import { settle, snapshot, visualCells, type VisualCell } from "../../fixtures/visual.ts";

const FILES: Record<string, string> = {
	"README.md": [
		"# Aurora Gateway",
		"",
		"A small, dependency-free API gateway that fronts a handful of internal services.",
		"",
		"## Quick start",
		"",
		"Install the binary:",
		"",
		"```bash",
		"aurora serve --config ./aurora.toml",
		"```",
		"",
		"## License",
		"",
		"MIT.",
	].join("\n"),
	"docs/guide.md": "# Operations guide\n\n## Rollout\n\n1. Drain the pool.\n",
	"src/gateway.ts": "export const port = 8787;\n",
};

const CELLS = visualCells("browse-listing", "browse-file");

describe("the browse surface's visual matrix", () => {
	for (const cell of CELLS) {
		test(`${cell.id}`, async () => {
			await capture(cell);
		});
	}
});

async function capture(cell: VisualCell): Promise<void> {
	const fixture = browseRoot("pi-visual-browse-", FILES);
	const server: BrowseServer = await mountBrowse(fixture.root);
	const page = await harness().newPage({
		viewport: { width: cell.width, height: cell.height },
		deviceScaleFactor: 1,
		reducedMotion: "reduce",
	});
	try {
		const rel = cell.surface === "browse-file" ? "view/README.md" : "browse/";
		await page.goto(new URL(rel, server.url).toString(), { waitUntil: "load" });
		await expect(page.locator(".bf-pane__column")).toBeVisible({ timeout: BROWSE_PAINT_MS });
		await settle(page, cell.theme);
		await snapshot(page, cell.id);
	} finally {
		await page.close().catch(() => undefined);
		await server.close();
		fixture.remove();
	}
}
