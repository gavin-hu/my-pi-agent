/**
 * The browser e2e suite's Playwright Test fixtures: one browser and one persistent mount source
 * per worker, a test-scoped context/page, and a per-test reset of the surface slots and worker
 * temp roots.
 *
 * Every spec imports `test`, `expect` and the Playwright hooks from here; nothing launches a
 * browser itself. The worker's `app` owns the single loopback mount source, its temp roots and
 * the reset registry; every page a fixture opens gets the shared stream stub and a fake clock
 * installed before its first navigation.
 */

import { mkdirSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test as base, expect } from "@playwright/test";
import type { Browser, BrowserContext, BrowserContextOptions, Page } from "@playwright/test";
import type { MountSource } from "@gavin-hu/pi-bytefly/lib/surface/http/index.ts";
import { VIEWPORT } from "../playwright.config.ts";
import { createMountSource, type MountHost } from "./serve.ts";
import { STREAM_STUB_INIT, TRACKED_STREAM_STUB_INIT } from "./stream.ts";

/** The fixed clock every page and fixture defaults to. */
export const DEFAULT_CLOCK_TIME = 1_760_000_000_000;

/** The worker-scoped app harness every spec shares within one Playwright worker. */
export interface WorkerApp {
	readonly mount: MountSource;
	/** One worker temp root for a named surface, cleared in place between tests. */
	root(name: string): string;
	/** A lazily created worker-scoped slot (one per surface fixture). */
	slot<T>(name: string, init: () => T | Promise<T>): Promise<T>;
	/** Register a per-test reset for a surface slot. */
	onReset(reset: () => void | Promise<void>): void;
	/** Register a worker-teardown callback. */
	onTeardown(run: () => void | Promise<void>): void;
	/** Clear every slot and every worker temp root in place. */
	reset(): Promise<void>;
	/** Release the worker's surfaces and temp roots. */
	close(): Promise<void>;
}

function clearDir(dir: string): void {
	let entries: string[] = [];
	try {
		entries = readdirSync(dir);
	} catch {
		return;
	}
	for (const entry of entries) rmSync(join(dir, entry), { recursive: true, force: true });
}

function createWorkerApp(host: MountHost): WorkerApp {
	const workerRoot = mkdtempSync(join(tmpdir(), "web-e2e-worker-"));
	const roots = new Map<string, string>();
	const slots = new Map<string, Promise<unknown>>();
	const resets: Array<() => void | Promise<void>> = [];
	const teardowns: Array<() => void | Promise<void>> = [];
	return {
		mount: host.mount,
		root(name) {
			const safe = name.replace(/[^A-Za-z0-9._-]/g, "_");
			const existing = roots.get(safe);
			if (existing !== undefined) return existing;
			const dir = join(workerRoot, safe);
			mkdirSync(dir, { recursive: true });
			roots.set(safe, dir);
			return dir;
		},
		async slot<T>(name: string, init: () => T | Promise<T>): Promise<T> {
			const existing = slots.get(name);
			if (existing !== undefined) return existing as Promise<T>;
			const created = Promise.resolve().then(init);
			slots.set(name, created);
			try {
				return await created;
			} catch (error) {
				slots.delete(name);
				throw error;
			}
		},
		onReset(reset) {
			resets.push(reset);
		},
		onTeardown(run) {
			teardowns.push(run);
		},
		async reset() {
			for (const reset of [...resets].reverse()) await reset();
			for (const dir of roots.values()) clearDir(dir);
		},
		async close() {
			for (const run of [...teardowns].reverse()) await run();
			for (const dir of roots.values()) clearDir(dir);
			rmSync(workerRoot, { recursive: true, force: true });
		},
	};
}

/** Options a fixture page may ask for, matching Playwright's `browser.newPage`. */
export type NewPageOptions = BrowserContextOptions;

/** Per-page fixture wiring: an explicit clock origin and whether the stream registers a server sink. */
export interface NewPageSetup {
	clockTime?: number;
	trackStreams?: boolean;
}

/**
 * One test's bound harness: pages and contexts are test-scoped; surface slots, mounts and worker
 * temp roots are reset automatically at teardown even when a case closes or removes nothing.
 */
export class TestHarness {
	readonly browser: Browser;
	readonly context: BrowserContext;
	readonly page: Page;
	readonly app: WorkerApp;
	private readonly contexts = new Set<BrowserContext>();
	private readonly cleanups: Array<() => void | Promise<void>> = [];
	private readonly pages = new Set<Page>();
	private builtInUsed = false;
	private closed = false;

	constructor(app: WorkerApp, browser: Browser, context: BrowserContext, page: Page) {
		this.app = app;
		this.browser = browser;
		this.context = context;
		this.page = page;
	}

	/** Register a cleanup (extra listener); runs at test end in reverse order. */
	register(cleanup: () => void | Promise<void>): void {
		this.cleanups.push(cleanup);
	}

	/**
	 * Open one test-scoped page. The first plain page reuses Playwright's built-in test `page`;
	 * any page with its own options or any later page gets a fresh tracked context, closed at test
	 * end. This mirrors `browser.newPage(options)` while keeping every page test-scoped.
	 */
	async newPage(options: NewPageOptions = {}, setup: NewPageSetup = {}): Promise<Page> {
		const keys = Object.keys(options);
		const defaultable = keys.every((key) => key === "viewport" || key === "reducedMotion");
		const clockTime = setup.clockTime ?? DEFAULT_CLOCK_TIME;
		const script = setup.trackStreams === true ? TRACKED_STREAM_STUB_INIT : STREAM_STUB_INIT;
		if (!this.builtInUsed && defaultable) {
			this.builtInUsed = true;
			await this.page.clock.install({ time: clockTime });
			await this.page.addInitScript(script);
			if (options.viewport !== undefined && options.viewport !== null)
				await this.page.setViewportSize(options.viewport);
			return this.page;
		}
		const context = await this.newContext(options, { clockTime, trackStreams: setup.trackStreams });
		const page = await context.newPage();
		this.pages.add(page);
		return page;
	}

	/** Open a tracked extra context for this test; closed automatically at teardown. */
	async newContext(options: NewPageOptions = {}, setup: NewPageSetup = {}): Promise<BrowserContext> {
		const context = await this.browser.newContext({
			viewport: VIEWPORT,
			reducedMotion: "reduce",
			...options,
		});
		await context.clock.install({ time: setup.clockTime ?? DEFAULT_CLOCK_TIME });
		await context.addInitScript(setup.trackStreams === true ? TRACKED_STREAM_STUB_INIT : STREAM_STUB_INIT);
		this.contexts.add(context);
		return context;
	}

	/** Run the automatic per-test teardown. Idempotent. */
	async cleanup(): Promise<void> {
		if (this.closed) return;
		this.closed = true;
		for (const page of this.pages) await page.close().catch(() => undefined);
		this.pages.clear();
		for (const context of [...this.contexts].reverse()) await context.close().catch(() => undefined);
		this.contexts.clear();
		await this.app.reset().catch(() => undefined);
		for (const cleanup of this.cleanups.reverse()) {
			try {
				await cleanup();
			} catch {
				// A teardown failure must not mask the test's own result.
			}
		}
		this.cleanups.length = 0;
	}
}

/** The harness of the test currently running in this worker, for fixture helpers. */
let current: TestHarness | undefined;

/** The active test's harness, throwing outside a test so a leaked call fails loudly. */
export function harness(): TestHarness {
	if (current === undefined) throw new Error("browser fixture helper called outside a test");
	return current;
}

/** A temp dir for this test: a reset-in-place worker subdir reused by the same prefix. */
export function tempDir(prefix: string): string {
	return harness().app.root(prefix.replace(/-+$/, ""));
}

export const test = base.extend<{ _harness: void }, { app: WorkerApp }>({
	app: [
		async ({}, use) => {
			const host: MountHost = createMountSource();
			const app = createWorkerApp(host);
			await use(app);
			await app.close().catch(() => undefined);
			await host.close();
		},
		{ scope: "worker" },
	],
	_harness: [
		async ({ app, browser, context, page }, use) => {
			await app.reset();
			const bound = new TestHarness(app, browser, context, page);
			current = bound;
			try {
				await use();
			} finally {
				await bound.cleanup();
				if (current === bound) current = undefined;
			}
		},
		{ auto: true },
	],
});

export { expect };
export const describe = test.describe;
export const beforeEach = test.beforeEach;

export type { Browser, BrowserContext, BrowserContextOptions, Page };
