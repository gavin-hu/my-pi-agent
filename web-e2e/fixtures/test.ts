/**
 * The browser e2e suite's Playwright Test fixtures: one browser and one app mount source per
 * worker, a test-scoped context/page, and automatic per-test cleanup of pages, mounts and temp
 * files the fixtures opened.
 *
 * Every spec imports `test`, `expect` and the Playwright hooks from here; nothing launches a browser
 * itself. The worker's `app` owns the single loopback mount source, while each test
 * owns its own pages, contexts and mounts through the built-in `browser`, `context` and `page`
 * fixtures.
 */

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test as base, expect } from "@playwright/test";
import type { Browser, BrowserContext, BrowserContextOptions, Page } from "@playwright/test";
import type { MountOutcome, MountSource, MountSpec, HttpMount } from "@gavin-hu/pi-bytefly/lib/surface/http/index.ts";
import { VIEWPORT } from "../playwright.config.ts";
import { createMountSource, type MountHost } from "./serve.ts";

/** The worker-scoped app harness every spec shares within one Playwright worker. */
export interface WorkerApp {
	readonly mount: MountSource;
}

/** Options a fixture page may ask for, matching Playwright's `browser.newPage`. */
export type NewPageOptions = BrowserContextOptions;

/**
 * One test's bound harness: pages and contexts are test-scoped, mounts and temp files are released
 * automatically at teardown even when a case closes or removes nothing.
 */
export class TestHarness {
	readonly browser: Browser;
	readonly context: BrowserContext;
	readonly page: Page;
	private readonly app: WorkerApp;
	private readonly mounts = new Set<HttpMount>();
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

	/** Mount one prefix for this test; the release runs again at test end (idempotently). */
	readonly mount: MountSource = async (spec: MountSpec): Promise<MountOutcome> => {
		const outcome = await this.app.mount(spec);
		if (outcome.kind !== "mounted") return outcome;
		const inner = outcome.mount;
		let released = false;
		const handle: HttpMount = {
			base: inner.base,
			origin: inner.origin,
			port: inner.port,
			release: async () => {
				if (released) return;
				released = true;
				this.mounts.delete(handle);
				await inner.release().catch(() => undefined);
			},
		};
		this.mounts.add(handle);
		return { kind: "mounted", mount: handle };
	};

	/** Register a cleanup (temp dir, extra listener); runs at test end in reverse order. */
	register(cleanup: () => void | Promise<void>): void {
		this.cleanups.push(cleanup);
	}

	/**
	 * Open one test-scoped page. The first plain page reuses Playwright's built-in test `page`;
	 * any page with its own options or any later page gets a fresh tracked context, closed at test
	 * end. This mirrors `browser.newPage(options)` while keeping every page test-scoped.
	 */
	async newPage(options: NewPageOptions = {}): Promise<Page> {
		const keys = Object.keys(options);
		const defaultable = keys.every((key) => key === "viewport" || key === "reducedMotion");
		if (!this.builtInUsed && defaultable) {
			this.builtInUsed = true;
			if (options.viewport !== undefined && options.viewport !== null)
				await this.page.setViewportSize(options.viewport);
			return this.page;
		}
		const context = await this.newContext(options);
		const page = await context.newPage();
		this.pages.add(page);
		return page;
	}

	/** Open a tracked extra context for this test; closed automatically at teardown. */
	async newContext(options: NewPageOptions = {}): Promise<BrowserContext> {
		const context = await this.browser.newContext({
			viewport: VIEWPORT,
			reducedMotion: "reduce",
			...options,
		});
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
		for (const mount of [...this.mounts].reverse()) await mount.release().catch(() => undefined);
		this.mounts.clear();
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

/** Create a temp dir for this test and remove it in the automatic teardown. */
export function tempDir(prefix: string): string {
	const dir = mkdtempSync(join(tmpdir(), prefix));
	harness().register(() => rmSync(dir, { recursive: true, force: true }));
	return dir;
}

export const test = base.extend<{ _harness: void }, { app: WorkerApp }>({
	app: [
		async ({}, use) => {
			const host: MountHost = createMountSource();
			await use({ mount: host.mount });
			await host.close();
		},
		{ scope: "worker" },
	],
	_harness: [
		async ({ app, browser, context, page }, use) => {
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
