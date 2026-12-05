/**
 * file-browse — view the working directory in a browser.
 *
 * Registers the read-only `/browse` command. It starts a `node:http` server
 * bound to 127.0.0.1, rooted at the effective cwd, and opens the default
 * browser at a two-pane tree browser. The page follows the session's root: a
 * `worktree:changed` re-roots it on the tree the session now works in, and the
 * open page reloads onto it. No tool is registered; the server is closed on
 * `session_shutdown`, by `/browse stop`, and once its last page has been gone
 * for the idle grace — a closed window is not a running server.
 *
 * Load with:  pi --extension ./extensions/file-browse
 */

import { stat } from "node:fs/promises";
import { join } from "node:path";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { effectiveRealCwd, isExtensionEnabled } from "../../lib/kernel/host/env.ts";
import type { Launch } from "../../lib/surface/browser.ts";
import type { Teardown } from "../../lib/kernel/host/teardown.ts";
import type { ServeConfig } from "./config/config.ts";
import type { FileServer, RootReaders } from "./transport/server.ts";

export interface FileBrowserDeps {
	/** Override the server factory (tests). */
	createServer?: typeof import("./transport/server.ts").createFileServer;
	/** Record the tab the page asked for, instead of launching one (tests). */
	open?: (url: string) => void;
	/** Drive the launcher to a failure, so a case sees the notice (tests). */
	launch?: Launch;
}

interface RunningServer {
	server: FileServer;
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

export default function fileBrowser(pi: ExtensionAPI, deps: FileBrowserDeps = {}): void {
	if (!isExtensionEnabled("file-browse")) return;
	let running: RunningServer | undefined;
	/** The close seam, loaded with the first close so a session that never browsed pays nothing. */
	let teardown: Teardown | undefined;
	/** The session this page serves as; the mount lands on its one server. */
	let sessionId = "";

	const stop = async (): Promise<boolean> => {
		const current = running;
		if (!current) return false;
		running = undefined;
		current.off();
		teardown ??= (await import("../../lib/kernel/host/teardown.ts")).createTeardown();
		await teardown.close("file-browse", () => current.server.close(), {
			notify: (line) => current.ctx.ui.notify(line, "warning"),
		});
		return true;
	};

	/**
	 * Give the prefix back once the page that was its only reader has gone: nothing is
	 * left to serve. `/browse` starts it again on the session's port.
	 */
	const stopWhenPageLeft = async (): Promise<void> => {
		const current = running;
		if (!current) return;
		if (await stop()) current.ctx.ui.notify("browse: stopped — the last page was closed", "info");
	};

	type ResolvedPage = { root: string; file?: string; config: ServeConfig; autoOpen: boolean };

	/** What `/browse [path]` asks for, or undefined after telling the user why. */
	const resolvePage = async (target: string, cwd: string, ctx: ExtensionContext): Promise<ResolvedPage | undefined> => {
		const [{ loadConfig }, { loadServeConfig }] = await Promise.all([
			import("./config/config.ts"),
			import("../../lib/kernel/host/serve-config.ts"),
		]);
		const config = loadConfig(cwd);
		// The tab's switch is `serve`'s, read from the directory `serve` reads its port from, so
		// one project document states both and a worktree session goes on reading the checkout's.
		const { autoOpen } = loadServeConfig(ctx.cwd);
		let page: { root: string; file?: string } = { root: cwd };
		if (target) {
			const { HttpError, browseTarget } = await import("./files/paths.ts");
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

	/** The page a `/browse` opens: a named file's own view, or the root's listing. */
	const pageUrlOf = async (url: string, file: string | undefined): Promise<string> => {
		if (file === undefined) return url;
		const { encodePath } = await import("../../lib/kernel/core/path.ts");
		return `${url}view/${encodePath(file)}`;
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
		const [{ openPageInBrowser, urlLauncher }, { isRemoteTurn }] = await Promise.all([
			import("../../lib/surface/browser.ts"),
			import("../../lib/kernel/host/interaction.ts"),
		]);
		const launch = deps.open === undefined ? deps.launch : urlLauncher(deps.open);
		const outcome = openPageInBrowser(url, {
			autoOpen,
			remote: isRemoteTurn(ctx),
			...(launch === undefined ? {} : { launch }),
			onFailure: (reason) => ctx.ui.notify(`browse: could not open the browser (${reason}) — open ${url}`, "warning"),
		});
		if (outcome === "skipped-remote")
			ctx.ui.notify(`browse: the browser needs the local machine — open ${url}`, "info");
	};

	/** The page's read-only git readers for one root; a re-root rebuilds them. */
	const readersFor = async (root: string): Promise<RootReaders> => {
		const { createGitDiff, createGitStatus } = await import("./git/git.ts");
		return {
			git: createGitStatus(pi, root),
			diff: createGitDiff(pi, root),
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
		const { isInside } = await import("../../lib/kernel/core/path.ts");
		const { relativePath } = await import("./files/paths.ts");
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
		current.ctx.ui.notify(`browse: followed to ${current.server.root} at ${current.server.url}`, "info");
	};

	/** Open the page's server; the server, git, HTTP, and browser modules live here. */
	const openServer = async (base: string, resolved: ResolvedPage, ctx: ExtensionContext): Promise<void> => {
		const { root, file, config, autoOpen } = resolved;
		const create = deps.createServer ?? (await import("./transport/server.ts")).createFileServer;
		const { requestMount } = await import("../../lib/surface/http/index.ts");
		const { WORKTREE_CHANGED_CHANNEL } = await import("../../lib/kernel/host/events.ts");
		try {
			const outcome = await create({
				root,
				config,
				mount: (spec) => requestMount(pi, spec),
				session: sessionId,
				...(await readersFor(root)),
				onIdle: () => void stopWhenPageLeft(),
			});
			if (outcome.kind === "refused") {
				ctx.ui.notify(`browse: ${outcome.reason}`, "error");
				return;
			}
			const server = outcome.server;
			// The listener lives exactly as long as the page, so a session with no page
			// open holds no subscription to another extension's channel.
			running = { server, ctx, config, base, off: pi.events.on(WORKTREE_CHANGED_CHANNEL, () => follow()) };
			const url = await pageUrlOf(server.url, file);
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
				running ? `browse: ${running.server.root} at ${running.server.url}` : "browse: not running",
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
		if (running && running.server.root === root) {
			const url = await pageUrlOf(running.server.url, file);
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
}
