/**
 * browse — the tree door: the working directory as a page you read, in a browser.
 *
 * Registers the read-only `/browse` command. It starts a `node:http` server
 * bound to 127.0.0.1, rooted at the effective cwd, and opens the default
 * browser at a two-pane tree browser. The page follows the session's root: a
 * `worktree:changed` re-roots it on the tree the session now works in, and the
 * open page reloads onto it. No tool is registered; the server is closed on
 * `session_shutdown`, by `/browse stop`, and once its last page has been gone
 * for the idle grace — a closed window is not a running server.
 *
 * Loaded by ./index.ts, which owns the one enable switch.
 */

import { stat } from "node:fs/promises";
import { join } from "node:path";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { effectiveRealCwd } from "@gavin-hu/pi-bytefly/lib/host/env.ts";
import type { RepoHint } from "@gavin-hu/pi-bytefly/lib/host/git/index.ts";
import type { Launch } from "@gavin-hu/pi-bytefly/lib/surface/browser.ts";
import type { Teardown } from "@gavin-hu/pi-bytefly/lib/host/teardown.ts";
import type { ServeConfig } from "../config/browse.ts";
import type { PageReaders as RootReaders } from "../page.ts";
import type { Page, PageOptions, PageOutcome, ReviewSeam } from "../page.ts";

export interface FileBrowserDeps {
	/** Test seam: skip git readers outside a repository or when a suite says so. */
	repo?: RepoHint;
	/** Override the server factory (tests). */
	/** Open the session's page (tests replace it); the real one is the holder's `ensure`. */
	createServer?: (options: import("../page.ts").PageOptions) => Promise<import("../page.ts").PageOutcome>;
	/** Record the tab the page asked for, instead of launching one (tests). */
	open?: (url: string) => void;
	/** Drive the launcher to a failure, so a case sees the notice (tests). */
	launch?: Launch;
}

interface RunningServer {
	server: Page;
	/** The context of the command that started it, used to clear the chip later. */
	ctx: ExtensionContext;
	/** The config the page was opened with; a re-root keeps it. */
	config: ServeConfig;
	/** The checkout the session worked in when the page started, realpathed. */
	base: string;
	/** Drops the worktree listener; the subscription lives as long as the page. */
	off: () => void;
}

/** The session's root as the page serves it, canonicalized. */
function baseOf(ctx: ExtensionContext): string {
	return effectiveRealCwd(ctx.cwd);
}

/**
 * The tree's door.
 *
 * `pages` is the session's one page, shared with the diff's door; a door opened on its own — a
 * command in a suite — gets a holder of its own, which is the same guarantee for one session.
 */
export function browseDoor(
	pi: ExtensionAPI,
	deps: FileBrowserDeps = {},
	pages: PageHolder = createPageHolder(),
): PageHolder {
	let running: RunningServer | undefined;
	/** The session this page serves as; the mount lands on its one server. */
	let sessionId = "";

	/** Clear this door's own state on any end of the shared page. */
	pages.onPageEnd((reason) => {
		const current = running;
		if (current === undefined) return;
		running = undefined;
		current.off();
		if (reason === "abandoned") current.ctx.ui.notify("browse: stopped — the last page was closed", "info");
	});

	const stop = async (): Promise<boolean> => {
		const current = running;
		if (current === undefined && pages.current() === undefined) return false;
		await pages.stop("stop", {
			...(current === undefined ? {} : { notify: (line: string) => current.ctx.ui.notify(line, "warning") }),
		});
		return true;
	};

	type ResolvedPage = { root: string; file?: string; config: ServeConfig; autoOpen: boolean };

	/** What `/browse [path]` asks for, or undefined after telling the user why. */
	const resolvePage = async (target: string, cwd: string, ctx: ExtensionContext): Promise<ResolvedPage | undefined> => {
		const [{ loadConfig }, { loadServeConfig }] = await Promise.all([
			import("../config/browse.ts"),
			import("@gavin-hu/pi-bytefly/lib/host/serve-config.ts"),
		]);
		const config = loadConfig(cwd);
		// The tab's switch is `serve`'s, read from the directory `serve` reads its port from, so
		// one project document states both and a worktree session goes on reading the checkout's.
		const { autoOpen } = loadServeConfig(ctx.cwd);
		let page: { root: string; file?: string } = { root: cwd };
		if (target) {
			const { HttpError, browseTarget } = await import("../tree/paths.ts");
			try {
				page = await browseTarget(cwd, target);
			} catch (error) {
				const message = error instanceof HttpError ? error.message : String(error);
				ctx.ui.notify(`browse: ${message}`, "error");
				return undefined;
			}
		}
		return { ...page, config, autoOpen };
	};

	/**
	 * The address `/browse` hands a reader: the tree's own door, the one the page's switch draws.
	 *
	 * Not the page's root: `/code` is the *landing*, which re-applies the view a reader last chose, so
	 * a URL a person pastes could open the other drawing. `Page.url` is the diff's comparison once
	 * one is open — the address `/review` prints — so a door that took it would do the same in
	 * reverse. The page's one literal module is deferred, because registration must not pay for a
	 * command's address.
	 */
	const doorAddress = async (page: Page): Promise<string> => {
		const { BROWSE, switchHref } = await import("../shell/views.ts");
		return `${page.origin}${switchHref(BROWSE)}`;
	};

	/** The tree's root, which is the base a file's page hangs off: `/code/view/<path>`. */
	const rootAddress = async (page: Page): Promise<string> => {
		const { BROWSE, viewHref } = await import("../shell/views.ts");
		return `${page.origin}${viewHref(BROWSE)}/`;
	};

	/** The page a `/browse` opens: a named file's own view, or the tree's door. */
	const pageUrlOf = async (page: Page, file: string | undefined): Promise<string> => {
		if (file === undefined) return await doorAddress(page);
		const { encodePath } = await import("@gavin-hu/pi-bytefly/lib/base/path.ts");
		return `${await rootAddress(page)}view/${encodePath(file)}`;
	};

	/**
	 * Put the page in front of the user, or say why the page is only a URL.
	 *
	 * Every `/browse` opens it, including one that finds the page already served: the
	 * command's job is showing the page, and a URL printed over a running server leaves
	 * the user to paste it. What decides is `serve.autoOpen`, the turn's locality, and
	 * whether the launcher ran — and the last of those is said out loud, because a tab
	 * that never appeared is otherwise indistinguishable from a page nobody opened.
	 */
	const openPage = async (url: string, autoOpen: boolean, ctx: ExtensionContext): Promise<void> => {
		const { openPageFor } = await import("@gavin-hu/pi-bytefly/lib/surface/browser.ts");
		openPageFor(ctx, url, {
			label: "browse",
			autoOpen,
			...(deps.open === undefined ? {} : { open: deps.open }),
			...(deps.launch === undefined ? {} : { launch: deps.launch }),
		});
	};

	/** The page's read-only git readers for one root; a re-root rebuilds them. */
	const readersFor = async (root: string): Promise<RootReaders> => {
		const { createGitDiff, createGitStatus } = await import("../diff/repo.ts");
		const repo = deps.repo === undefined ? {} : { repo: deps.repo };
		return {
			git: createGitStatus(pi, root, repo),
			diff: createGitDiff(pi, root, repo),
		};
	};

	/**
	 * Serve the tree the session now works in, from the page's own URL.
	 *
	 * A worktree switch moves the session's root, and the page follows what a fresh
	 * `/browse` would serve — `resolveEffectiveCwd` is the one rule, so the event and the
	 * command cannot disagree. A page started on a subfolder keeps that subfolder under the
	 * new tree when it is there, and falls back to the new root when it is not. The open
	 * page reloads onto it; the URL, port, and prefix stay the session's.
	 */
	const follow = (): void => {
		const current = running;
		if (!current) return;
		const nextBase = baseOf(current.ctx);
		// Nothing moved: an event that repeats the tree already served costs no reads.
		if (nextBase === current.base) return;
		void reRoot(current, nextBase);
	};

	/** The asynchronous half of a follow: resolve the root the page should serve now. */
	const reRoot = async (current: RunningServer, nextBase: string): Promise<void> => {
		const { isInside } = await import("@gavin-hu/pi-bytefly/lib/base/path.ts");
		const { relativePath } = await import("../tree/paths.ts");
		const inside = isInside(current.base, current.server.root);
		const rel = inside ? relativePath(current.base, current.server.root) : "";
		const candidate = rel ? join(nextBase, ...rel.split("/")) : nextBase;
		const info = await stat(candidate).catch(() => undefined);
		const nextRoot = info?.isDirectory() ? candidate : nextBase;
		try {
			current.server.reroot(nextRoot, await readersFor(nextRoot));
		} catch (error) {
			current.ctx.ui.notify(`browse: ${error instanceof Error ? error.message : String(error)}`, "error");
			return;
		}
		current.base = nextBase;
		current.ctx.ui.notify(`browse: followed to ${current.server.root} at ${await doorAddress(current.server)}`, "info");
	};

	/** Open the page's server; the server, git, HTTP, and browser modules live here. */
	const openServer = async (base: string, resolved: ResolvedPage, ctx: ExtensionContext): Promise<void> => {
		const { root, file, config, autoOpen } = resolved;
		const create = deps.createServer ?? pages.ensure;
		const { requestMount } = await import("@gavin-hu/pi-bytefly/lib/surface/http/index.ts");
		const { WORKTREE_CHANGED_CHANNEL } = await import("@gavin-hu/pi-bytefly/lib/host/events.ts");
		try {
			const outcome = await create({
				root,
				config,
				mount: (spec) => requestMount(pi, spec),
				session: sessionId,
				...(await readersFor(root)),
				// The holder owns the page's one abandonment path, shared with the diff's door.
			});
			if (outcome.kind === "refused") {
				ctx.ui.notify(`browse: ${outcome.reason}`, "error");
				return;
			}
			const server = outcome.page;
			// The listener lives exactly as long as the page, so a session with no page
			// open holds no subscription to another extension's channel.
			running = { server, ctx, config, base, off: pi.events.on(WORKTREE_CHANGED_CHANNEL, () => follow()) };
			const url = await pageUrlOf(server, file);
			ctx.ui.notify(`browse: ${server.root} at ${url}`, "info");
			await openPage(url, autoOpen, ctx);
		} catch (error) {
			ctx.ui.notify(`browse: ${error instanceof Error ? error.message : String(error)}`, "error");
		}
	};

	const start = async (args: string, ctx: ExtensionContext): Promise<void> => {
		const target = args.trim();
		if (target === "status") {
			ctx.ui.notify(
				running ? `browse: ${running.server.root} at ${await doorAddress(running.server)}` : "browse: not running",
				"info",
			);
			return;
		}
		if (target === "stop") {
			ctx.ui.notify((await stop()) ? "browse: stopped" : "browse: not running", "info");
			return;
		}

		const base = baseOf(ctx);
		const resolved = await resolvePage(target, base, ctx);
		if (resolved === undefined) return;
		const { root, file, autoOpen } = resolved;

		// Both sides are canonical already — `baseOf` realpaths the session's root and
		// `browseTarget` the target — so a served page is the same folder as this one.
		const served = running?.server ?? pages.current();
		if (served !== undefined && served.root === root) {
			if (running === undefined) {
				// The diff's door opened the shared page; this door adopts it rather than restarting it.
				await openServer(base, resolved, ctx);
				return;
			}
			const url = await pageUrlOf(served, file);
			ctx.ui.notify(`browse: ${url} (already running)`, "info");
			// The page is already served, so this is an open and not a restart.
			await openPage(url, autoOpen, ctx);
			return;
		}

		await stop();
		await openServer(base, resolved, ctx);
	};

	pi.registerCommand("browse", {
		description: "Browse the working directory in a local browser (read-only): /browse [path | status | stop]",
		getArgumentCompletions: (prefix) => {
			const text = prefix.trimStart();
			if (text.includes(" ")) return null;
			const items = ["status", "stop"].filter((option) => option.startsWith(text));
			return items.length > 0 ? items.map((value) => ({ value, label: value })) : null;
		},
		handler: async (args, ctx) => {
			await start(args, ctx);
		},
	});

	pi.on("session_start", async (_event, ctx) => {
		sessionId = ctx.sessionManager.getSessionId();
	});

	pi.on("session_shutdown", () => {
		// The close is bounded and backgrounded; the host gets nothing to await (#1201).
		void stop().catch(() => {});
	});

	return pages;
}

/** Why the session's shared page ended, as a door's own cleanup sees it. */
export type PageEnd = "release" | "stop" | "abandoned";

/** The close seam's warning line, when a door has a context to show it in. */
export interface PageStopOptions {
	notify?: (line: string) => void;
}

/** A session's page: one at a time, whichever door asked for it first. */
export interface PageHolder {
	/** The page this session is serving, or undefined. */
	current(): Page | undefined;
	/**
	 * The page, opening it when this session has none. Both doors call this, so `/browse` and
	 * `/review` are one page rather than two mounts that would refuse each other; the second
	 * caller's options are ignored but for the diff's state, which is late-bound.
	 */
	ensure(options: PageOptions): Promise<PageOutcome>;
	/**
	 * Install the diff's half. The door that owns it does this at registration, so the seam is
	 * here before any mount can ask, and the options a door passes to {@link PageHolder.ensure}
	 * stop deciding what the address serves.
	 */
	attachReview(seam: ReviewSeam): void;
	/** The seam a page should be opened with, or nothing when no door owns a diff. */
	review(): ReviewSeam | undefined;
	/**
	 * Register a door's cleanup for any end of the shared page. Every door sharing the page
	 * clears its own running handle and subscriptions here, whichever door started or stopped it.
	 */
	onPageEnd(cleanup: (reason: PageEnd) => void | Promise<void>): () => void;
	/** End the session's page without running the stop cleanups (a re-mount between views). */
	release(): Promise<void>;
	/** End the session's page and run every door cleanup: stop, abandonment, or shutdown. */
	stop(reason?: "stop" | "abandoned", options?: PageStopOptions): Promise<void>;
}

/** One holder, made by the entry and handed to both doors. */
export function createPageHolder(): PageHolder {
	let held: Page | undefined;
	let seam: ReviewSeam | undefined;
	let teardown: Teardown | undefined;
	const ends = new Set<(reason: PageEnd) => void | Promise<void>>();

	const teardownOf = async (): Promise<Teardown> =>
		(teardown ??= (await import("@gavin-hu/pi-bytefly/lib/host/teardown.ts")).createTeardown());
	const finish = async (reason: PageEnd, options: PageStopOptions = {}): Promise<void> => {
		const page = held;
		held = undefined;
		if (page !== undefined) {
			if (reason === "release") await page.close();
			else {
				const close = await teardownOf();
				await close.close(
					"codebase",
					() => page.close(),
					options.notify === undefined ? {} : { notify: options.notify },
				);
			}
		}
		for (const cleanup of [...ends]) await cleanup(reason);
	};
	const holder: PageHolder = {
		current: () => held,
		async ensure(options) {
			if (held !== undefined) return { kind: "served", page: held };
			// The page is the whole surface, so it arrives with the first door that needs it; the tree's
			// config comes with it, so no second module of this entry defers the loader.
			const [{ openPage }, { loadConfig }] = await Promise.all([import("../page.ts"), import("../config/browse.ts")]);
			const filled = options.config === undefined ? { ...options, config: loadConfig(options.cwd ?? "") } : options;
			// The holder's seam, not the caller's: whichever door mounted the page, the address it
			// claimed serves both drawings.
			const installed = options.review ?? seam;
			const outcome = await openPage({
				...filled,
				...(installed === undefined ? {} : { review: installed }),
				// One abandonment path for the whole page, not whichever door asked for it first.
				onAbandoned: () => void holder.stop("abandoned"),
				page: holder,
			});
			if (outcome.kind === "served") held = outcome.page;
			return outcome;
		},
		attachReview(installed) {
			seam = installed;
		},
		review: () => seam,
		onPageEnd(cleanup) {
			ends.add(cleanup);
			return () => {
				ends.delete(cleanup);
			};
		},
		release: () => finish("release"),
		stop: (reason = "stop", options) => finish(reason, options),
	};
	return holder;
}
