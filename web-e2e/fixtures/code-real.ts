/**
 * The shipped code page over a real git repository, a real snapshot reader, a real review store and
 * the shipped event stream — no stubbed diff, no stubbed stream, no fake git.
 *
 * A case owns one repository under the worker temp root, and the page mounts on its own loopback
 * mount through the product's `openPage`, with the browse page's local git providers and the review
 * page's `createReviewReaderFrom`. Tabs opened through this fixture use the browser's real
 * EventSource and clock, so stream delivery, path freshness and the review's live repaint meet
 * what a person's browser meets.
 */

import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import type { BrowserContext, Page } from "@playwright/test";
import type { ServeConfig } from "@gavin-hu/pi-bytefly-code/extensions/codebase/config/browse.ts";
import { DEFAULT_CONFIG } from "@gavin-hu/pi-bytefly-code/extensions/codebase/config/browse.ts";
import { createLocalGitDiff, createLocalGitStatus } from "@gavin-hu/pi-bytefly-code/extensions/codebase/diff/repo.ts";
import { createReviewReaderFrom } from "@gavin-hu/pi-bytefly-code/extensions/codebase/diff/read.ts";
import type { ReviewPreset, ReviewScope } from "@gavin-hu/pi-bytefly-code/extensions/codebase/diff/scope.ts";
import { createReviewStore } from "@gavin-hu/pi-bytefly-code/extensions/codebase/comment/store.ts";
import type { ReviewComment } from "@gavin-hu/pi-bytefly-code/extensions/codebase/comment/types.ts";
import {
	openPage,
	type Page as ServedPage,
	type ReviewPart,
} from "@gavin-hu/pi-bytefly-code/extensions/codebase/page.ts";
import type { ReviewCurrent } from "@gavin-hu/pi-bytefly-code/extensions/codebase/page/types.ts";
import { createProcessRunner } from "@gavin-hu/pi-bytefly/lib/host/git/index.ts";
import { VIEWPORT } from "../playwright.config.ts";
import { createMountSource } from "./serve.ts";
import { harness, tempDir } from "./test.ts";

/** A one-pixel PNG a listing can thumb and a file page can draw. */
export const TINY_PNG = Buffer.from(
	"iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
	"base64",
);

/** One real repository a case builds file by file. */
export interface RealRepo {
	root: string;
	/** Run git in the repository and return stdout. */
	git(args: string[]): string;
	write(rel: string, content: string | Buffer): void;
	commit(message: string): void;
	close(): void;
}

/** A git repository under the worker temp root, initialised on `main` with an identity configured. */
export function realRepo(prefix = "code-real"): RealRepo {
	const root = mkdtempSync(join(tempDir(prefix), "repo-"));
	const env = {
		...process.env,
		GIT_CONFIG_NOSYSTEM: "1",
		HOME: root,
		GIT_AUTHOR_NAME: "Web Test",
		GIT_AUTHOR_EMAIL: "web@example.test",
		GIT_COMMITTER_NAME: "Web Test",
		GIT_COMMITTER_EMAIL: "web@example.test",
	};
	const git = (args: string[]): string =>
		execFileSync("git", args, { cwd: root, encoding: "utf8", env, stdio: ["ignore", "pipe", "pipe"] });
	const repo: RealRepo = {
		root,
		git,
		write(rel, content) {
			const path = join(root, ...rel.split("/"));
			mkdirSync(dirname(path), { recursive: true });
			writeFileSync(path, content);
		},
		commit(message) {
			git(["add", "-A"]);
			git(["commit", "-m", message]);
		},
		close() {
			rmSync(root, { recursive: true, force: true });
		},
	};
	git(["init", "-b", "main"]);
	git(["config", "user.name", "Web Test"]);
	git(["config", "user.email", "web@example.test"]);
	git(["config", "commit.gpgsign", "false"]);
	git(["config", "core.autocrlf", "false"]);
	return repo;
}

/** The slice of a page's DOM that a case reads inside an `evaluate` callback (no DOM lib here). */
export interface PageElement {
	id: string;
	hidden: boolean;
	textContent: string | null;
	className: string;
	scrollWidth: number;
	clientWidth: number;
	getAttribute(name: string): string | null;
	querySelector(selector: string): PageElement | null;
	querySelectorAll(selector: string): ArrayLike<PageElement>;
	getBoundingClientRect(): { left: number; right: number; top: number; bottom: number; width: number; height: number };
}

export interface PageDoc {
	title: string;
	documentElement: { scrollWidth: number; clientWidth: number; getAttribute(name: string): string | null };
	activeElement: { id: string; getAttribute(name: string): string | null } | null;
	getElementById(id: string): PageElement | null;
	querySelector(selector: string): PageElement | null;
	querySelectorAll(selector: string): ArrayLike<PageElement>;
}

/** One mounted real code page, its review seam, and the sent notices the session received. */
export interface RealCodePage {
	page: ServedPage;
	url: string;
	origin: string;
	store: ReturnType<typeof createReviewStore>;
	sent: Array<{ id: string; comments: ReadonlyArray<ReviewComment> }>;
	/** The review the store currently holds, if any. */
	review(): ReturnType<ReturnType<typeof createReviewStore>["current"]>;
	/** Open a review page for a scope the way the door would. */
	openReview(scope: ReviewScope, preset?: ReviewPreset): void;
	close(): Promise<void>;
}

export interface RealPageOptions {
	config?: Partial<ServeConfig>;
	/** The configured base ref for the review reader; absent detects the default branch. */
	base?: string;
	maxFiles?: number;
	maxLines?: number;
}

/** Mount the shipped code page over one repository root, with real git and a real review reader. */
export async function mountRealCode(
	repo: Pick<RealRepo, "root">,
	options: RealPageOptions = {},
): Promise<RealCodePage> {
	const host = createMountSource();
	const config: ServeConfig = {
		...DEFAULT_CONFIG,
		live: true,
		liveIntervalMs: 100,
		...options.config,
	};
	const store = createReviewStore();
	const run = createProcessRunner({ timeoutMs: 4000 });
	const reader = createReviewReaderFrom(run, repo.root, {
		...(options.base === undefined ? {} : { base: options.base }),
		...(options.maxFiles === undefined ? {} : { maxFiles: options.maxFiles }),
		...(options.maxLines === undefined ? {} : { maxLines: options.maxLines }),
	});
	const current: ReviewCurrent = {
		place: () => ({ root: repo.root, repo: basename(repo.root) }),
		reader: () => reader,
		page: () => store.current(),
		snapshotOf: (page) => reader.snapshot(page.scope),
		async pruneMarks(page) {
			const outcome = await reader.snapshot(page.scope);
			if (outcome.kind === "snapshot") store.keep(outcome.snapshot.files.map((file) => file.rel));
		},
		async snapshot() {
			const page = store.current();
			return page === undefined
				? { kind: "failed", message: "this session has no review page open — run /review first" }
				: reader.snapshot(page.scope);
		},
		openPage: async (scope, preset) => store.open(scope, preset),
	};
	const sent: Array<{ id: string; comments: ReadonlyArray<ReviewComment> }> = [];
	const part: ReviewPart = {
		store,
		current,
		onSent: (comments, id) => sent.push({ id, comments }),
	};
	let closed = false;
	const close = async () => {
		if (closed) return;
		closed = true;
		await page?.close().catch(() => undefined);
		await host.close().catch(() => undefined);
	};
	let page: ServedPage | undefined;
	const outcome = await openPage({
		root: repo.root,
		config,
		mount: host.mount,
		session: "web-e2e-code-real",
		git: createLocalGitStatus(repo.root),
		diff: createLocalGitDiff(repo.root),
		review: { read: () => part, ready: async () => part },
	});
	if (outcome.kind !== "served") {
		await host.close();
		throw new Error(outcome.reason);
	}
	page = outcome.page;
	harness().register(close);
	const served = page;
	return {
		page: served,
		origin: served.origin,
		url: `${served.origin}/code/browse/`,
		store,
		sent,
		review: () => store.current(),
		openReview(scope, preset) {
			store.open(scope, preset);
		},
		close,
	};
}

/** One tab on the real page: browser EventSource and real timers, with console errors captured. */
export interface RealTab {
	page: Page;
	context: BrowserContext;
	errors: string[];
	requestsFailed: string[];
}

export async function openRealTab(
	url: string,
	viewport: { width: number; height: number } = VIEWPORT,
): Promise<RealTab> {
	const context = await harness().browser.newContext({ viewport, reducedMotion: "reduce" });
	const page = await context.newPage();
	const errors: string[] = [];
	const requestsFailed: string[] = [];
	page.on("console", (message) => {
		if (message.type() === "error") errors.push(message.text());
	});
	page.on("pageerror", (error) => errors.push(`pageerror: ${error.message}`));
	page.on("response", (response) => {
		if (response.status() >= 500) requestsFailed.push(`${response.status()} ${response.url()}`);
	});
	harness().register(() => context.close().catch(() => undefined));
	await page.goto(url, { waitUntil: "load" });
	return { page, context, errors, requestsFailed };
}

/** Console errors other than the browser's own log for an HTTP error status a case expected. */
export function unexpectedErrors(tab: RealTab): string[] {
	return tab.errors.filter((line) => !line.startsWith("Failed to load resource"));
}

export { expect } from "./test.ts";
