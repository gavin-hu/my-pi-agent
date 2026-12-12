/**
 * The card head's one disclosure, measured on the served page.
 *
 * Six words sat beside a file's name until the four actions folded into a menu, so the row a reader
 * sees at a phone's width is two controls and a trigger. Every string assertion in
 * `view/page.test.ts` is green on a panel that lands off the card, because where a box is painted is
 * what `right:0` against the wrong containing block changes — only a rendered box can fail, so this
 * suite reads one. The keyboard half is the same bargain: the disclosure opens itself, and the menu
 * owes an exit that returns focus, which no markup says.
 *
 * It is its own suite rather than a case in `view/breakpoints.test.ts` for the reason that file
 * states: the breakpoints suite pins the frame's widths and is at its size ceiling, so a new
 * capability gets its own home.
 *
 * It needs a browser; where the machine has none it skips, naming `PI_CHROME`.
 */

import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { findChrome } from "../../../../../../scripts/capture/chrome.ts";
import { launchBrowser, type TestBrowser } from "../../../../../../test/helpers/browser.ts";
import { rowBox } from "../../../../../../test/helpers/dom/reads/geometry.ts";
import { focusedId } from "../../../../../../test/helpers/dom/reads/state.ts";
import { testMountSource } from "../../../../../../test/helpers/serve.ts";
import { DEFAULT_CONFIG } from "../../config/browse.ts";
import { openPage, type Page as FileServer } from "../../page.ts";

/** The browser this machine has; absent means the suite is skipped, naming `PI_CHROME`. */
const CHROME = findChrome();

/** How long one case may take: a boot, a load, a keypress and one read. */
const CASE_MS = 30_000;

/** A phone's window: where the card head wraps, and where the menu's panel has the least room. */
const PHONE = 390;

/** The tolerance for a subpixel: the box is read at `deviceScaleFactor: 1`. */
const AT = 1;

/** The trigger, and the panel it opens. */
const TRIGGER = "#file-menu-trigger";
const PANEL = ".browse-menu__list";

let browser: TestBrowser | undefined;
let server: FileServer | undefined;
let base = "";

/** The fixture: one document, which is all a card head needs. */
const FILES: Record<string, string> = {
	"README.md": "# Aurora Gateway\n\nA small, dependency-free API gateway.\n",
	"src/gateway.ts": "export const port = 8787;\n",
};

describe.skipIf(CHROME === undefined)("the card head's menu", () => {
	beforeAll(async () => {
		base = mkdtempSync(join(tmpdir(), "pi-browse-head-menu-"));
		for (const [rel, content] of Object.entries(FILES)) {
			const path = join(base, ...rel.split("/"));
			mkdirSync(dirname(path), { recursive: true });
			writeFileSync(path, content);
		}
		const outcome = await openPage({
			root: base,
			config: { ...DEFAULT_CONFIG, live: false },
			mount: testMountSource(),
			session: "head-menu",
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

	test("opens from the keyboard, and lands the panel inside the card", async () => {
		// The row promised at 390px is "whole controls, wrapped rather than scrolled": the head is
		// two controls and a trigger, and no row of it is clipped. The panel then has to end on the
		// card's right edge — it hangs off the head, not the trigger, so a row that wrapped cannot
		// carry it off the window — and Escape has to give the trigger its focus back.
		if (server === undefined || browser === undefined) throw new Error("the suite's page was not served");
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
			const card = await rowBox(page, ".bf-record");
			expect(panel.width).toBeGreaterThan(0);
			expect(panel.clipped).toBe(0);
			expect(panel.left).toBeGreaterThanOrEqual(card.left);
			expect(panel.right).toBeLessThanOrEqual(card.right + AT);
			expect(panel.right).toBeLessThanOrEqual(PHONE);

			await page.keyboard.press("Escape");
			expect(await page.isVisible(PANEL)).toBe(false);
			expect(await focusedId(page)).toBe(TRIGGER.slice(1));
		} finally {
			await page.close();
		}
	});
});
