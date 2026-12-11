/**
 * The frame's breakpoints, measured on the served page: the 860 fold, the two columns, and the edges.
 *
 * Every number here was first read off a served page in a round of shots — the kit's exact-string
 * pins say what the CSS says, and a browser is what says where a box landed. One case pins a
 * *disagreement* on purpose: the band draws no `Files` row though its collapse rule asks for one.
 * It is documented here and fixed by its own card (#1494), so a change to it is a decision rather
 * than a regression. The other disagreement this suite carried — a fence's ink 18px inside the
 * paragraph's edge — was aligned by the plane's gutter hang (#1495), which card 1511 retired.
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
import { findChrome } from "../../../../scripts/capture/chrome.ts";
import { launchBrowser, type TestBrowser } from "../../../../test/helpers/browser.ts";
import { boxLeft, contentLeft, rowBox } from "../../../../test/helpers/dom/reads/geometry.ts";
import { testMountSource } from "../../../../test/helpers/serve.ts";
import { DEFAULT_CONFIG } from "../../config/browse.ts";
import { openPage, type Page as FileServer } from "../../page.ts";

/** The browser this machine has; absent means the suite is skipped, naming `PI_CHROME`. */
const CHROME = findChrome();

/** How long one case may take: a boot, a load, and one read. */
const CASE_MS = 30_000;

/**
 * The page's fold: 900, the diff's width, and the 0.02px its queries aim under it.
 *
 * The warning is a different number and stays at the shell's 860 — that is the width the page stops
 * supporting, not the width it stops drawing a rail beside its pane.
 */
const FOLD = 900;
const UNDER = 899;
const WARNING_MAX = 860;

/** The widths where the shell steps its gutter, and where the pane's width is judged. */
const WIDE = 1440;
const TWO_K = 2000;
const TALLEST = 2560;

/** Rail 260 + the pane's two gutters of 24: what the centred column is measured inside. */
const PANE_INSET = 308;

/** Where the pane's content starts: the rail's width plus its one gutter. */
const PANE_START = 284;

/** How far the pane's gutter sits inside the header's identity row, from 1440 up. */
const GUTTER_APART = 8;

/** A fence's 2px rule plus its 16px padding: how far its ink sits inside its own plane. */
const FENCE_OFFSET = 18;

/** Card border + the document's padding: how far the plane starts inside the column's edge. */
const PLANE_INSET = 21;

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
const FILE_WIDTHS = [WARNING_MAX - 1, WARNING_MAX, UNDER, FOLD, FOLD + 1, WIDE, TWO_K, TALLEST] as const;
const LISTING_WIDTHS = [WIDE, TWO_K - 1, TWO_K, TALLEST] as const;

describe.skipIf(CHROME === undefined)("the frame's breakpoints", () => {
	beforeAll(async () => {
		base = mkdtempSync(join(tmpdir(), "pi-browse-breakpoints-"));
		for (const [rel, content] of Object.entries(FILES)) {
			const path = join(base, ...rel.split("/"));
			mkdirSync(dirname(path), { recursive: true });
			writeFileSync(path, content);
		}
		const outcome = await openPage({
			root: base,
			config: { ...DEFAULT_CONFIG, live: false },
			mount: testMountSource(),
			session: "breakpoints",
		});
		if (outcome.kind !== "served") throw new Error(outcome.reason);
		server = outcome.page;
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

	describe("the fold at 900", () => {
		test("keeps two tracks above the fold and one below it", () => {
			// Above the fold the rail is a track of its own; below it the body is one column and the
			// sidebar is a band stacked above the pane.
			expect(frameAt("file", FOLD + 1).tracks).toBe("260px 641px");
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
		test("shows below the shell's limit and not at it", () => {
			// The query is `max-width: 859.98px`, so an integer 859 shows it and 860 does not: the
			// 0.02px exists to keep a device-width window from straddling both rules.
			expect(frameAt("file", WARNING_MAX - 1).warningDisplay).toBe("block");
			expect(frameAt("file", WARNING_MAX).warningDisplay).toBe("none");
		});

		test("names the number its own query fires at", () => {
			// The sentence is the rule's number now, built from `SIDEBAR_COLLAPSE_MAX` (#1496): the
			// query fires at 859.98, so a reader at 859 is told the width that would stop it. Read off
			// the rendered page, so a literal typed back between the constant and the DOM fails here.
			const frame = frameAt("file", WARNING_MAX - 1);
			expect(frame.warningDisplay).toBe("block");
			expect(frame.warningText).toContain(String(WARNING_MAX));
			expect(frame.warningText).not.toContain("720");
		});
	});

	describe("the columns", () => {
		test("gives the listing the pane's width at every window", () => {
			// The page states no column: the column is the pane's inner width at every width this suite
			// loads, and its left edge is the pane's start — nothing is centred, because nothing is
			// narrower than the box it sits in. The 2k step that capped the listing went with the cap.
			for (const width of [WIDE, TWO_K - 1, TWO_K, TALLEST]) {
				const frame = frameAt("listing", width);
				expect(frame.columnToken, "the page declares no column").toBe("");
				expect(Math.round(frame.columnWidth)).toBe(width - PANE_INSET);
				expect(Math.round(frame.columnLeft)).toBe(PANE_START);
			}
		});

		test("keeps a document on the pane's column, with no cap inside it", () => {
			// Since card 1522 the document states no width of its own, and since this card the page does
			// not either: the paragraph carries no max-width and its own box is the column's, at every
			// width — the measure is a lever the kit leaves to a page that wants one.
			for (const width of [WIDE, TWO_K, TALLEST]) {
				const frame = frameAt("file", width);
				expect(frame.columnToken).toBe("");
				expect(Math.round(frame.columnWidth)).toBe(width - PANE_INSET);
				expect(frame.proseCap, "the page sets no prose cap").toBe("");
				expect(Number.isNaN(frame.paragraphMaxWidth), "the paragraph carries no width").toBe(true);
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

		test("lets the prose fill the column and keeps the fence's plane on the card's padding", async () => {
			// Card 1511's law, with the cap gone: the paragraph is as wide as the column less its two
			// insets — nothing is centred, because nothing is narrower — the plane starts on the card's
			// own padding like the table does, and the ink keeps the frame's 18px inside it.
			if (server === undefined || browser === undefined) throw new Error("the suite's page was not served");
			const { columnLeft, columnWidth } = frameAt("file", WIDE);
			const page = await browser.newPage({ viewport: { width: WIDE, height: 900 }, deviceScaleFactor: 1 });
			try {
				await page.goto(new URL("view/README.md", server.url).toString(), { waitUntil: "load" });
				await page.waitForSelector(".bf-md > pre code", { state: "visible" });
				await untilStable(page);
				const paragraph = await rowBox(page, ".bf-md > p");
				const fence = await contentLeft(page, ".bf-md > pre code");
				const plane = await boxLeft(page, ".bf-md > pre");
				// One inset on both sides: the card's padding, which the prose now shares with the plane.
				expect(Math.abs(paragraph.width - (columnWidth - 2 * (paragraph.left - columnLeft)))).toBeLessThanOrEqual(AT);
				expect(Math.abs(plane - columnLeft - PLANE_INSET)).toBeLessThanOrEqual(AT);
				expect(Math.abs(fence - plane - FENCE_OFFSET)).toBeLessThanOrEqual(AT);
			} finally {
				await page.close();
			}
		});
	});
});
