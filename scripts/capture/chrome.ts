/**
 * Full-page PNG capture with headless Chrome (dev tooling).
 *
 * Shared by `shots/plan-review.ts`, `shots/file-browse.ts`, and
 * `tools/index.ts`: it drives the Chrome or Chromium this machine already
 * has through Playwright and captures the whole document — beyond the viewport —
 * in one shot, so a page taller than the window (a plan, a gallery of tool
 * blocks, a poster) is not clipped. The binary is still found the way it always
 * was, `PI_CHROME` first and then the usual macOS bundles, so no capture
 * downloads a browser of its own.
 *
 * Value-only apart from the launch itself: the caller supplies the URL, the
 * expressions to evaluate before the capture, and the output path.
 */

import { existsSync, writeFileSync } from "node:fs";
import { type Browser, type Page, chromium } from "playwright-core";
import { withTempDir } from "./profile.ts";

/**
 * Where Chrome usually lives, plus the `PI_CHROME` override.
 *
 * The three CI images each ship a browser, so a test that drives the page can run
 * there as well as on a developer's machine; the paths are the ones those images
 * use, and `PI_CHROME` still wins everywhere.
 */
const CHROME_CANDIDATES = [
	process.env.PI_CHROME,
	"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
	"/Applications/Chromium.app/Contents/MacOS/Chromium",
	"/Applications/Google Chrome Canary.app/Contents/MacOS/Google Chrome Canary",
	"/usr/bin/google-chrome",
	"/usr/bin/google-chrome-stable",
	"/usr/bin/chromium",
	"/usr/bin/chromium-browser",
	"C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
	"C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
].filter((path): path is string => Boolean(path));

/** The Chrome (or Chromium) binary this machine has, or nothing when it has none. */
export function findChrome(): string | undefined {
	for (const candidate of CHROME_CANDIDATES) if (existsSync(candidate)) return candidate;
	return undefined;
}

/** The Chrome (or Chromium) binary to drive; a capture without one cannot run. */
export function chromeBinary(): string {
	const binary = findChrome();
	if (binary === undefined) throw new Error("Chrome not found; set PI_CHROME to a Chrome or Chromium binary.");
	return binary;
}

/** What the browser's process did when it went: a death carries a code or a signal. */
export interface BrowserExit {
	/** The exit code, or `null` when a signal ended it. */
	code: number | null;
	/** The signal that ended it, or `null` when it exited by code. */
	signal: string | null;
}

/** A headless browser a capture or a suite drives. */
export interface BrowserHandle {
	/** A fresh tab in this browser. */
	newPage: Browser["newPage"];
	/** Kill the browser and drop the connection; resolves in milliseconds. */
	close(): Promise<void>;
	/**
	 * The exit this browser's process took on its own, or `undefined` while it is up or after
	 * `close()`. A suite reads it after a call threw: a browser that died mid-case is that, and
	 * not the case spending its budget. Our own close is not a death, so it is never recorded.
	 */
	exited(): BrowserExit | undefined;
	/** The process id, for a suite that has to end it (a repro of a starved run). */
	pid(): number | undefined;
}

/**
 * Boot one headless browser, closed by killing it.
 *
 * Chrome's own shutdown asks four seconds once a page is open — measured, and no launch flag
 * shortens it — so a run that wants a browser for one image kills it rather than asking it to
 * leave. `launchServer` is the only handle on that process: a SIGKILL drops the browser and its
 * helper processes in ten milliseconds, with Playwright still removing the profile it made.
 */
export async function launchChrome(executablePath: string, args: readonly string[] = []): Promise<BrowserHandle> {
	const server = await launchChromeServer(executablePath, args);
	const browser = await chromium.connect(server.wsEndpoint);
	return {
		newPage: (options) => browser.newPage(options),
		exited: () => server.exited(),
		pid: () => server.pid(),
		close: async () => {
			server.kill();
			await browser.close().catch(() => {});
			await server.close().catch(() => {});
		},
	};
}

/**
 * One Chrome process, and the socket a caller connects to it through.
 *
 * Split out of {@link launchChrome} so a second caller can hold the process without holding its
 * connection: a capture wants the whole thing, and a test run's pool wants the endpoint it can
 * hand to the next file. The kill is the caller's, and it is idempotent.
 */
export interface ChromeServer {
	/** The socket a client connects to; stable for the life of the process. */
	readonly wsEndpoint: string;
	/** The browser's own pid, for the process that has to end it. */
	pid(): number | undefined;
	/** The exit the process took on its own, or `undefined` while it is up or after `kill()`. */
	exited(): BrowserExit | undefined;
	/** Kill the process; a browser already gone is not an error. */
	kill(): void;
	/** Drop the server handle, after {@link kill}; resolves in milliseconds. */
	close(): Promise<void>;
}

/**
 * Spawn one headless Chrome and hand back its socket, without connecting to it.
 *
 * The process is the only witness to how the browser went: a connection error reads the same
 * whether a starved machine killed it or we did, so a suite must not blame the machine for its
 * own teardown. {@link ChromeServer.kill} raises the flag before it kills, so only an unasked
 * exit lands in {@link ChromeServer.exited}.
 */
export async function launchChromeServer(
	executablePath: string,
	args: readonly string[] = [],
	options: { profileRoot?: string } = {},
): Promise<ChromeServer> {
	const launch = () => chromium.launchServer({ executablePath, headless: true, args: [...args] });
	// The profile Playwright keeps for this browser's life is created under the temp directory it
	// reads at launch, so the caller who owns the browser owns its profile too — `profile.ts` holds
	// the window and the reason it is a window rather than a variable assignment.
	const launched = options.profileRoot === undefined ? await launch() : await withTempDir(options.profileRoot, launch);
	const child = launched.process();
	let exit: BrowserExit | undefined;
	let closing = false;
	child?.once("exit", (code, signal) => {
		if (!closing) exit = { code, signal };
	});
	return {
		wsEndpoint: launched.wsEndpoint(),
		pid: () => child?.pid,
		exited: () => exit,
		kill: () => {
			closing = true;
			child?.kill("SIGKILL");
		},
		// A browser that is already gone cannot be shut down politely, and a file whose Chrome died
		// mid-way still owes a clean `afterAll`: a refusal here would report the death twice, the
		// second time as an unhandled rejection nobody can act on.
		close: () => launched.close().catch(() => undefined),
	};
}

/** One expression evaluated in the page before the capture. A promise is awaited. */
export interface ChromeShotStep {
	/** JavaScript evaluated in the page. */
	expression: string;
}

/** A full-page capture request. */
export interface ChromeShotOptions {
	/** The URL Chrome opens. */
	url: string;
	/** Prefix the page target's URL must match, so a stray tab is ignored. */
	origin: string;
	/** Output PNG path. */
	out: string;
	/** CSS viewport width. */
	width: number;
	/** Device pixel ratio for a crisp capture. Default 2. */
	scale?: number;
	/** Scripts installed before the first navigation, for a page that starts with state. */
	init?: string[];
	/** Expressions run in order before the capture. */
	before?: ChromeShotStep[];
}

/**
 * The rows the capture opens with, deliberately shorter than any page it photographs.
 *
 * The image is the document, and `scrollHeight` is floored at the window's own height: a window
 * taller than the page photographs the window, which is how the board came back 900px tall with a
 * hundred pixels of blank canvas under its footer while the docs pinned 799. So the capture opens
 * short and grows to what it measures — `settleHeight` is the only thing that sets a real height,
 * and a document shorter than this floor is not a page any surface here draws.
 */
const INITIAL_VIEWPORT_HEIGHT = 320;

/** How long the page gets to reach the requested document and report itself ready. */
const LOAD_TIMEOUT_MS = 15_000;

/** How many buffered shots a capture may take before it writes the last one it has. */
const STABLE_SHOTS = 3;

/** How long two height samples are spaced, so a client that re-measures on `resize` lands in the next one. */
const HEIGHT_SAMPLE_GAP_MS = 120;

/** How many samples a page gets before the height it ends on is the height it is photographed at. */
const HEIGHT_SAMPLES = 20;

/**
 * Evaluate in the page, retrying while the document is replaced. Playwright
 * opens the tab before the first document commits, so an immediate evaluate can
 * land in a context that is about to be thrown away; a page expression that
 * throws still fails the capture, because a broken step would produce an image
 * of the wrong thing.
 */
async function evaluateInPage(page: Page, expression: string): Promise<unknown> {
	for (let attempt = 0; attempt < 50; attempt++) {
		try {
			return await page.evaluate(expression);
		} catch (error) {
			const message = error instanceof Error ? error.message : String(error);
			if (!/context was destroyed|Execution context|navigat/i.test(message)) throw error;
			await page.waitForTimeout(100);
		}
	}
	throw new Error("Chrome kept replacing the page context.");
}

/**
 * A page-side promise that resolves `true` once `condition` holds and `false` at
 * the timeout. It polls at 50 ms, and resolving rather than rejecting means a
 * slow page still photographs instead of failing the capture; `condition` is an
 * expression, so a check needing a local can be an IIFE.
 *
 * Every capture waits this way: the requested document has loaded, the article
 * and its filter are drawn, the review page has its blocks and its state chip.
 */
export function readyWhen(condition: string, timeoutMs: number): string {
	return `new Promise(function (resolve) {
	var done = function () {
		return ${condition};
	};
	if (done()) { resolve(true); return; }
	var timer = setInterval(function () { if (done()) { clearInterval(timer); resolve(true); } }, 50);
	setTimeout(function () { clearInterval(timer); resolve(false); }, ${timeoutMs});
})`;
}

/**
 * Wait for the page to settle: its fonts are loaded and two frames have been
 * painted, so the image is a layout the browser finished rather than one it is
 * still rasterizing.
 */
async function settled(page: Page): Promise<void> {
	await page.waitForFunction("document.fonts ? document.fonts.ready : true", undefined, { timeout: LOAD_TIMEOUT_MS });
	await page.evaluate(
		"new Promise(function (resolve) { requestAnimationFrame(function () { requestAnimationFrame(resolve); }); })",
	);
}

/**
 * A shot that a second shot agrees with, so one tree yields one image.
 *
 * Text is re-rasterized after the resize and the sub-pixel outcome can differ
 * between two shots of the same layout, which made a re-shoot a coin flip: the
 * committed frame and a fresh one matched for every byte but a few glyph edges.
 * A page whose content moves between shots (a live board) never agrees, so the
 * loop stops at `STABLE_SHOTS` and writes what a single shot would have written.
 */
async function agreedShot(page: Page): Promise<Uint8Array> {
	let shot = await page.screenshot({ fullPage: true, animations: "disabled" });
	for (let attempt = 1; attempt < STABLE_SHOTS; attempt++) {
		await settled(page);
		const again = await page.screenshot({ fullPage: true, animations: "disabled" });
		if (Buffer.compare(shot, again) === 0) return again;
		shot = again;
	}
	return shot;
}

/**
 * Set the window to the document's own height, and keep re-setting it while the document grows.
 *
 * The shell's client re-measures on `resize` (`fitTail`, `measureHeads`), so a height read once and
 * set once is a number the page may already have left: `#1472` photographed 481px of blank canvas
 * under a footer that had moved. Two samples 120ms apart that agree are a layout the page has
 * stopped changing, which is what a full-page shot is a picture of. A page that never agrees — a
 * live board — is photographed at the sample the cap allows rather than failing the capture; such a
 * page's own `ready` gate is where it is held.
 */
async function settleHeight(page: Page, width: number): Promise<void> {
	let previous = Number.NaN;
	for (let sample = 0; sample < HEIGHT_SAMPLES; sample++) {
		const height = Math.max(1, await page.evaluate<number>("Math.ceil(document.documentElement.scrollHeight)"));
		if (height === previous) return;
		previous = height;
		await page.setViewportSize({ width, height });
		await page.waitForTimeout(HEIGHT_SAMPLE_GAP_MS);
	}
}

/**
 * Capture `options.url` as one full-page PNG, at the requested device scale.
 *
 * The document is awaited at its own origin rather than at the tab
 * Playwright opens first: `about:blank` is a real page, so a `before` step run
 * there would silently do nothing and the shot would show an empty shell.
 */
export async function captureFullPage(options: ChromeShotOptions): Promise<void> {
	const browser = await launchChrome(chromeBinary(), ["--hide-scrollbars", "--force-prefers-reduced-motion"]);
	try {
		const page = await browser.newPage({
			viewport: { width: options.width, height: INITIAL_VIEWPORT_HEIGHT },
			deviceScaleFactor: options.scale ?? 2,
			reducedMotion: "reduce",
		});
		// Before the first navigation: a capture that starts from restored state needs
		// its storage in place before the page's own scripts run.
		for (const script of options.init ?? []) await page.addInitScript({ content: script });
		await page.goto(options.url, { waitUntil: "load" });
		await page.waitForFunction(
			`location.href.indexOf(${JSON.stringify(options.origin)}) === 0 && document.readyState === "complete"`,
			undefined,
			{ timeout: LOAD_TIMEOUT_MS },
		);
		for (const step of options.before ?? []) await evaluateInPage(page, step.expression);
		// The image is the document, not the window: a page can be wider than the
		// width it was given — the gallery is `80ch` of monospace whatever the pixel
		// width — and a narrow window reflows it into a different, taller page. Size
		// the window to the document first, so the capture is one layout rather than
		// a narrow measurement of a wide render. A window is also floored at its own
		// minimum and at the viewport height, so both come from the document.
		// The width first: a narrow window reflows the page, so the height has to be
		// measured once the document sits at its own width.
		const contentWidth = await page.evaluate<number>("Math.ceil(document.documentElement.scrollWidth)");
		const width = Math.max(options.width, contentWidth);
		if (width !== options.width) await page.setViewportSize({ width, height: INITIAL_VIEWPORT_HEIGHT });
		// The height is the document's, and it is read until it stops moving: the resize that sets it is
		// also what makes the shell's client re-measure, so one read is a measurement of the page mid-step.
		await settleHeight(page, width);
		// The resize re-lays out the page and re-rasterizes its text, so the image
		// waits for fonts and frames rather than for a number of milliseconds.
		await settled(page);
		writeFileSync(options.out, await agreedShot(page));
	} finally {
		await browser.close();
	}
}
