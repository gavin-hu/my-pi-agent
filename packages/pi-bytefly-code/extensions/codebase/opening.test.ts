/**
 * The bare landing, and the view a reader left the page in.
 *
 * One page, two drawings: `/code` is the root, and a reader who works in the diff should not be
 * handed the tree every time they come back. The frame loads one script before paint, and that script
 * reads the view this reader last took. So this suite drives a real browser and reads where it ended
 * up — never the script's text, which is green on a navigation into a refusal.
 *
 * The script is a served file rather than a tag, and that is not a preference: every page carries
 * `script-src 'self'`, so an inline script never runs. A case here would have passed on the markup
 * and failed in life, which is exactly what the first version of this suite proved.
 *
 * The fixture is a plain directory, so the diff a stored view points at refuses the comparison it
 * cannot read. That is what the second case measures: the address moved, and the document read is
 * not the tree's.
 */

import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { findChrome } from "../../../../scripts/capture/chrome.ts";
import { launchBrowser, type TestBrowser } from "../../../../test/helpers/browser.ts";
import { testMountSource } from "../../../../test/helpers/serve.ts";
import { DEFAULT_CONFIG } from "./config/browse.ts";
import { openPage, type Page as CodebasePage } from "./page.ts";
import { BROWSE, viewHref } from "./shell/views.ts";

const CHROME = findChrome();
const CASE_MS = 30_000;

/** The key the switch writes and the landing reads. */
const KEY = "codebase-view";

/** The tree's own markup: a landing that drew it is a landing the wrong reader watched. */
const TREE = "nav.bf-tree";

let browser: TestBrowser | undefined;
let server: CodebasePage | undefined;
let root = "";

describe.skipIf(CHROME === undefined)("the bare landing", () => {
	beforeAll(async () => {
		root = mkdtempSync(join(tmpdir(), "pi-codebase-opening-"));
		writeFileSync(join(root, "README.txt"), "read first\n");
		const outcome = await openPage({
			root,
			config: { ...DEFAULT_CONFIG, live: false },
			mount: testMountSource(),
			session: "opening",
		});
		if (outcome.kind !== "served") throw new Error(outcome.reason);
		server = outcome.page;
		browser = await launchBrowser(CHROME);
	}, CASE_MS);

	afterAll(async () => {
		await browser?.close();
		await server?.close();
		if (root !== "") rmSync(root, { recursive: true, force: true });
	}, CASE_MS);

	/** The landing: the page's root, which is the one address that re-applies the stored view. */
	const landing = (page: CodebasePage): string => new URL(`${viewHref(BROWSE)}/`, page.origin).toString();

	/**
	 * Open an address in a tab with a view stored first, and read where it ended up.
	 *
	 * A tab of its own per case: `localStorage` outlives a document at one origin, so a shared tab
	 * would let the first case's empty store and the second's key pass or fail by order.
	 */
	async function open(address: string, stored: string | undefined): Promise<{ path: string; tree: number }> {
		if (browser === undefined || server === undefined) throw new Error("the suite's page was not served");
		const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
		try {
			if (stored !== undefined) {
				await page.addInitScript(
					`try { localStorage.setItem(${JSON.stringify(KEY)}, ${JSON.stringify(stored)}); } catch (e) {}`,
				);
			}
			await page.goto(address, { waitUntil: "load" });
			// The landing's navigation is a document load of its own, so `load` is the settle; the h1 wait
			// is tolerant because the diff a stored view reaches may answer a page with no heading on a
			// fixture that is not a repository. What this suite reads is the address, and whether the tree
			// was drawn.
			await page.waitForSelector("h1", { state: "attached", timeout: 2000 }).catch(() => undefined);
			return { path: new URL(page.url()).pathname, tree: await page.locator(TREE).count() };
		} finally {
			await page.close();
		}
	}

	test(
		"serves the decision as a file, because a page may not run a tag of its own",
		async () => {
			if (server === undefined) throw new Error("the suite's page was not served");
			const answer = await fetch(new URL("landing.js", server.url));
			expect(answer.status).toBe(200);
			const body = await answer.text();
			// The two facts the page would otherwise have had to write into a tag: every view's
			// address, and the one address that is a landing.
			expect(body).toContain('"review":"/code/review"');
			expect(body).toContain('"/code"');
			expect(body).toContain("localStorage.getItem");
		},
		CASE_MS,
	);

	test(
		"a reader with nothing stored lands on the tree",
		async () => {
			if (server === undefined) throw new Error("the suite's page was not served");
			const at = await open(`${landing(server)}?opening=none`, undefined);
			expect(at.path).toBe("/code/");
			expect(at.tree).toBe(1);
		},
		CASE_MS,
	);

	test(
		"a reader whose last view was the diff lands on the diff, without the tree",
		async () => {
			if (server === undefined) throw new Error("the suite's page was not served");
			const at = await open(`${landing(server)}?opening=stored`, "review");
			expect(at.path).toBe("/code/review");
			expect(at.tree).toBe(0);
		},
		CASE_MS,
	);

	test(
		"a reader whose last view was the tree lands on the tree's own door",
		async () => {
			if (server === undefined) throw new Error("the suite's page was not served");
			// The stored view is a switch, so the landing sends the reader where the switch would: the
			// tree's door, not the landing itself — an address that would decide again and could undo it.
			const at = await open(`${landing(server)}?opening=browse`, "browse");
			expect(at.path).toBe("/code/browse");
			expect(at.tree).toBe(1);
		},
		CASE_MS,
	);

	test(
		"an address that already names a view is left alone",
		async () => {
			if (server === undefined) throw new Error("the suite's page was not served");
			// The tree's view stored, at the diff's address: the stored view must not pull a reader
			// off a page they asked for by name.
			const at = await open(new URL("review?opening=asked", server.url).toString(), "browse");
			expect(at.path).toBe("/code/review");
			expect(at.tree).toBe(0);
		},
		CASE_MS,
	);
});
