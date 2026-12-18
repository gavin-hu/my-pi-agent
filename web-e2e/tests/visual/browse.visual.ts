/**
 * The browse surface's visual matrix: the listing and one file at 390, 900 and 1280, in both
 * appearances, over one fixed tree.
 */

import { mkdirSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, expect, test, harness } from "../../fixtures/test.ts";
import { type BrowseServer, BROWSE_PAINT_MS, mountBrowse } from "../../fixtures/browse.ts";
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

/** The fixed timestamp every fixture file carries, matching the suite's fixed clock date. */
const FIXED_MTIME = new Date(1_760_000_000_000);

describe("the browse surface's visual matrix", () => {
	for (const cell of CELLS) {
		test(`${cell.id}`, async () => {
			await capture(cell);
		});
	}
});

async function capture(cell: VisualCell): Promise<void> {
	// A fixed root per cell keeps the served path in the page stable across runs and platforms.
	const root = join("/tmp", "web-e2e-visual-browse", `${cell.surface}-${cell.width}-${cell.theme}`);
	rmSync(root, { recursive: true, force: true });
	for (const [rel, content] of Object.entries(FILES)) {
		const path = join(root, ...rel.split("/"));
		mkdirSync(dirname(path), { recursive: true });
		writeFileSync(path, content);
		// A fixed mtime keeps the listing's Modified column out of the host's wall clock.
		utimesSync(path, FIXED_MTIME, FIXED_MTIME);
	}
	const server: BrowseServer = await mountBrowse(root);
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
		rmSync(root, { recursive: true, force: true });
	}
}
