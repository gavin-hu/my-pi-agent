/**
 * A headless browser for a suite: one per slot, connected per file.
 *
 * A machine used to keep one Chrome in a temp-dir record, "so two checkouts share one browser" — and
 * that shared record is what made two panes red each other: both joined the one browser, and a file's
 * close dropped contexts it did not own. Measured, two panes: 56 and 50 failures, every one a browser
 * case, against 0 for a single pane on the same tree. So a browser now belongs to a **slot**: a file
 * leases one, joins the Chrome that slot still holds or boots it, and gives the slot back when the
 * file is done. At most `slots` browsers exist on a machine, which is what the lease is for.
 *
 * The launch and its kill live in `scripts/capture/chrome.ts`, because a capture pays the same four
 * seconds for Chrome's own shutdown and has the same reason to skip it: a SIGKILL drops the browser
 * and its helper processes in ten milliseconds, with Playwright still removing the profile. That is
 * A slot's browser does not outlive the run that booted it: `close()` below closes it, so there is
 * nothing for a later file to join — measured, none is left once a file exits, and the endpoint its
 * record named answers ECONNREFUSED. The browser that does outlive its run is the one whose run was
 * killed before it could close it, and the next lease kills that pid from the slot's record rather
 * than inheriting a browser nothing can reach. The machine's `slots` is what bounds how many exist.
 *
 * `PI_NO_LEASE=1` boots a browser this file owns and kills, with no slot: the repro that needs its
 * own process, and the escape a person uses when the lease itself is what they are debugging.
 */

import { type Browser, type Page, chromium } from "playwright-core";
import {
	type BrowserExit,
	type BrowserHandle,
	type ChromeServer,
	launchChrome,
	launchChromeServer,
} from "../../scripts/capture/chrome.ts";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { forgetBrowser, recordBrowser } from "./slots/browsers.ts";
import { machineRoot } from "./slots/dir.ts";
import { leaseSlot, type Purpose, type Slot } from "./slots/lease.ts";

/** One browser a suite drives, and the close that does not wait on Chrome. */
export type TestBrowser = BrowserHandle;

/** The exit a browser this file did not spawn leaves, when it cannot name a code. */
const UNKNOWN_DEATH: BrowserExit = { code: null, signal: null };

/**
 * The window a browser case opens at, and the tab it opens in.
 *
 * A tab is the expensive half of a boot — measured at ~230 ms against ~30 ms to load a document
 * into one already open — and it costs a fresh context with it, so a suite buys one and each case
 * replaces its document. The viewport belongs to the tab rather than to the document, so it is put
 * back before every case: a case that shrank the window would otherwise draw the next one at that
 * width. One owner for that rule, because the plan review and the code review each had a copy.
 */
export const SUITE_VIEWPORT = { width: 1280, height: 900 } as const;

/** The tab each suite's browser keeps. One browser per suite, so this is one per suite. */
const tabs = new WeakMap<TestBrowser, Page>();

/** The suite's tab at the suite's window: the one it already has, or a first one. */
export async function suiteTab(browser: TestBrowser): Promise<Page> {
	const kept = tabs.get(browser);
	if (kept !== undefined && !kept.isClosed()) {
		await kept.setViewportSize(SUITE_VIEWPORT);
		return kept;
	}
	const page = await browser.newPage({ viewport: SUITE_VIEWPORT, reducedMotion: "reduce" });
	tabs.set(browser, page);
	return page;
}

/** Clear the tab's own draft storage, for a case that must open on an empty store. */
export async function clearTabStore(page: Page): Promise<void> {
	await page
		.evaluate(() => {
			const view = globalThis as unknown as {
				sessionStorage?: { clear(): void };
				localStorage?: { clear(): void };
			};
			view.sessionStorage?.clear();
			view.localStorage?.clear();
		})
		.catch(() => undefined);
}

/**
 * The binary a suite passes, or the sentence that says why it cannot have one.
 *
 * A suite that forgot its skip says so, rather than launching a browser this package does not ship and
 * reading a build error out of Playwright.
 */
function requireBrowser(executablePath: string | undefined): string {
	if (executablePath === undefined) throw new Error("no browser on this machine: PI_CHROME names one");
	return executablePath;
}

/** Connect to a browser a slot still holds, or nothing when its endpoint has gone. */
async function connectTo(ws: string): Promise<Browser | undefined> {
	try {
		return await chromium.connect(ws);
	} catch {
		return undefined;
	}
}

/**
 * The contexts a browser is carrying when this file arrives.
 *
 * A slot's Chrome outlives the run that booted it, so the first file to join it inherits whatever
 * that run left open. Dropping them is the file's own cleanup rather than a courtesy: a page whose
 * stream still polls a dead origin makes the next navigation pay for the backoff.
 */
async function dropContexts(browser: Browser): Promise<void> {
	for (const context of browser.contexts()) await context.close().catch(() => undefined);
}

/** A connected browser, reported as alive until its connection or its process goes. */
function slotHandle(browser: Browser, slot: Slot, server?: ChromeServer, forget: () => void = () => {}): BrowserHandle {
	const browserPid = server?.pid();
	let closed = false;
	return {
		newPage: (options) => browser.newPage(options),
		close: async () => {
			if (closed) return;
			closed = true;
			await dropContexts(browser);
			// End the process before the directory goes: the release below settles the slot's profiles, and
			// a profile removed under a running browser is one it keeps writing into. `browser.close()`
			// alone leaves that on Chrome's four-second shutdown, which is why the kill is asked first.
			server?.kill();
			await browser.close().catch(() => undefined);
			await server?.close().catch(() => undefined);
			// The record is what a later run would reap this by, so a clean close takes it away with it.
			forget();
			slot.release();
		},
		exited: () => {
			if (closed) return undefined;
			const reported = server?.exited();
			if (reported !== undefined) return reported;
			return browser.isConnected() ? undefined : UNKNOWN_DEATH;
		},
		pid: () => browserPid,
	};
}

/**
 * The directory a boot's profile may go in.
 *
 * A seat owns one; a run that never got a seat owns none, and boots into `outside/` under the same
 * root — because a boot that names no directory is a boot nothing can sweep. `profileRoot: ""`
 * reads as a blank `TMPDIR`, and a blank `TMPDIR` is not an error: `os.tmpdir()` falls back to
 * `/tmp`, where `sweep-profiles.ts` never looks.
 */
function profileDirOf(slot: Slot): string {
	if (!slot.outside) return slot.dir;
	const dir = join(machineRoot(), "outside");
	mkdirSync(dir, { recursive: true });
	return dir;
}

/** Boot or join the browser a slot holds, and record it so the next file can join it too. */
async function fromSlot(binary: string, slot: Slot): Promise<BrowserHandle> {
	if (slot.joined !== undefined) {
		const joined = await connectTo(slot.joined);
		if (joined !== undefined) {
			await dropContexts(joined);
			return slotHandle(joined, slot);
		}
	}
	// The machine's root, kept rather than re-derived: a launch in this process is holding `TMPDIR` for the
	// length of its profile, so a fresh `slotsRoot()` here could answer a root inside that slot (#1626).
	const root = machineRoot();
	const dir = profileDirOf(slot);
	const server = await launchChromeServer(binary, [], { profileRoot: dir });
	const browser = await chromium.connect(server.wsEndpoint);
	slot.own({ ws: server.wsEndpoint, ...(server.pid() === undefined ? {} : { browserPid: server.pid() }) });
	// Written by the boot itself, so a run that holds no seat is recorded as well as one that does:
	// the seat's record dies with the run, and this one is named by the owner so the next run finds it.
	recordBrowser(root, {
		ownerPid: process.pid,
		dir,
		...(server.pid() === undefined ? {} : { browserPid: server.pid() }),
	});
	return slotHandle(browser, slot, server, () => forgetBrowser(root, process.pid));
}

/**
 * Boot or join the run's browser from `executablePath`, or say why a suite cannot.
 *
 * `purpose` is `browser` for a suite that draws pages and `spawn` for one that only shells out: both
 * are an expensive child, so both take a seat, and a case that reads a string takes none.
 */
export async function launchBrowser(
	executablePath: string | undefined,
	purpose: Purpose = "browser",
): Promise<TestBrowser> {
	const binary = requireBrowser(executablePath);
	if (process.env.PI_NO_LEASE === "1") return launchChrome(binary);
	return fromSlot(binary, await leaseSlot(purpose));
}

/**
 * Boot a browser this file owns, for a case that has to read *how* it went.
 *
 * A browser joined to a slot carries no child process of its own, so its `exited()` can only ever be
 * `UNKNOWN_DEATH` (`{ code: null, signal: null }`): the exit event reaches the process that spawned the
 * child and no other. A case asserting a signal therefore must not join a slot — and a case that kills
 * a browser it does not own takes the machine's browser down with it.
 */
export async function launchOwnBrowser(executablePath: string | undefined): Promise<TestBrowser> {
	return launchChrome(requireBrowser(executablePath));
}

/**
 * The sentence a case fails with when the browser behind it died.
 *
 * Without it a death surfaces wherever the next await happened to be, wearing that case's own
 * budget: a 30-second timeout in a suite that takes 4 seconds, which reads as a defect in a file
 * the card never touched and costs a whole second gate run to explain. `undefined` means the
 * browser is up (or was closed by us), so a caller can rethrow its own error unchanged.
 */
export function browserDeath(browser: TestBrowser): Error | undefined {
	const exit = browser.exited();
	if (exit === undefined) return undefined;
	const how = exit.signal === null ? `code ${exit.code ?? "none"}` : `signal ${exit.signal}`;
	return new Error(
		`the headless browser exited (${how}) before this case — the machine, not the case: run it alone before calling it a defect`,
	);
}

/**
 * Throw the death, if there is one, before a case spends its budget on a browser that is gone.
 *
 * Called at the top of the paths that reuse a tab, because that is where a dead browser is met:
 * a suite that opens a tab per case already fails fast on the connection, and one that reloads a
 * shared tab waits out its own timeout instead.
 */
export function alive(browser: TestBrowser): void {
	const death = browserDeath(browser);
	if (death !== undefined) throw death;
}

/**
 * One call on a browser, reported as a death when the browser went rather than as the call's error.
 *
 * The check before the call covers a browser already gone; the catch covers the one that went
 * between the two, which is the narrow window a reload lands in. A live browser keeps its own
 * error untouched — that is the half a reader cannot see from the sentence, so the repro asserts
 * the same error comes back out rather than a rewritten one.
 */
export async function guarded<T>(browser: TestBrowser, call: () => Promise<T>): Promise<T> {
	alive(browser);
	try {
		return await call();
	} catch (error) {
		throw browserDeath(browser) ?? error;
	}
}
