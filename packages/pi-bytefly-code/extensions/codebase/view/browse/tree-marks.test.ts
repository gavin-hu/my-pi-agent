/**
 * The tree's change marks, on rows the frame that carried them never saw.
 *
 * A frame paints the marks it can see when it arrives. A folder expanded by hand draws its rows
 * afterwards, from `/api/tree`, so the mark for a file inside it has no frame to arrive with: the
 * live fragment keeps the change set it was last sent and repaints from it once those rows exist.
 * Every string assertion in `view/client.test.ts` is green on the defect, because the mark was
 * never in the server's markup at all — only an expanded row can fail, so this suite expands one.
 *
 * It needs a browser; where the machine has none it skips, naming `PI_CHROME`.
 */

import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Page } from "playwright-core";
import { findChrome } from "../../../../../../scripts/capture/chrome.ts";
import { launchBrowser, type TestBrowser } from "../../../../../../test/helpers/browser.ts";
import { holds } from "../../../../../../test/helpers/dom/reads/state.ts";
import { testMountSource } from "../../../../../../test/helpers/serve.ts";
import type { ChangedFile } from "@gavin-hu/pi-bytefly/lib/surface/diff/status.ts";
import { DEFAULT_CONFIG } from "../../config/browse.ts";
import type { GitDiffProvider } from "../../diff/repo.ts";
import { openPage, type Page as FileServer } from "../../page.ts";

/** The browser this machine has; absent means the suite is skipped, naming `PI_CHROME`. */
const CHROME = findChrome();

/** How long one case may take: a boot, a load, an expand and a read of one row. */
const CASE_MS = 30_000;

/** The one changed file the served change list names, and the folder it sits in. */
const CHANGED: ChangedFile = { rel: "sub/a.txt", index: " ", worktree: "M", untracked: false };

/** A change list fixed at one file: what makes a mark appear anywhere on this page. */
const DIFF: GitDiffProvider = {
	list: () => Promise.resolve({ mode: "head", files: [CHANGED], stat: "", insertions: 1, deletions: 0 }),
};

let browser: TestBrowser | undefined;
let server: FileServer | undefined;
let base = "";

/** Open the page, wait for a frame to paint the chip, and expand the named top-level folder. */
async function expandRow(folder: string, child: string): Promise<Page> {
	if (server === undefined || browser === undefined) throw new Error("the suite's page was not served");
	const page: Page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
	await page.goto(server.url, { waitUntil: "load" });
	// The chip is hidden until the first frame paints it, so visible is the proof a frame landed:
	// the mark this suite reads is painted from that frame's change set.
	await page.waitForSelector("#live-state", { state: "visible" });
	// The list item whose own row is this folder's. `> ` is load-bearing: a folder's descendants live
	// in a nested list inside its own item, so an unqualified `:has` also matches every ancestor.
	await page.click(`nav.bf-tree li:has(> .cb-rail-row[data-path="${folder}"]) > .bf-tree__tw--toggle`);
	await page.waitForSelector(`nav.bf-tree .cb-rail-row[data-path="${child}"]`, { state: "attached" });
	return page;
}

/** The tree row for one root-relative path. */
function treeRow(path: string): string {
	return `nav.bf-tree .cb-rail-row[data-path="${path}"]`;
}

describe.skipIf(CHROME === undefined)("the tree's change marks", () => {
	beforeAll(async () => {
		base = mkdtempSync(join(tmpdir(), "pi-browse-marks-"));
		for (const folder of ["sub", "plain"]) mkdirSync(join(base, folder), { recursive: true });
		writeFileSync(join(base, "sub", "a.txt"), "changed\n");
		writeFileSync(join(base, "sub", "b.txt"), "untouched\n");
		writeFileSync(join(base, "plain", "c.txt"), "untouched\n");
		const outcome = await openPage({
			root: base,
			config: DEFAULT_CONFIG,
			mount: testMountSource(),
			session: "tree-marks",
			diff: DIFF,
		});
		if (outcome.kind !== "served") throw new Error(outcome.reason);
		server = outcome.page;
		browser = await launchBrowser(CHROME);
	}, CASE_MS);

	afterAll(async () => {
		await browser?.close();
		await server?.close();
		if (base !== "") rmSync(base, { recursive: true, force: true });
	}, CASE_MS);

	test(
		"marks a changed file in a folder the reader expanded",
		async () => {
			const page = await expandRow("sub", "sub/a.txt");
			try {
				expect(await holds(page, treeRow("sub/a.txt"), ".browse-change")).toBe(true);
			} finally {
				await page.close();
			}
		},
		CASE_MS,
	);

	test(
		"leaves a folder with nothing changed unmarked",
		async () => {
			const page = await expandRow("plain", "plain/c.txt");
			try {
				// The same expand, on a folder the change list never names: a fix that marked every
				// row it repainted would pass the first case and fail this one.
				expect(await holds(page, treeRow("plain/c.txt"), ".browse-change")).toBe(false);
			} finally {
				await page.close();
			}
		},
		CASE_MS,
	);
});
