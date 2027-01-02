/**
 * browse — the tree door: the working directory as a page you read, in a browser.
 *
 * Registers the read-only `/browse` command. It starts a `node:http` server
 * bound to 127.0.0.1, rooted at the effective cwd, and opens the default
 * browser at a two-pane tree browser. The page follows the session's root: a
 * `worktree:changed` re-roots it on the tree the session now works in, and the
 * open page reloads onto it. No tool is registered; a tree-only page is a workspace
 * page that survives `/new` and `/reload`, and is closed by `/browse stop`, `quit`,
 * or once its last page has been gone for the idle grace. `/review` owns a separate
 * session-scoped page and never shares this one's lifetime or review routes.
 *
 * Loaded by ./index.ts, which owns the one enable switch.
 */

import { stat } from "node:fs/promises";
import { join, relative } from "node:path";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { encodePath, isInside, posixPath } from "@gavin-hu/pi-bytefly/lib/base/path.ts";
import { effectiveRealCwd } from "@gavin-hu/pi-bytefly/lib/host/worktree.ts";
import { sessionIdOf } from "@gavin-hu/pi-bytefly/lib/host/session-context.ts";
import type { RepoHint } from "@gavin-hu/pi-bytefly/lib/host/git/index.ts";
import type { Launch } from "@gavin-hu/pi-bytefly/lib/surface/browser.ts";
import type { ServeConfig } from "../config/browse.ts";
import { BROWSE, switchHref, viewHref } from "../shell/views.ts";
import type { Page, PageOptions, PageOutcome, PageReaders as RootReaders } from "../page/types.ts";
import {
	codeWorkspacePages,
	subscribeSharedCodePage,
	type CodeWorkspacePage,
	type SharedCodePage,
	workspaceRoot,
} from "../page/workspace.ts";

export interface FileBrowserDeps {
	/** Test seam: skip git readers outside a repository or when a suite says so. */
	repo?: RepoHint;
	/** Open the session's page (tests replace it); the real one is `openPage`. */
	createServer?: (options: PageOptions) => Promise<PageOutcome>;
	/** Record the tab the page asked for, instead of launching one (tests). */
	open?: (url: string) => void;
	/** Drive the launcher to a failure, so a case sees the notice (tests). */
	launch?: Launch;
	/** Override the git readers a re-root rebuilds (tests). */
	readers?: (root: string) => Promise<RootReaders>;
}

interface RunningServer {
	/** The config the page was opened with; a re-root keeps it. */
	config: ServeConfig;
	/** The checkout the session worked in when the page started, realpathed. */
	base: string;
	/** Drops the worktree listener; the subscription lives as long as the page. */
	off: () => void;
	/** The workspace key this session watches; the current implementation is read through it. */
	key: string;
	/** Drops this session's cleanup from the shared entry. */
	sessionOff?: () => void;
}

/** The session's root as the page serves it, canonicalized. */
function baseOf(ctx: ExtensionContext): string {
	return effectiveRealCwd(ctx.cwd, sessionIdOf(ctx));
}

/**
 * The tree's door: one workspace tree page per canonical root, shared by process sessions.
 *
 * The page's server and lifecycle live in the workspace registry; this door only keeps the
 * current session's follow listener and open-tab handle, which are removed when that session ends.
 */
export function browseDoor(pi: ExtensionAPI, deps: FileBrowserDeps = {}): void {
	let running: RunningServer | undefined;
	/** Bumped by every follow; an older async re-root that lands late sees it lost. */
	let followGeneration = 0;
	/** The session this page serves as; the mount lands on its workspace server. */
	let sessionId = "";
	/** The latest session context, so a later follow or notice never uses an older one. */
	let liveCtx: ExtensionContext | undefined;

	const shared = codeWorkspacePages();
	const pageOf = (current: RunningServer): Page | undefined => shared.get(current.key)?.value.page;
	const createPage = (options: PageOptions): Promise<PageOutcome> =>
		deps.createServer !== undefined
			? deps.createServer(options)
			: import("../page.ts").then((module) => module.openPage(options));

	const stop = async (): Promise<boolean> => {
		const current = running;
		if (current === undefined) return false;
		running = undefined;
		current.off();
		current.sessionOff?.();
		const entry = shared.get(current.key);
		if (entry !== undefined) await shared.finish(entry, "stop");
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
	const doorAddress = (page: Page): string => `${page.origin}${switchHref(BROWSE)}`;

	/** The tree's root, which is the base a file's page hangs off: `/code/view/<path>`. */
	const rootAddress = (page: Page): string => `${page.origin}${viewHref(BROWSE)}/`;

	/** The page a `/browse` opens: a named file's own view, or the tree's door. */
	const pageUrlOf = (page: Page, file: string | undefined): string => {
		if (file === undefined) return doorAddress(page);
		return `${rootAddress(page)}view/${encodePath(file)}`;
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

	/** The shared page rooted exactly at `root`; workspace keys are explicit, never fuzzy. */
	const sharedFor = (root: string): CodeWorkspacePage | undefined => shared.get(workspaceRoot(root));

	/** The page's read-only git readers for one root; a re-root rebuilds them. */
	const readersFor = async (root: string): Promise<RootReaders> => {
		if (deps.readers !== undefined) return deps.readers(root);
		const { createLocalGitDiff, createLocalGitStatus } = await import("../diff/repo.ts");
		const repo = deps.repo === undefined ? {} : { repo: deps.repo };
		return {
			git: createLocalGitStatus(root, repo),
			diff: createLocalGitDiff(root, repo),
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
		if (!current || liveCtx === undefined) return;
		const nextBase = baseOf(liveCtx);
		// Nothing moved: an event that repeats the tree already served costs no reads.
		if (nextBase === current.base) return;
		void reRoot(current, nextBase);
	};

	/** The asynchronous half of a follow: resolve the root the page should serve now. */
	const reRoot = async (current: RunningServer, nextBase: string): Promise<void> => {
		const page = pageOf(current);
		if (page === undefined) return;
		const generation = ++followGeneration;
		const inside = isInside(current.base, page.root);
		const rel = inside ? posixPath(relative(current.base, page.root)) : "";
		let nextRoot = nextBase;
		if (rel !== "") {
			const candidate = join(nextBase, ...rel.split("/"));
			const info = await stat(candidate).catch(() => undefined);
			if (info?.isDirectory()) nextRoot = candidate;
		}
		const latest = (): boolean => generation === followGeneration && running === current && pageOf(current) === page;
		if (!latest()) return;
		try {
			const readers = await readersFor(nextRoot);
			if (!latest()) return;
			page.reroot(nextRoot, readers);
		} catch (error) {
			if (latest()) liveCtx?.ui.notify(`browse: ${error instanceof Error ? error.message : String(error)}`, "error");
			return;
		}
		current.base = nextBase;
		const address = doorAddress(page);
		if (!latest()) return;
		liveCtx?.ui.notify(`browse: followed to ${page.root} at ${address}`, "info");
	};

	/** Watch a shared entry from this session, clearing only this session's local handle. */
	const watchEntry = (entry: CodeWorkspacePage, adopted: RunningServer, ctx: ExtensionContext): (() => void) =>
		subscribeSharedCodePage(entry, sessionId, (reason) => {
			if (running !== adopted) return;
			const current = adopted;
			running = undefined;
			current.off();
			current.sessionOff?.();
			liveCtx = undefined;
			if (reason === "abandoned") {
				try {
					ctx.ui.notify("browse: stopped — the last page was closed", "info");
				} catch {
					// A replaced session cannot paint.
				}
			}
		});

	/** Open the page's server; the server, git, HTTP, and browser modules live here. */
	const openServer = async (base: string, resolved: ResolvedPage, ctx: ExtensionContext): Promise<void> => {
		const { root, file, config, autoOpen } = resolved;
		const { requestMount } = await import("@gavin-hu/pi-bytefly/lib/surface/http/mount.ts");
		const { WORKTREE_CHANGED } = await import("@gavin-hu/pi-bytefly/lib/host/events.ts");
		let registered: CodeWorkspacePage | undefined;
		try {
			const outcome = await createPage({
				root,
				cwd: ctx.cwd,
				config,
				scope: "workspace",
				mount: (spec) => requestMount(pi, spec),
				session: sessionId,
				...(await readersFor(root)),
				onAbandoned: () => {
					const entry = registered;
					if (entry !== undefined) void shared.finish(entry, "abandoned");
				},
			});
			if (outcome.kind === "refused") {
				ctx.ui.notify(`browse: ${outcome.reason}`, "error");
				return;
			}
			const server = outcome.page;
			const rootKey = workspaceRoot(server.root);
			const value: SharedCodePage = {
				root: rootKey,
				cwd: base,
				url: doorAddress(server),
				page: server,
				...(server.mount === undefined ? {} : { mount: server.mount }),
				close: async () => {
					await server.close();
				},
			};
			const entry = shared.register(rootKey, value);
			if (entry === undefined) {
				await server.close();
				const existing = shared.get(rootKey);
				if (existing !== undefined) await adoptShared(existing, resolved, base, ctx);
				return;
			}
			registered = entry;
			const adopted: RunningServer = {
				config,
				base,
				off: WORKTREE_CHANGED.on(pi, () => follow()),
				key: entry.key,
			};
			running = adopted;
			adopted.sessionOff = watchEntry(entry, adopted, ctx);
			const url = pageUrlOf(server, file);
			ctx.ui.notify(`browse: ${server.root} at ${url}`, "info");
			await openPage(url, autoOpen, ctx);
		} catch (error) {
			ctx.ui.notify(`browse: ${error instanceof Error ? error.message : String(error)}`, "error");
		}
	};

	/** Adopt a tree page another session left alive, and give this session its own follow listener. */
	const adoptShared = async (
		entry: CodeWorkspacePage,
		resolved: ResolvedPage,
		base: string,
		ctx: ExtensionContext,
	): Promise<void> => {
		const page = entry.value.page;
		if (running?.key === entry.key) {
			const url = pageUrlOf(pageOf(running) ?? page, resolved.file);
			ctx.ui.notify(`browse: ${url} (already running)`, "info");
			await openPage(url, resolved.autoOpen, ctx);
			return;
		}
		if (running !== undefined) await stop();
		const { WORKTREE_CHANGED } = await import("@gavin-hu/pi-bytefly/lib/host/events.ts");
		const adopted: RunningServer = {
			config: resolved.config,
			base,
			off: WORKTREE_CHANGED.on(pi, () => follow()),
			key: entry.key,
		};
		running = adopted;
		adopted.sessionOff = watchEntry(entry, adopted, ctx);
		const url = pageUrlOf(page, resolved.file);
		ctx.ui.notify(`browse: ${url} (already running)`, "info");
		await openPage(url, resolved.autoOpen, ctx);
	};

	/** Rebuild every shared tree page with this module's code over its existing mount. */
	const refreshShared = async (): Promise<void> => {
		const entries = shared.list();
		if (entries.length === 0) return;
		const { loadConfig } = await import("../config/browse.ts");
		for (const entry of entries) {
			const previous = entry.value;
			if (previous.mount === undefined) continue;
			let nextEntry: CodeWorkspacePage | undefined;
			const currentRoot = previous.page.root;
			try {
				const outcome = await createPage({
					root: currentRoot,
					cwd: previous.cwd,
					config: loadConfig(previous.cwd),
					scope: "workspace",
					mountHandle: previous.mount,
					session: sessionId,
					...(await readersFor(currentRoot)),
					onAbandoned: () => {
						const live = nextEntry;
						if (live !== undefined) void shared.finish(live, "abandoned");
					},
				});
				if (outcome.kind === "refused") continue;
				const page = outcome.page;
				const value: SharedCodePage = {
					root: previous.root,
					cwd: previous.cwd,
					url: doorAddress(page),
					page,
					mount: previous.mount,
					close: async () => {
						await page.close();
					},
				};
				nextEntry = shared.replace(entry, value);
				if (nextEntry === undefined) await page.close();
			} catch {
				// A page the new module cannot rebuild keeps serving its old handler; the next
				// session can try again rather than taking an unrelated page down.
			}
		}
	};

	const start = async (args: string, ctx: ExtensionContext): Promise<void> => {
		liveCtx = ctx;
		const target = args.trim();
		if (target === "status") {
			const serving = (running === undefined ? undefined : pageOf(running)) ?? sharedFor(baseOf(ctx))?.value.page;
			ctx.ui.notify(
				serving !== undefined ? `browse: ${serving.root} at ${doorAddress(serving)}` : "browse: not running",
				"info",
			);
			return;
		}
		if (target === "stop") {
			const local = await stop();
			const found = local ? undefined : sharedFor(baseOf(ctx));
			const sharedClosed = found === undefined ? false : await shared.finish(found, "stop");
			ctx.ui.notify(local || sharedClosed ? "browse: stopped" : "browse: not running", "info");
			return;
		}

		const base = baseOf(ctx);
		const resolved = await resolvePage(target, base, ctx);
		if (resolved === undefined) return;
		const { root, file, autoOpen } = resolved;

		const sharedEntry = shared.get(workspaceRoot(root));
		if (sharedEntry !== undefined) {
			await adoptShared(sharedEntry, resolved, base, ctx);
			return;
		}

		// Both sides are canonical already — `baseOf` realpaths the session's root and
		// `browseTarget` the target — so a served page is the same folder as this one.
		const served = running === undefined ? undefined : pageOf(running);
		if (served !== undefined && served.root === root) {
			const url = pageUrlOf(served, file);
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
		liveCtx = ctx;
		sessionId = ctx.sessionManager.getSessionId();
		await refreshShared();
	});

	pi.on("session_shutdown", (event) => {
		if (event.reason === "new" || event.reason === "reload") {
			// A tree page is a workspace view and stays up across a replacement or reload; only this
			// session's local handle and listeners leave with the session.
			if (running === undefined) return;
			running.off();
			running.sessionOff?.();
			running = undefined;
			liveCtx = undefined;
			return;
		}
		// The close is bounded and backgrounded; the host gets nothing to await (#1201).
		void stop().catch(() => {});
	});
}
