/**
 * A folded code row resumes on the column it began on.
 *
 * The panel numbers its rows with an inline counter (`lib/surface/web/components/code.ts`), so a row
 * that folded used to restart at the panel's own left edge — under the number — and one long line
 * read as two, the second unnumbered. Every string assertion is green on that defect: the class, the
 * indent and the counter are all in the markup; only a laid-out page says where a folded row's line
 * boxes start. So this suite spends a browser on two widths and reads the rects.
 *
 * The reading is `test/helpers/dom/reads/geometry.ts`'s `lineLefts`, the one home for a box
 * measurement; this file keeps only the judgement, and the tolerance it is judged with is the
 * constant below rather than a number inside an assertion.
 *
 * It needs a browser; where the machine has none it skips, naming `PI_CHROME`.
 */

import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { Page } from "playwright-core";
import { findChrome } from "../../../../scripts/capture/chrome.ts";
import { launchBrowser, type TestBrowser } from "../../../../test/helpers/browser.ts";
import { lineLefts } from "../../../../test/helpers/dom/reads/geometry.ts";
import { testMountSource } from "../../../../test/helpers/serve.ts";
import { DEFAULT_CONFIG } from "../../config/browse.ts";
import { createFileServer, type FileServer } from "../../transport/browse/server.ts";

/** The browser this machine has; absent means the suite is skipped, naming `PI_CHROME`. */
const CHROME = findChrome();

/** How long one case may take: a boot, a load, and a read of one row's rects. */
const CASE_MS = 30_000;

/** The desk, and a width inside the band where the sheet folds a row on its own. */
const WIDE = 1280;
const BAND = 700;

/** The subpixel a rect comparison allows: both pages are read at `deviceScaleFactor: 1`. */
const AT = 1;

/** The first row of the served file, which is the one long enough to fold at both widths. */
const ROW = "pre.bf-code .bf-code__line";

/** The long line: one declaration whose value runs past every width this suite reads. */
const LINE =
	'export const HEALTH = "http://127.0.0.1:8787/healthz?probe=gateway&verbose=false&upstream=payments&upstream=orders&upstream=identity&timeout=2500&retries=3&backoff=exponential&trace=all";';

let browser: TestBrowser | undefined;
let server: FileServer | undefined;
let base = "";

/** Open one file at one width and read the first row's line boxes. */
async function leftsAt(width: number): Promise<number[]> {
	if (server === undefined || browser === undefined) throw new Error("the suite's page was not served");
	const page: Page = await browser.newPage({ viewport: { width, height: 900 }, deviceScaleFactor: 1 });
	try {
		await page.goto(new URL("view/src/long.ts", server.url).toString(), { waitUntil: "load" });
		await page.waitForSelector(ROW, { state: "attached" });
		return await lineLefts(page, ROW);
	} finally {
		await page.close();
	}
}

describe.skipIf(CHROME === undefined)("a folded code row", () => {
	beforeAll(async () => {
		base = mkdtempSync(join(tmpdir(), "pi-browse-panel-"));
		const file = join(base, "src", "long.ts");
		mkdirSync(dirname(file), { recursive: true });
		writeFileSync(file, [LINE, "export const SMALL = 1;", ""].join("\n"));
		const outcome = await createFileServer({
			root: base,
			config: { ...DEFAULT_CONFIG, live: false },
			mount: testMountSource(),
			session: "panel-geometry",
		});
		if (outcome.kind !== "served") throw new Error(outcome.reason);
		server = outcome.server;
		browser = await launchBrowser(CHROME);
	}, CASE_MS);

	afterAll(async () => {
		await browser?.close();
		await server?.close();
		if (base !== "") rmSync(base, { recursive: true, force: true });
	}, CASE_MS);

	for (const width of [WIDE, BAND]) {
		test(
			`resumes on its own column at ${width}`,
			async () => {
				const lefts = await leftsAt(width);
				// The row has to fold for the case to say anything: a width that drew it whole would
				// pass on a panel with no indent at all.
				expect(lefts.length, `the row folded into ${lefts.length} line boxes`).toBeGreaterThan(1);
				const [first] = lefts;
				for (const left of lefts) {
					expect(Math.abs(left - (first as number)), "a continuation starts where the row began").toBeLessThanOrEqual(
						AT,
					);
				}
			},
			CASE_MS,
		);
	}
});
