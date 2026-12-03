/**
 * One headless browser for the dev tooling: an Obscura endpoint this file spawns, and a
 * full-page PNG capture driven through it.
 *
 * Shared by `shots/plan-review.ts`, `shots/file-browse.ts`, `shots/cards.ts`, `shots/board.ts`,
 * `shots/video.ts`, `shots/webp.ts`, `tools/index.ts`, and the test helpers: every path that
 * needs a browser pays this one launch. The browser is the render-enabled Obscura build
 * (`obscura-aarch64-macos.tar.gz`, not the `-no-render` variant), found through `PI_OBSCURA`
 * first and then on `PATH`, so no capture downloads a browser of its own.
 *
 * `obscura serve` publishes the address it bound as atomic JSON once V8 is initialised
 * (`--ready-file`), so readiness is a file this module waits for rather than a banner to parse
 * or a port to guess: `--port 0` lets the kernel choose, and the file says which number it chose.
 * The endpoint is then handed to `playwright-core`'s `connectOverCDP`, and the driver stays
 * Playwright: `BrowserHandle` is engine-agnostic, so the pool, the suites and the captures keep
 * the contract they had when this file launched Chrome.
 *
 * Two flags are invariants rather than options: `--allow-private-network` (every suite serves its
 * page from a loopback Bun server, and Obscura blocks loopback by default) and `--allow-file-access`
 * (the posters and the tool gallery are `file://` documents).
 *
 * Value-only apart from the launch itself: the caller supplies the URL, the expressions to
 * evaluate before the capture, and the output path.
 */

import { spawn } from "node:child_process";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { type Browser, type Page, chromium } from "playwright-core";

/** The variable that names the binary, in every environment the package runs in. */
export const BROWSER_ENV = "PI_OBSCURA";

/** The binary's name on `PATH`, for a machine that installed it instead of unpacking it. */
const BINARY = "obscura";

/**
 * How long `obscura serve` gets to publish its address.
 *
 * It initialises V8 before it writes the ready file, which is most of a second on a cold machine
 * and well under this on a warm one; twenty seconds is the bound that keeps a binary that cannot
 * start from becoming every suite's first timeout.
 */
const READY_TIMEOUT_MS = 20_000;

/** How much of the engine's stderr a failed launch carries into its error. */
const STDERR_TAIL = 2_000;

/** How many launches this process has made, so two ready files in flight cannot collide. */
let launches = 0;

/**
 * The binary this machine has, or nothing when it has none.
 *
 * `PI_OBSCURA` wins: a path from an unpacked release, a wrapper, or a version a CI job pinned.
 * Without it the name is looked for on `PATH` — the same rule as any other tool this package
 * shells out to — so a machine that installed Obscura needs no configuration at all.
 */
export function findBrowser(): string | undefined {
	const named = process.env[BROWSER_ENV];
	if (named !== undefined && named !== "" && existsSync(named)) return named;
	for (const directory of (process.env.PATH ?? "").split(delimiter)) {
		if (directory === "") continue;
		for (const suffix of process.platform === "win32" ? [".exe", ""] : [""]) {
			const candidate = join(directory, `${BINARY}${suffix}`);
			if (existsSync(candidate)) return candidate;
		}
	}
	return undefined;
}

/** The binary to drive; a call that needs one without it says which variable names it. */
export function browserBinary(): string {
	const binary = findBrowser();
	if (binary === undefined) throw new Error(`no browser on this machine: ${BROWSER_ENV} names an Obscura binary.`);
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
 * One `obscura serve` process, and the CDP endpoint it published.
 *
 * Split out of {@link launchOneBrowser} so the pool can hold the process without holding a
 * connection: a capture wants the whole thing, and a test run hands the endpoint to the next file.
 * The kill is the caller's, and it is idempotent.
 */
export interface BrowserServer {
	/** The HTTP endpoint a client connects to, e.g. `http://127.0.0.1:58875`. */
	readonly endpoint: string;
	/** The browser's own pid, for the process that has to end it. */
	pid(): number | undefined;
	/** The exit the process took on its own, or `undefined` while it is up or after `kill()`. */
	exited(): BrowserExit | undefined;
	/** Kill the process; a browser already gone is not an error. */
	kill(): void;
	/** Drop the ready file and the process handle, after {@link kill}. */
	close(): Promise<void>;
}

/** What `obscura serve --ready-file` writes: the address it bound, once V8 is up. */
interface ReadyFile {
	host?: unknown;
	port?: unknown;
}

/** The endpoint a ready file names, or nothing while it does not name one. */
function endpointOf(ready: string): string | undefined {
	let text: string;
	try {
		text = readFileSync(ready, "utf-8");
	} catch {
		return undefined;
	}
	let parsed: ReadyFile;
	try {
		parsed = JSON.parse(text) as ReadyFile;
	} catch {
		// The write is atomic, so a half-written file is not expected; a stale one from an earlier
		// launch is removed before the spawn, and this covers a truncation race only.
		return undefined;
	}
	if (typeof parsed.host !== "string" || typeof parsed.port !== "number") return undefined;
	return `http://${parsed.host}:${parsed.port}`;
}

/** The exit, in the words a failure uses: the code or the signal, never a bare `undefined`. */
function describeExit(exit: BrowserExit): string {
	return exit.signal === null ? `exit code ${exit.code ?? "none"}` : `signal ${exit.signal}`;
}

/**
 * Wait for the ready file, or fail naming the process and what it said.
 *
 * A file check every 20 ms rather than a fetch of the endpoint: the file is what the engine
 * promises to publish, it is atomic, and it answers the failure case the same way — a process
 * that died before it was ready is reported with its own exit and its own stderr, not as a
 * connection refused from a port nobody holds.
 */
async function waitForReady(ready: string, exit: () => BrowserExit | undefined, stderr: () => string): Promise<string> {
	const deadline = Date.now() + READY_TIMEOUT_MS;
	while (Date.now() < deadline) {
		const gone = exit();
		if (gone !== undefined) {
			throw new Error(`obscura serve ${describeExit(gone)} before it was ready${tailOf(stderr())}`);
		}
		const endpoint = endpointOf(ready);
		if (endpoint !== undefined) return endpoint;
		await delay(20);
	}
	throw new Error(`obscura serve did not publish ${ready} in ${READY_TIMEOUT_MS} ms${tailOf(stderr())}`);
}

/** What the engine said on stderr, as a clause a failure can carry, or nothing when it was quiet. */
function tailOf(stderr: string): string {
	const text = stderr.trim();
	return text === "" ? "" : `: ${text.split("\n").slice(-3).join(" · ")}`;
}

/**
 * Spawn one headless Obscura and hand back the endpoint it published, without connecting to it.
 *
 * The process is the only witness to how the browser went: a connection error reads the same
 * whether a starved machine killed it or we did, so a suite must not blame the machine for its
 * own teardown. {@link BrowserServer.kill} raises the flag before it kills, so only an unasked
 * exit lands in {@link BrowserServer.exited}.
 */
export async function launchBrowserServer(executablePath: string): Promise<BrowserServer> {
	launches += 1;
	const ready = join(tmpdir(), `my-pi-agent-obscura-${process.pid}-${launches}.json`);
	rmSync(ready, { force: true });
	const child = spawn(
		executablePath,
		[
			"serve",
			// The kernel picks the port; the ready file says which one it picked, so two checkouts
			// cannot race for a number and no caller has to search for a free one.
			"--port",
			"0",
			"--ready-file",
			ready,
			// Every suite serves its page from loopback, and every poster is a `file://` document.
			"--allow-private-network",
			"--allow-file-access",
			// The engine's own console is not this package's log; a failure carries its tail instead.
			"--quiet",
		],
		{ stdio: ["ignore", "ignore", "pipe"] },
	);
	let exit: BrowserExit | undefined;
	let closing = false;
	let stderr = "";
	child.stderr?.setEncoding("utf-8");
	child.stderr?.on("data", (chunk: string) => {
		stderr = (stderr + chunk).slice(-STDERR_TAIL);
	});
	child.once("exit", (code, signal) => {
		if (!closing) exit = { code, signal };
	});
	const kill = (): void => {
		closing = true;
		child.kill("SIGKILL");
	};
	const discard = (): void => {
		rmSync(ready, { force: true });
	};
	try {
		const endpoint = await waitForReady(
			ready,
			() => exit,
			() => stderr,
		);
		return {
			endpoint,
			pid: () => child.pid,
			exited: () => exit,
			kill,
			// A process that is already gone cannot be shut down politely, and a file whose browser
			// died mid-way still owes a clean `afterAll`: a refusal here would report the death twice.
			close: async () => {
				discard();
			},
		};
	} catch (error) {
		kill();
		discard();
		throw error;
	}
}

/** Connect to an Obscura endpoint: one client per caller, over the DevTools protocol. */
export function connectBrowser(endpoint: string): Promise<Browser> {
	return chromium.connectOverCDP(endpoint);
}

/**
 * Boot one headless browser, closed by killing it.
 *
 * Obscura's own shutdown has no polite path here, and a run that wants a browser for one image
 * should not pay for a graceful one: a SIGKILL drops the process and its worker in milliseconds.
 */
export async function launchOneBrowser(executablePath: string): Promise<BrowserHandle> {
	const server = await launchBrowserServer(executablePath);
	const browser = await connectBrowser(server.endpoint);
	return {
		newPage: (options) => browser.newPage(options),
		exited: () => server.exited(),
		pid: () => server.pid(),
		close: async () => {
			server.kill();
			await browser.close().catch(() => undefined);
			await server.close().catch(() => undefined);
		},
	};
}

/** One expression evaluated in the page before the capture. A promise is awaited. */
export interface ShotStep {
	/** JavaScript evaluated in the page. */
	expression: string;
}

/** A full-page capture request. */
export interface ShotOptions {
	/** The URL the browser opens. */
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
	before?: ShotStep[];
}

/** The rows the capture opens with; the document's own height decides the image. */
const VIEWPORT_HEIGHT = 900;

/** How long the page gets to reach the requested document and report itself ready. */
const LOAD_TIMEOUT_MS = 15_000;

/** How many buffered shots a capture may take before it writes the last one it has. */
const STABLE_SHOTS = 3;

/**
 * Chrome's `--hide-scrollbars` launch flag, as a stylesheet.
 *
 * The window is sized to the document, so a rendered scrollbar would be inside the image and
 * shrink every line it covers by its width — the flag was the old way to say so, and this is the
 * way that survives a launch seam with no browser-specific flags.
 */
const HIDE_SCROLLBARS = "html{scrollbar-width:none}::-webkit-scrollbar{display:none}";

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
	throw new Error("the browser kept replacing the page context.");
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
 * Capture `options.url` as one full-page PNG, at the requested device scale.
 *
 * The document is awaited at its own origin rather than at the tab
 * Playwright opens first: `about:blank` is a real page, so a `before` step run
 * there would silently do nothing and the shot would show an empty shell.
 */
export async function captureFullPage(options: ShotOptions): Promise<void> {
	const browser = await launchOneBrowser(browserBinary());
	try {
		const page = await browser.newPage({
			viewport: { width: options.width, height: VIEWPORT_HEIGHT },
			deviceScaleFactor: options.scale ?? 2,
			reducedMotion: "reduce",
		});
		// Before the first navigation: a capture that starts from restored state needs
		// its storage in place before the page's own scripts run.
		for (const script of options.init ?? []) await page.addInitScript({ content: script });
		await page.addInitScript({ content: `document.addEventListener("DOMContentLoaded", function () {
			var style = document.createElement("style");
			style.textContent = ${JSON.stringify(HIDE_SCROLLBARS)};
			document.documentElement.appendChild(style);
		});` });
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
		if (width !== options.width) await page.setViewportSize({ width, height: VIEWPORT_HEIGHT });
		const contentHeight = await page.evaluate<number>("Math.ceil(document.body.getBoundingClientRect().height)");
		await page.setViewportSize({ width, height: Math.max(1, contentHeight) });
		// The resize re-lays out the page and re-rasterizes its text, so the image
		// waits for fonts and frames rather than for a number of milliseconds.
		await settled(page);
		writeFileSync(options.out, await agreedShot(page));
	} finally {
		await browser.close();
	}
}
