/**
 * The frame's breakpoints, measured on the served page: the 860 fold, the two columns, and the edges.
 *
 * Every number here was first read off a served page in a round of shots — the kit's exact-string
 * pins say what the CSS says, and a browser is what says where a box landed. One case pins a
 * *disagreement* on purpose: the band draws no `Files` row though its collapse rule asks for one.
 * It is documented here and fixed by its own card (#1494), so a change to it is a decision rather
 * than a regression. The other disagreement this suite carried — a fence's ink 18px inside the
 * paragraph's edge — is aligned now (#1495), so that case proves the edge it used to report missing.
 *
 * The settle is the hard-won part: `documentElement.scrollHeight` equal on two observations 120ms
 * apart, because one re-measure gave the same cell 853 and 880 points. It spells no timer — the
 * interval is Playwright's `polling` — since the wait scan reads the AST of every suite and helper.
 *
 * It needs a browser; where the machine has none it skips, naming `PI_CHROME`.
 */

import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { Page } from "playwright-core";
import { findChrome } from "../../../scripts/capture/chrome.ts";
import { launchBrowser, type TestBrowser } from "../../../test/helpers/browser.ts";
import { boxLeft, contentLeft } from "../../../test/helpers/dom/reads/geometry.ts";
import { testMountSource } from "../../../test/helpers/serve.ts";
import { DEFAULT_CONFIG } from "../config/config.ts";
import { createFileServer, type FileServer } from "../transport/server.ts";

/** The browser this machine has; absent means the suite is skipped, naming `PI_CHROME`. */
const CHROME = findChrome();

/** How long one case may take: a boot, a load, and one read. */
const CASE_MS = 30_000;

/** The shell's sidebar collapse, and the 0.02px its warning aims under it (`shell.ts`). */
const FOLD = 860;
const UNDER = 859;

/** The columns the page declares: the listing's 2k step, and the tokens every measure is read from. */
const LISTED_2K = 1200;

/** The widths where the shell steps its gutter, and where the listing's column steps. */
const WIDE = 1440;
const TWO_K = 2000;
const TALLEST = 2560;

/** Rail 260 + the pane's two gutters of 24: what the centred column is measured inside. */
const PANE_INSET = 308;

/** Where the pane's content starts: the rail's width plus its one gutter. */
const PANE_START = 284;

/** How far the pane's gutter sits inside the header's identity row, from 1440 up. */
const GUTTER_APART = 8;

/** A fence's 2px rule plus its 16px padding: how far its plane hangs left of the ink it holds. */
const FENCE_OFFSET = 18;

/**
 * How far the fence's plane starts inside the document column's own edge: the card's 1px border plus
 * the document's 20px padding, less the 18px the plane hangs into the gutter. The plane reaches the
 * gutter; only this much of it is inside the column.
 */
const PLANE_INSET = 3;

/** The tolerance for a subpixel: both boxes are read at `deviceScaleFactor: 1`. */
const AT = 1;

/** One page's frame, as the browser painted it. */
interface Frame {
	tracks: string;
	sidebarDisplay: string;
	sidebarMaxHeight: string;
	summaryDisplay: string;
	summaryHeight: number;
	summaryPosition: string;
	warningDisplay: string;
	warningText: string;
	columnToken: string;
	/** The page's tokens, so an expectation about a measure reads the measure. */
	measure: string;
	measureProse: string;
	proseCap: string;
	/** The paragraph's own computed max-width: the cap resolved to pixels, which the token is not. */
	paragraphMaxWidth: number;
	paragraphWidth: number;
	columnLeft: number;
	columnWidth: number;
	paneGutter: number;
	idGutter: number;
}

let browser: TestBrowser | undefined;
let server: FileServer | undefined;
let base = "";
/** One load per (view, width): the cases read a table, so no width is loaded twice. */
const frames = new Map<string, Frame>();

/** The fixture: a document with the shapes the frame has to carry, and a folder for the listing. */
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

/**
 * The page's DOM as this project's TypeScript sees it: there is no DOM lib here, so the slice these
 * predicates touch is declared rather than assumed, the way the kit's own reads do it.
 */
interface Declared {
	querySelector(selector: string): Declared | null;
	getBoundingClientRect(): { left: number; width: number; height: number };
	getComputedStyle(node: Declared): { getPropertyValue(property: string): string };
	textContent: string | null;
	dispatchEvent(event: unknown): boolean;
	dataset: Record<string, string | undefined>;
	scrollHeight: number;
	fonts?: { ready: Promise<unknown> };
	documentElement: Declared;
}

/** The page the predicates run in, with its document, its styles and its `Event` constructor. */
type Viewed = {
	document: Declared;
	getComputedStyle(node: Declared): { getPropertyValue(property: string): string };
	Event: new (name: string) => unknown;
};

/** The page has stopped growing: `scrollHeight` equal on two observations 120ms apart. */
async function untilStable(page: Page): Promise<void> {
	await page.evaluate(() => {
		const viewed = globalThis as unknown as { document: { fonts?: { ready: Promise<unknown> } } };
		return viewed.document.fonts === undefined ? true : viewed.document.fonts.ready.then(() => true);
	});
	await page.waitForFunction(
		() => {
			const viewed = globalThis as unknown as Viewed;
			const root = viewed.document.documentElement;
			const height = root.scrollHeight;
			const last = Number(root.dataset.settleHeight ?? -1);
			root.dataset.settleHeight = String(height);
			root.dispatchEvent(new viewed.Event("resize"));
			return height === last;
		},
		undefined,
		{ polling: 120, timeout: 10_000 },
	);
}

/** Every declared number the cases judge, read from one settled page. */
function readFrame(): Frame {
	const viewed = globalThis as unknown as Viewed;
	const doc = viewed.document;
	const element = (selector: string): Declared | null => doc.querySelector(selector);
	const style = (selector: string): { getPropertyValue(property: string): string } => {
		const node = element(selector);
		if (node === null) return { getPropertyValue: () => "" };
		return viewed.getComputedStyle(node);
	};
	const box = (selector: string) => element(selector)?.getBoundingClientRect() ?? null;
	const column = box(".bf-pane__column");
	const summary = box(".bf-panel__summary");
	const paragraph = box(".bf-md > p");
	const token = (name: string): string => style(".browse-page").getPropertyValue(name).trim();
	const number = (selector: string, property: string): number =>
		Number.parseFloat(style(selector).getPropertyValue(property));
	return {
		tracks: style(".bf-app__body").getPropertyValue("grid-template-columns"),
		sidebarDisplay: style(".bf-app__sidebar").getPropertyValue("display"),
		sidebarMaxHeight: style(".bf-app__sidebar").getPropertyValue("max-height"),
		summaryDisplay: style(".bf-panel__summary").getPropertyValue("display"),
		summaryHeight: summary === null ? 0 : summary.height,
		summaryPosition: style(".bf-panel__summary").getPropertyValue("position"),
		warningDisplay: style(".bf-app__width-warning").getPropertyValue("display"),
		warningText: element(".bf-app__width-warning")?.textContent ?? "",
		columnToken: style(".browse-page").getPropertyValue("--column").trim(),
		measure: token("--measure-wide"),
		measureProse: token("--measure-prose"),
		proseCap: token("--prose-cap"),
		paragraphMaxWidth: Number.parseFloat(style(".bf-md > p").getPropertyValue("max-width")),
		paragraphWidth: paragraph === null ? 0 : paragraph.width,
		columnLeft: column === null ? 0 : column.left,
		columnWidth: column === null ? 0 : column.width,
		paneGutter: number(".browse-page", "padding-left"),
		idGutter: number(".bf-app__id", "padding-left"),
	};
}

/** The frame at one width, loaded once and remembered. */
function frameAt(view: "file" | "listing", width: number): Frame {
	const key = `${view}@${width}`;
	const cached = frames.get(key);
	if (cached === undefined) throw new Error(`the suite measured no frame at ${key}`);
	return cached;
}

/** Load one page at one width, settle it, and keep what the frame says. */
async function measure(view: "file" | "listing", width: number): Promise<void> {
	if (server === undefined || browser === undefined) throw new Error("the suite's page was not served");
	const key = `${view}@${width}`;
	if (frames.has(key)) return;
	const url =
		view === "file" ? new URL("view/README.md", server.url).toString() : new URL("browse/", server.url).toString();
	const page = await browser.newPage({ viewport: { width, height: 900 }, deviceScaleFactor: 1 });
	try {
		await page.goto(url, { waitUntil: "load" });
		await page.waitForSelector(".bf-pane__column", { state: "visible" });
		await untilStable(page);
		frames.set(key, await page.evaluate(readFrame));
	} finally {
		await page.close();
	}
}

/** The widths every describe reads, measured once for the whole file. */
const FILE_WIDTHS = [UNDER, FOLD, FOLD + 1, WIDE, TWO_K, TALLEST] as const;
const LISTING_WIDTHS = [WIDE, TWO_K - 1, TWO_K, TALLEST] as const;

describe.skipIf(CHROME === undefined)("the frame's breakpoints", () => {
	beforeAll(async () => {
		base = mkdtempSync(join(tmpdir(), "pi-browse-breakpoints-"));
		for (const [rel, content] of Object.entries(FILES)) {
			const path = join(base, ...rel.split("/"));
			mkdirSync(dirname(path), { recursive: true });
			writeFileSync(path, content);
		}
		const outcome = await createFileServer({
			root: base,
			config: { ...DEFAULT_CONFIG, live: false },
			mount: testMountSource(),
			session: "breakpoints",
		});
		if (outcome.kind !== "served") throw new Error(outcome.reason);
		server = outcome.server;
		browser = await launchBrowser(CHROME);
		for (const width of FILE_WIDTHS) await measure("file", width);
		for (const width of LISTING_WIDTHS) await measure("listing", width);
	}, CASE_MS);

	afterAll(async () => {
		await browser?.close();
		await server?.close();
		if (base !== "") rmSync(base, { recursive: true, force: true });
	}, CASE_MS);

	test("draws a page before any number is judged", () => {
		// A suite that reads a frame which never painted passes by comparing zeros.
		const frame = frameAt("file", WIDE);
		expect(frame.columnWidth).toBeGreaterThan(0);
		expect(frame.tracks).not.toBe("");
	});

	describe("the fold at 860", () => {
		test("keeps two tracks above the fold and one below it", () => {
			// Above the fold the rail is a track of its own; below it the body is one column and the
			// sidebar is a band stacked above the pane.
			expect(frameAt("file", FOLD + 1).tracks).toBe("260px 601px");
			expect(frameAt("file", FOLD).tracks).toBe(`${FOLD}px`);
		});

		test("bounds the band, and pins the rail above it", () => {
			// The band is the page scrolling: its own 50vh cap and the sidebar's bottom hairline are
			// what keep a deep tree from pushing the document off the screen.
			const band = frameAt("file", FOLD);
			expect(band.sidebarDisplay).toBe("block");
			expect(band.sidebarMaxHeight).toBe("450px");
			// Above the fold the sidebar is the rail's positioning context, not a scroller.
			const rail = frameAt("file", FOLD + 1);
			expect(rail.sidebarDisplay).toBe("flex");
			expect(rail.sidebarMaxHeight).toBe("none");
		});

		test("draws the Files row in the band, and only there", () => {
			// The band is a closed disclosure, so this row is the page's only way into the tree below
			// 861: it has to draw. The panel's default `display:none` sits in the shell layer now,
			// which is what lets the collapse's row win — before #1494 the row lost to a later layer.
			for (const width of [UNDER, FOLD]) {
				const frame = frameAt("file", width);
				expect(frame.summaryDisplay).toBe("flex");
				expect(frame.summaryHeight).toBe(44);
				expect(frame.summaryPosition).toBe("sticky");
			}
			// Above the fold the summary is the panel's hidden element, not a stray row on the desk.
			const rail = frameAt("file", FOLD + 1);
			expect(rail.summaryDisplay).toBe("none");
			expect(rail.summaryHeight).toBe(0);
		});
	});

	describe("the width warning", () => {
		test("shows below 860 and not at it", () => {
			// The query is `max-width: 859.98px`, so an integer 859 shows it and 860 does not: the
			// 0.02px exists to keep a device-width window from straddling both rules.
			expect(frameAt("file", UNDER).warningDisplay).toBe("block");
			expect(frameAt("file", FOLD).warningDisplay).toBe("none");
		});

		test("names the number its own query fires at", () => {
			// The sentence is the rule's number now, built from `SIDEBAR_COLLAPSE_MAX` (#1496): the
			// query fires at 859.98, so a reader at 859 is told the width that would stop it. Read off
			// the rendered page, so a literal typed back between the constant and the DOM fails here.
			const frame = frameAt("file", UNDER);
			expect(frame.warningDisplay).toBe("block");
			expect(frame.warningText).toContain(String(FOLD));
			expect(frame.warningText).not.toContain("720");
		});
	});

	describe("the columns", () => {
		test("gives the listing --measure-wide until 2000 and 1200 from it", () => {
			// The listing is the one page that takes the wide column, and the 2k step names it: the
			// measure below the step is read from the page's token, so a measure that moves moves too.
			const below = frameAt("listing", TWO_K - 1);
			expect(below.measure).not.toBe("");
			expect(below.columnToken).toBe(below.measure);
			expect(Math.round(below.columnWidth)).toBe(Math.round(Number.parseFloat(below.measure)));
			const at = frameAt("listing", TWO_K);
			expect(at.columnToken).toBe(`${LISTED_2K}px`);
			expect(Math.round(at.columnWidth)).toBe(LISTED_2K);
		});

		test("keeps a document on the page's column and its prose on the prose measure", () => {
			// The page holds both promises: the card the prose sits in is the page's column, which the 2k
			// step never touches (it names the listing alone), and the paragraph inside it stops at the
			// prose measure. Both sides are the page's tokens, so a measure that moves moves both — a
			// literal here is what put this case red when #1482 gave the document the page's column.
			for (const width of [WIDE, TWO_K, TALLEST]) {
				const frame = frameAt("file", width);
				expect(frame.measure).not.toBe("");
				expect(frame.columnToken).toBe(frame.measure);
				expect(Math.round(frame.columnWidth)).toBe(Math.round(Number.parseFloat(frame.measure)));
				expect(frame.proseCap).toBe(frame.measureProse);
				// The token is `36rem` and the box is 576px, so the cap is compared as the paragraph
				// resolves it: the token against the token, the box against the resolved cap.
				expect(frame.paragraphWidth).toBeLessThanOrEqual(frame.paragraphMaxWidth + AT);
			}
		});

		test("centres the fixed column in the pane, on the rail's own inset", () => {
			// The column is `min(token, W − 308)` and centred, so its left edge is where the pane starts
			// plus half the slack: it follows the token, so it needs no measure of its own here.
			for (const width of [WIDE, TALLEST]) {
				const frame = frameAt("listing", width);
				const column = Number.parseFloat(frame.columnToken);
				const expected = PANE_START + (width - PANE_INSET - column) / 2;
				expect(Math.abs(frame.columnLeft - expected)).toBeLessThanOrEqual(AT);
			}
		});
	});

	describe("the edges", () => {
		test("moves the pane's gutter 8px inside the header's from 1440", () => {
			// The shell's own gutter is the header's identity row — `.bf-app__id`, not the pane head #1492
			// removed — so the disagreement this pins is the header's 32 against the page's 24.
			// Documented, not fixed: the shell steps `.bf-app__id` to `--space-7` at 1440, while the
			// page's own `padding` lives in the `page` layer — after `shell` — and stays at 24.
			const frame = frameAt("file", WIDE);
			expect(frame.idGutter).toBe(32);
			expect(frame.paneGutter).toBe(24);
			expect(frame.idGutter - frame.paneGutter).toBe(GUTTER_APART);
			// Below the step both are 24, so the disagreement is the breakpoint's, not a constant.
			const narrow = frameAt("file", FOLD + 1);
			expect(narrow.idGutter - narrow.paneGutter).toBe(0);
		});

		test("centres the prose in the column and spans it with the fence's plane", async () => {
			// #1495's law, restated for a centred column. The prose reads at the page's measure and is
			// centred in the column, so its two margins are equal; the fence across it still hangs its
			// plane into the gutter, so the ink it holds keeps its own inset inside that plane.
			// `contentLeft` reads laid-out content, so the plane has to be read from its own box: read the
			// fence with the same helper and the case would pass on the 18px gap it exists to rule out.
			if (server === undefined || browser === undefined) throw new Error("the suite's page was not served");
			const frame = frameAt("file", WIDE);
			const page = await browser.newPage({ viewport: { width: WIDE, height: 900 }, deviceScaleFactor: 1 });
			try {
				await page.goto(new URL("view/README.md", server.url).toString(), { waitUntil: "load" });
				await page.waitForSelector(".bf-md > pre code", { state: "visible" });
				await untilStable(page);
				const paragraph = await contentLeft(page, ".bf-md > p");
				const fence = await contentLeft(page, ".bf-md > pre code");
				const plane = await boxLeft(page, ".bf-md > pre");
				// Centred: half the column's slack, on the column's own left edge.
				expect(
					Math.abs(paragraph - frame.columnLeft - (frame.columnWidth - frame.paragraphWidth) / 2),
				).toBeLessThanOrEqual(AT);
				// The plane reaches the card's gutter, `PLANE_INSET` inside the column's edge.
				expect(Math.abs(plane - frame.columnLeft - PLANE_INSET)).toBeLessThanOrEqual(AT);
				// And the ink keeps its own inset inside that plane.
				expect(Math.abs(fence - plane - FENCE_OFFSET)).toBeLessThanOrEqual(AT);
			} finally {
				await page.close();
			}
		});
	});
});
