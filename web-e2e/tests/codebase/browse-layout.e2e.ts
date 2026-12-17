/**
 * The browse page's geometry in a browser: frame breakpoints, folded code rows and the identity
 * row's subject.
 *
 * Carries the retired browser suites `breakpoints.test.ts`, `panel-geometry.test.ts` and
 * `subject-behaviour.test.ts`.
 */

import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Browser as TestBrowser, Page } from "@playwright/test";
import { HOOK_TIMEOUT_MS } from "../../playwright.config.ts";
import { type BrowseServer, browseRoot, mountBrowse } from "../../fixtures/browse.ts";
import { findChrome, launchChrome } from "../../fixtures/chrome.ts";
import { boxLeft, contentLeft, lineLefts, type Reading, rowBox, subjectReading } from "../../fixtures/dom.ts";

const CHROME = findChrome();

let browser: TestBrowser;

beforeAll(async () => {
	if (CHROME !== undefined) browser = await launchChrome(CHROME);
}, HOOK_TIMEOUT_MS);

afterAll(async () => {
	await browser?.close();
}, HOOK_TIMEOUT_MS);

describe.skipIf(CHROME === undefined)("the frame's breakpoints", () => {
	const FOLD = 900;
	const UNDER = 899;
	const WARNING_MAX = 860;
	const WIDE = 1440;
	const TWO_K = 2000;
	const TALLEST = 2560;
	const PANE_INSET = 308;
	const PANE_START = 284;
	const GUTTER_APART = 8;
	const AT = 1;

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
		measure: string;
		measureProse: string;
		proseCap: string;
		paragraphMaxWidth: number;
		columnLeft: number;
		columnWidth: number;
		paneGutter: number;
		idGutter: number;
	}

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

	type Viewed = {
		document: Declared;
		getComputedStyle(node: Declared): { getPropertyValue(property: string): string };
		Event: new (name: string) => unknown;
	};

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

	async function frameAt(server: BrowseServer, view: "file" | "listing", width: number): Promise<Frame> {
		const url =
			view === "file" ? new URL("view/README.md", server.url).toString() : new URL("browse/", server.url).toString();
		const page = await browser.newPage({ viewport: { width, height: 900 }, deviceScaleFactor: 1 });
		try {
			await page.goto(url, { waitUntil: "load" });
			await page.waitForSelector(".bf-pane__column", { state: "visible" });
			await untilStable(page);
			return await page.evaluate(readFrame);
		} finally {
			await page.close();
		}
	}

	async function withFrames(run: (server: BrowseServer) => Promise<void>): Promise<void> {
		const fixture = browseRoot("pi-browse-breakpoints-", FILES);
		const server = await mountBrowse(fixture.root);
		try {
			await run(server);
		} finally {
			await server.close();
			fixture.remove();
		}
	}

	test("draws a page before any number is judged", async () => {
		await withFrames(async (server) => {
			const frame = await frameAt(server, "file", WIDE);
			expect(frame.columnWidth).toBeGreaterThan(0);
			expect(frame.tracks).not.toBe("");
		});
	});

	test("keeps two tracks above the fold and one below it", async () => {
		await withFrames(async (server) => {
			expect((await frameAt(server, "file", FOLD + 1)).tracks).toBe("260px 641px");
			expect((await frameAt(server, "file", FOLD)).tracks).toBe(`${FOLD}px`);
		});
	});

	test("bounds the band, and pins the rail above it", async () => {
		await withFrames(async (server) => {
			const band = await frameAt(server, "file", FOLD);
			expect(band.sidebarDisplay).toBe("block");
			expect(band.sidebarMaxHeight).toBe("450px");
			const rail = await frameAt(server, "file", FOLD + 1);
			expect(rail.sidebarDisplay).toBe("flex");
			expect(rail.sidebarMaxHeight).toBe("none");
		});
	});

	test("draws the Files row in the band, and only there", async () => {
		await withFrames(async (server) => {
			for (const width of [UNDER, FOLD]) {
				const frame = await frameAt(server, "file", width);
				expect(frame.summaryDisplay).toBe("flex");
				expect(frame.summaryHeight).toBe(44);
				expect(frame.summaryPosition).toBe("sticky");
			}
			const rail = await frameAt(server, "file", FOLD + 1);
			expect(rail.summaryDisplay).toBe("none");
			expect(rail.summaryHeight).toBe(0);
		});
	});

	test("is not drawn at any width: the page folds at 900, above the number the sentence names", async () => {
		await withFrames(async (server) => {
			for (const width of [UNDER, FOLD, WARNING_MAX - 1, WARNING_MAX, WIDE]) {
				expect((await frameAt(server, "file", width)).warningDisplay, `a warning at ${width}`).toBe("");
			}
		});
	});

	test("gives the listing the pane's width at every window", async () => {
		await withFrames(async (server) => {
			for (const width of [WIDE, TWO_K - 1, TWO_K, TALLEST]) {
				const frame = await frameAt(server, "listing", width);
				expect(frame.columnToken, "the page declares no column").toBe("");
				expect(Math.round(frame.columnWidth)).toBe(width - PANE_INSET);
				expect(Math.round(frame.columnLeft)).toBe(PANE_START);
			}
		});
	});

	test("keeps a document on the pane's column, with no cap inside it", async () => {
		await withFrames(async (server) => {
			for (const width of [WIDE, TWO_K, TALLEST]) {
				const frame = await frameAt(server, "file", width);
				expect(frame.columnToken).toBe("");
				expect(Math.round(frame.columnWidth)).toBe(width - PANE_INSET);
				expect(frame.proseCap, "the page sets no prose cap").toBe("");
				expect(Number.isNaN(frame.paragraphMaxWidth), "the paragraph carries no width").toBe(true);
			}
		});
	});

	test("moves the pane's gutter 8px inside the header's from 1440", async () => {
		await withFrames(async (server) => {
			const frame = await frameAt(server, "file", WIDE);
			expect(frame.idGutter).toBe(32);
			expect(frame.paneGutter).toBe(24);
			expect(frame.idGutter - frame.paneGutter).toBe(GUTTER_APART);
			const narrow = await frameAt(server, "file", FOLD + 1);
			expect(narrow.idGutter - narrow.paneGutter).toBe(0);
		});
	});

	test("lets the prose fill the column and rests the fence on the same edge", async () => {
		await withFrames(async (server) => {
			const { columnLeft: columnAt, columnWidth: widthAt } = await frameAt(server, "file", WIDE);
			const page = await browser.newPage({ viewport: { width: WIDE, height: 900 }, deviceScaleFactor: 1 });
			try {
				await page.goto(new URL("view/README.md", server.url).toString(), { waitUntil: "load" });
				await page.waitForSelector(".bf-md > pre code", { state: "visible" });
				await untilStable(page);
				const paragraph = await rowBox(page, ".bf-md > p");
				const fence = await contentLeft(page, ".bf-md > pre code");
				const plane = await boxLeft(page, ".bf-md > pre");
				expect(Math.abs(paragraph.left - columnAt)).toBeLessThanOrEqual(AT);
				expect(Math.abs(paragraph.width - widthAt)).toBeLessThanOrEqual(AT);
				expect(Math.abs(plane - columnAt)).toBeLessThanOrEqual(AT);
				expect(Math.abs(fence - plane)).toBeLessThanOrEqual(AT);
			} finally {
				await page.close();
			}
		});
	});
});

describe.skipIf(CHROME === undefined)("a folded code row", () => {
	const WIDE = 1280;
	const BAND = 700;
	const AT = 1;
	const ROW = "pre.bf-code .bf-code__line";
	const LINE =
		'export const HEALTH = "http://127.0.0.1:8787/healthz?probe=gateway&verbose=false&upstream=payments&upstream=orders&upstream=identity&timeout=2500&retries=3&backoff=exponential&trace=all";';

	async function leftsAt(server: BrowseServer, width: number): Promise<number[]> {
		const page = await browser.newPage({ viewport: { width, height: 900 }, deviceScaleFactor: 1 });
		try {
			await page.goto(new URL("view/src/long.ts", server.url).toString(), { waitUntil: "load" });
			await page.waitForSelector(ROW, { state: "attached" });
			return await lineLefts(page, ROW);
		} finally {
			await page.close();
		}
	}

	async function withLongServer(run: (server: BrowseServer) => Promise<void>): Promise<void> {
		const fixture = browseRoot("pi-browse-panel-", {
			"src/long.ts": [LINE, "export const SMALL = 1;", ""].join("\n"),
		});
		const server = await mountBrowse(fixture.root);
		try {
			await run(server);
		} finally {
			await server.close();
			fixture.remove();
		}
	}

	for (const width of [WIDE, BAND]) {
		test(`resumes on its own column at ${width}`, async () => {
			await withLongServer(async (server) => {
				const lefts = await leftsAt(server, width);
				expect(lefts.length, `the row folded into ${lefts.length} line boxes`).toBeGreaterThan(1);
				const [first] = lefts;
				for (const left of lefts) {
					expect(Math.abs(left - (first as number)), "a continuation starts where the row began").toBeLessThanOrEqual(
						AT,
					);
				}
			});
		});
	}
});

describe.skipIf(CHROME === undefined)("the identity row's subject", () => {
	const WIDE = 1280;
	const NARROW = 420;
	const SUBJECT = ".bf-context--subject";
	const AT_THE_HEAD_PX = 1;

	async function subjectAt(server: BrowseServer, width: number): Promise<Reading> {
		const page = await browser.newPage({ viewport: { width, height: 800 }, deviceScaleFactor: 1 });
		try {
			await page.goto(server.url, { waitUntil: "load" });
			await page.waitForSelector(SUBJECT, { state: "visible" });
			return await subjectReading(page, SUBJECT);
		} finally {
			await page.close();
		}
	}

	async function withSubjectServer(run: (server: BrowseServer) => Promise<void>): Promise<void> {
		const relative = "a-served-folder-name-long-enough-to-clip/second";
		const fixture = browseRoot("pi-browse-subject-", { [`${relative}/README.md`]: "# Subject\n" });
		const server = await mountBrowse(`${fixture.root}/${relative}`);
		try {
			await run(server);
		} finally {
			await server.close();
			fixture.remove();
		}
	}

	test.skipIf(process.platform === "win32")(
		"paints the path's slash at the head of the row, where the reader put it",
		async () => {
			await withSubjectServer(async (server) => {
				const wide = await subjectAt(server, WIDE);
				expect(wide.text).toBe(wide.title);
				expect(wide.text.startsWith("/")).toBe(true);
				expect(wide.clipped).toBe(0);
				expect(Math.abs(wide.first - wide.run)).toBeLessThanOrEqual(AT_THE_HEAD_PX);
			});
		},
	);

	test("keeps the head truncation the row exists for when the row is narrow", async () => {
		await withSubjectServer(async (server) => {
			const wide = await subjectAt(server, WIDE);
			const narrow = await subjectAt(server, NARROW);
			expect(wide.clipped).toBe(0);
			expect(narrow.clipped).toBeGreaterThan(0);
			expect(narrow.first).toBeLessThan(narrow.box.left);
			expect(narrow.last).toBeLessThanOrEqual(narrow.box.right);
		});
	});
});
