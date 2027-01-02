/**
 * The shipped browse page over one worker-persistent `/code` mount: a reusable worker tree root,
 * a worker review page, and a per-test browse page opened over the case's root.
 *
 * The e2e package owns its fixture surface: files are written under the worker's tree root by the
 * case, `openPage` serves the shipped browse and review routes over the worker's socket, and every
 * tab is closed by the test-scoped harness.
 */

import { mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { Page } from "@playwright/test";
import { DEFAULT_CONFIG, type ServeConfig } from "@gavin-hu/pi-bytefly-code/extensions/codebase/config/browse.ts";
import type { GitDiffProvider } from "@gavin-hu/pi-bytefly-code/extensions/codebase/diff/repo.ts";
import {
	openPage,
	type Page as ServedPage,
	type ReviewPart,
	type ReviewSeam,
} from "@gavin-hu/pi-bytefly-code/extensions/codebase/page.ts";
import { BROWSE, viewHref } from "@gavin-hu/pi-bytefly-code/extensions/codebase/shell/views.ts";
import {
	changeIndexOf,
	type LiveSnapshot,
} from "@gavin-hu/pi-bytefly-code/extensions/codebase/transport/browse/live.ts";
import { changeRevision } from "@gavin-hu/pi-bytefly-code/extensions/codebase/transport/browse/rev.ts";
import type { ArmTimer } from "@gavin-hu/pi-bytefly/lib/host/timer.ts";
import { VIEWPORT } from "../playwright.config.ts";
import { createMountSource } from "./serve.ts";
import { pushFrame } from "./stream.ts";
import { expect, harness } from "./test.ts";

/** How long a browse page gets to paint. */
export const BROWSE_PAINT_MS = 10_000;

/** One temp root a case owns: written files, the directory, and the close that removes it. */
export interface BrowseRoot {
	root: string;
	remove(): void;
}

/** Clear a directory's children in place, never removing the directory itself. */
function clearDir(dir: string): void {
	let entries: string[] = [];
	try {
		entries = readdirSync(dir);
	} catch {
		return;
	}
	for (const entry of entries) rmSync(join(dir, entry), { recursive: true, force: true });
}

/** Reset the worker's code tree root and answer its path. */
export function resetCodeRoot(): string {
	const dir = harness().app.root("code");
	clearDir(dir);
	return dir;
}

/** One test's state over the worker `/code` page. */
export interface CodeActive {
	part?: ReviewPart;
	onAbandoned?: () => void;
	schedule?: ArmTimer;
	cancelGrace?: () => void;
}

/** The worker `/code` surface every browse and review case shares. */
export interface CodeSlot {
	readonly page: ServedPage;
	readonly root: string;
	readonly config: ServeConfig;
	active?: CodeActive;
	/** The live status frame the next browse tab receives, when live status is on. */
	live?: LiveSnapshot;
}

/** Create (once per worker) the `/code` page mount. */
export async function codeSlot(): Promise<CodeSlot> {
	const app = harness().app;
	return app.slot<CodeSlot>("code", async () => {
		const root = app.root("code");
		const config: ServeConfig = { ...DEFAULT_CONFIG, live: true, liveIntervalMs: 60_000 };
		let active: CodeActive | undefined;
		const seam: ReviewSeam = {
			read: () => active?.part,
			ready: async () => active?.part,
		};
		const outcome = await openPage({
			root,
			config,
			mount: app.mount,
			session: "web-e2e-code",
			review: seam,
			onAbandoned: () => active?.onAbandoned?.(),
			schedule: (ms, run) => {
				const schedule = active?.schedule;
				return schedule === undefined ? () => {} : schedule(ms, run);
			},
		});
		if (outcome.kind !== "served") throw new Error(outcome.reason);
		const page = outcome.page;
		const slot: CodeSlot = {
			page,
			root,
			config,
			get active() {
				return active;
			},
			set active(next: CodeActive | undefined) {
				active = next;
			},
		};
		app.onReset(() => {
			slot.active?.cancelGrace?.();
			active = undefined;
		});
		app.onTeardown(() => page.close());
		return slot;
	});
}

/** Write a tree of files under the worker tree root, owned by the case that asked for it. */
export function browseRoot(_prefix: string, files: Record<string, string>): BrowseRoot {
	const base = resetCodeRoot();
	for (const [rel, content] of Object.entries(files)) {
		const path = join(base, ...rel.split("/"));
		mkdirSync(dirname(path), { recursive: true });
		writeFileSync(path, content);
	}
	const remove = () => clearDir(base);
	return { root: base, remove };
}

/** One served browse page: where it is, and the close it owns. */
export interface BrowseServer {
	url: string;
	origin: string;
	base: string;
	close(): Promise<void>;
}

export interface BrowseOptions {
	config?: ServeConfig;
	diff?: GitDiffProvider;
}

/** Serve a browse page rooted at `root` on its own loopback mount for this test. */
export async function mountBrowse(root: string, options: BrowseOptions = {}): Promise<BrowseServer> {
	const slot = await codeSlot();
	slot.active?.cancelGrace?.();
	slot.active = undefined;
	const config: ServeConfig = { ...(options.config ?? { ...DEFAULT_CONFIG, live: false }) };
	const host = createMountSource();
	const outcome = await openPage({
		root,
		config,
		mount: host.mount,
		session: "web-e2e-browse",
		...(options.diff === undefined ? {} : { diff: options.diff }),
	});
	if (outcome.kind !== "served") {
		await host.close();
		throw new Error(outcome.reason);
	}
	const page = outcome.page;
	slot.live = undefined;
	if (config.live && options.diff !== undefined) {
		const list = await options.diff.list("head").catch(() => undefined);
		if (list !== undefined) {
			const index = changeIndexOf(list);
			const changes = {
				count: index.count,
				insertions: index.insertions,
				deletions: index.deletions,
				files: [...index.files].sort(),
				dirs: [...index.dirs].sort(),
			};
			slot.live = {
				uptimeMs: 0,
				requests: 1,
				git: null,
				changes: { ...changes, rev: changeRevision(changes) },
			};
		}
	}
	const origin = page.origin;
	const base = page.base;
	const url = page.url;
	let closed = false;
	const close = async () => {
		if (closed) return;
		closed = true;
		slot.live = undefined;
		await page.close();
		await host.close();
	};
	return { url, origin, base, close };
}

/** One fresh test-scoped tab on a browse address, settled on the page's shell. */
export async function openBrowseTab(
	url: string,
	viewport: { width: number; height: number } = VIEWPORT,
): Promise<Page> {
	const page = await harness().newPage({ viewport, reducedMotion: "reduce" });
	await page.goto(url, { waitUntil: "load" });
	await expect(page.locator("body.bf-app")).toBeAttached({ timeout: BROWSE_PAINT_MS });
	const slot = await codeSlot();
	if (slot.live !== undefined) await pushFrame(page, slot.live, "status");
	return page;
}

/** The tree's routes under the page's root, rebuilt from the product's own view href. */
export function treeBase(server: { origin: string }): string {
	return `${server.origin}${viewHref(BROWSE)}/`;
}
