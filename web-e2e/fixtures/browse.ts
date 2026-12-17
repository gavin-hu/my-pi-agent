/**
 * The shipped browse page on a loopback port: a temp root, a mounted page, and a fresh tab.
 *
 * The e2e package owns its fixture surface: files are written under a temp directory by the case,
 * `openPage` serves the shipped browse routes over `testMountSource()`, and every tab is closed by
 * the case that opened it. No `test/` import — the fixture is rebuilt from the product's exports.
 */

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { Browser, Page } from "@playwright/test";
import { DEFAULT_CONFIG, type ServeConfig } from "@gavin-hu/pi-bytefly-code/extensions/codebase/config/browse.ts";
import type { GitDiffProvider } from "@gavin-hu/pi-bytefly-code/extensions/codebase/diff/repo.ts";
import { openPage } from "@gavin-hu/pi-bytefly-code/extensions/codebase/page.ts";
import { BROWSE, viewHref } from "@gavin-hu/pi-bytefly-code/extensions/codebase/shell/views.ts";
import { VIEWPORT } from "../playwright.config.ts";
import { testMountSource } from "./serve.ts";

/** How long a browse page gets to paint. */
export const BROWSE_PAINT_MS = 10_000;

/** One temp root a case owns: written files, the directory, and the close that removes it. */
export interface BrowseRoot {
	root: string;
	remove(): void;
}

/** Write a tree of files under a fresh temp directory, owned by the case that asked for it. */
export function browseRoot(prefix: string, files: Record<string, string>): BrowseRoot {
	const base = mkdtempSync(join(tmpdir(), prefix));
	for (const [rel, content] of Object.entries(files)) {
		const path = join(base, ...rel.split("/"));
		mkdirSync(dirname(path), { recursive: true });
		writeFileSync(path, content);
	}
	return { root: base, remove: () => rmSync(base, { recursive: true, force: true }) };
}

/** One served browse page: where it is, and the close it owns. */
export interface BrowseServer {
	url: string;
	origin: string;
	base: string;
	close(): Promise<void>;
}

export interface BrowseOptions {
	config?: ServeConfig;
	diff?: GitDiffProvider;
}

/** Mount the browse page over `root`, with live status off unless a case asks otherwise. */
export async function mountBrowse(root: string, options: BrowseOptions = {}): Promise<BrowseServer> {
	const outcome = await openPage({
		root,
		config: options.config ?? { ...DEFAULT_CONFIG, live: false },
		mount: testMountSource(),
		session: "web-e2e-browse",
		...(options.diff === undefined ? {} : { diff: options.diff }),
	});
	if (outcome.kind !== "served") throw new Error(outcome.reason);
	return {
		url: outcome.page.url,
		origin: outcome.page.origin,
		base: outcome.page.base,
		close: () => outcome.page.close(),
	};
}

/** One fresh tab on a browse address, settled on the page's shell. */
export async function openBrowseTab(
	browser: Browser,
	url: string,
	viewport: { width: number; height: number } = VIEWPORT,
): Promise<Page> {
	const page = await browser.newPage({ viewport, reducedMotion: "reduce" });
	await page.goto(url, { waitUntil: "load" });
	await page.waitForSelector("body.bf-app", { state: "attached", timeout: BROWSE_PAINT_MS });
	return page;
}

/** The tree's routes under the page's root, rebuilt from the product's own view href. */
export function treeBase(server: { origin: string }): string {
	return `${server.origin}${viewHref(BROWSE)}/`;
}
