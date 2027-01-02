/**
 * browse — the tree door: the working directory as a page you read, in a browser.
 *
 * Registers the read-only `/browse` command. It starts a `node:http` server
 * bound to 127.0.0.1, rooted at the effective cwd, and opens the default
 * browser at a two-pane tree browser. A page is keyed by its canonical workspace root:
 * a worktree switch opens/adopts the next root's page for this session and leaves the old
 * root's page untouched. Tree pages survive replacement sessions through the workspace
 * registry; `/review` owns a separate session-scoped page and never shares this one's
 * lifetime or review routes.
 *
 * Loaded by ./index.ts, which owns the one enable switch.
 */

import { randomUUID } from "node:crypto";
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
	type CodeWorkspacePage,
	type TreePageDescriptor,
	type TreePageRuntime,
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
	/** Override the git readers a root page binds (tests). */
	readers?: (root: string) => Promise<RootReaders>;
}

interface SessionPage {
	key: string;
	base: string;
	pageRoot: string;
	off: () => void;
	clientOff: () => void;
	chipOff: () => void;
}

/** The session's root as the page serves it, canonicalized. */
function baseOf(ctx: ExtensionContext): string {
	return effectiveRealCwd(ctx.cwd, sessionIdOf(ctx));
}

/**
 * The tree's door: one workspace tree page per canonical root.
 *
 * The descriptor and runtime live in the workspace registry; this door keeps only the current
 * session's follow listener and subscription, both local to the session and dropped at shutdown.
 */
export function browseDoor(pi: ExtensionAPI, deps: FileBrowserDeps = {}): void {
	/** A fresh epoch per extension module instance. */
	const epoch = randomUUID();
	let current: SessionPage | undefined;
	/** Bumped by every follow; an older async follow that lands late sees it lost. */
	let followGeneration = 0;
	/** The session this module serves as. */
	let sessionId = "";
	/** The latest session context, so a later follow or notice never uses an older one. */
	let liveCtx: ExtensionContext | undefined;

	const shared = codeWorkspacePages();
	/** The reason this page may not open when `serve` is disabled, loaded with the door's own seams. */
	const unavailableReason = async (): Promise<string | undefined> =>
		(await import("@gavin-hu/pi-bytefly/lib/surface/http/mount.ts")).serveUnavailableReason();
	const createPage = (options: PageOptions): Promise<PageOutcome> =>
		deps.createServer !== undefined
			? deps.createServer(options)
			: import("../page.ts").then((module) => module.openPage(options));
	const sessionOf = (ctx?: ExtensionContext): string => {
		const id = ctx?.sessionManager.getSessionId();
		return id === undefined || id === "" ? sessionId : id;
	};

	const detachCurrent = (): void => {
		const held = current;
		current = undefined;
		if (held === undefined) return;
		held.off();
		held.clientOff();
		held.chipOff();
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

	/** The address `/browse` hands a reader: the tree's own door, the one the page's switch draws. */
	const doorAddress = (page: Page): string => `${page.origin}${switchHref(BROWSE)}`;

	/** The tree's root, which is the base a file's page hangs off: `/code/view/<path>`. */
	const rootAddress = (page: Page): string => `${page.origin}${viewHref(BROWSE)}/`;

	/** The page a `/browse` opens: a named file's own view, or the tree's door. */
	const pageUrlOf = (page: Page, file: string | undefined): string => {
		if (file === undefined) return doorAddress(page);
		return `${rootAddress(page)}view/${encodePath(file)}`;
	};

	/** Put the page in front of the user, or say why the page is only a URL. */
	const openPage = async (url: string, autoOpen: boolean, ctx: ExtensionContext): Promise<void> => {
		const { openPageFor } = await import("@gavin-hu/pi-bytefly/lib/surface/browser.ts");
		openPageFor(ctx, url, {
			label: "browse",
			autoOpen,
			...(deps.open === undefined ? {} : { open: deps.open }),
			...(deps.launch === undefined ? {} : { launch: deps.launch }),
		});
	};

	/** The page's read-only git readers for one root. */
	const readersFor = async (root: string): Promise<RootReaders> => {
		if (deps.readers !== undefined) return deps.readers(root);
		const { createLocalGitDiff, createLocalGitStatus } = await import("../diff/repo.ts");
		const repo = deps.repo === undefined ? {} : { repo: deps.repo };
		return {
			git: createLocalGitStatus(root, repo),
			diff: createLocalGitDiff(root, repo),
		};
	};

	/** Mount one tree page runtime from its descriptor using this module's implementation. */
	const buildRuntime = async (
		descriptor: TreePageDescriptor,
		session: string,
	): Promise<{ kind: "served"; runtime: TreePageRuntime } | { kind: "refused"; reason: string }> => {
		const { loadConfig } = await import("../config/browse.ts");
		const { requestMount } = await import("@gavin-hu/pi-bytefly/lib/surface/http/mount.ts");
		let runtimeValue: TreePageRuntime | undefined;
		const outcome = await createPage({
			root: descriptor.root,
			cwd: descriptor.cwd,
			config: loadConfig(descriptor.cwd),
			theme: () => pi.getSettings().theme,
			scope: "workspace",
			mount: (spec) => requestMount(pi, spec),
			session,
			...(await readersFor(descriptor.root)),
			onAbandoned: () => {
				const entry = shared.get(descriptor.root);
				if (entry !== undefined && runtimeValue !== undefined && entry.runtime?.value === runtimeValue) {
					void shared.finish(entry, "abandoned");
				}
			},
		});
		if (outcome.kind === "refused") return outcome;
		const page = outcome.page;
		runtimeValue = {
			root: descriptor.root,
			cwd: descriptor.cwd,
			url: doorAddress(page),
			page,
			attach: (session) => page.attach(session),
			close: async () => {
				await page.close();
			},
		};
		return { kind: "served", runtime: runtimeValue };
	};

	/** Finish an entry through the registry's one close path. */
	const finishEntry = async (entry: CodeWorkspacePage, reason: string): Promise<boolean> => {
		const stopped = await shared.finish(entry, reason);
		if (stopped && current?.key === entry.key) detachCurrent();
		return stopped;
	};

	/** Subscribe this session to a live page's end notice. */
	const attachSession = (entry: CodeWorkspacePage, ctx: ExtensionContext): (() => void) => {
		const session = sessionOf(ctx);
		return shared.subscribe(entry, {
			session,
			onEnd: (reason) => {
				if (current?.key !== entry.key) return;
				if (reason === "abandoned") {
					try {
						ctx.ui.notify("browse: stopped — the last page was closed", "info");
					} catch {
						// A replaced session cannot paint.
					}
				}
				detachCurrent();
			},
		});
	};

	/**
	 * Open or adopt the workspace page for one root.
	 *
	 * Existing runtime from this epoch is reused; a runtime from another epoch is handed off so
	 * this module serves the same descriptor/port with its own implementation. No shared page is
	 * ever rerooted: a new root gets its own registry key.
	 */
	const openRoot = async (
		root: string,
		base: string,
		ctx: ExtensionContext,
	): Promise<{ runtime: TreePageRuntime; entry: CodeWorkspacePage; already: boolean } | undefined> => {
		const unavailable = await unavailableReason();
		if (unavailable !== undefined) {
			ctx.ui.notify(`browse: ${unavailable}`, "error");
			return undefined;
		}
		const rootKey = workspaceRoot(root);
		const session = sessionOf(ctx);
		let entry = shared.get(rootKey);
		const existed = entry !== undefined;
		if (entry === undefined) {
			entry = shared.open(rootKey, { root: rootKey, cwd: base });
		}
		if (entry === undefined) entry = shared.get(rootKey);
		if (entry === undefined) {
			ctx.ui.notify(`browse: could not register ${rootKey}`, "error");
			return undefined;
		}
		const already = entry.runtime?.epoch === epoch && entry.runtime !== undefined;
		if (entry.runtime !== undefined && entry.runtime.epoch !== epoch) {
			await shared.handoff(entry, entry.runtime.epoch, "handoff");
		}
		await shared.settled(entry);
		if (entry.runtime === undefined) {
			const built = await buildRuntime(entry.descriptor, session).catch((error: unknown) => ({
				kind: "refused" as const,
				reason: error instanceof Error ? error.message : String(error),
			}));
			if (built.kind === "refused") {
				if (!existed) shared.remove(entry);
				ctx.ui.notify(`browse: ${built.reason}`, "error");
				return undefined;
			}
			const installed = await shared.install(entry, epoch, built.runtime);
			if (!installed) {
				await built.runtime.close("handoff");
				const live = shared.get(rootKey);
				if (live?.runtime === undefined) {
					ctx.ui.notify("browse: the page could not be installed", "error");
					return undefined;
				}
				entry = live;
			} else {
				entry = shared.get(rootKey) ?? entry;
			}
		}
		const runtime = entry.runtime?.value;
		if (runtime === undefined) {
			ctx.ui.notify("browse: the page has no runtime", "error");
			return undefined;
		}
		detachCurrent();
		const chipOff = runtime.attach(session);
		const { WORKTREE_CHANGED } = await import("@gavin-hu/pi-bytefly/lib/host/events.ts");
		const adopted: SessionPage = {
			key: entry.key,
			base,
			pageRoot: runtime.root,
			off: WORKTREE_CHANGED.on(pi, () => follow()),
			clientOff: () => undefined,
			chipOff,
		};
		current = adopted;
		adopted.clientOff = attachSession(entry, ctx);
		return { runtime, entry, already };
	};

	const follow = (): void => {
		const held = current;
		if (held === undefined || liveCtx === undefined) return;
		const nextBase = baseOf(liveCtx);
		if (nextBase === held.base) return;
		void followTo(held, nextBase);
	};

	/** Resolve the next root and open/adopt its own page, without touching the old root. */
	const followTo = async (held: SessionPage, nextBase: string): Promise<void> => {
		const generation = ++followGeneration;
		const inside = isInside(held.base, held.pageRoot);
		const rel = inside ? posixPath(relative(held.base, held.pageRoot)) : "";
		let nextRoot = nextBase;
		if (rel !== "") {
			const candidate = join(nextBase, ...rel.split("/"));
			const info = await stat(candidate).catch(() => undefined);
			if (info?.isDirectory()) nextRoot = candidate;
		}
		const latest = (): boolean => generation === followGeneration && current === held;
		// Yield once so two worktree events in one tick coalesce to the newer root before any page opens.
		await Promise.resolve();
		if (!latest()) return;
		const ctx = liveCtx;
		if (ctx === undefined) return;
		try {
			const opened = await openRoot(nextRoot, nextBase, ctx);
			if (opened === undefined) return;
			if (generation !== followGeneration || liveCtx !== ctx || current?.key !== opened.entry.key) return;
			ctx.ui.notify(`browse: followed to ${opened.runtime.root} at ${doorAddress(opened.runtime.page)}`, "info");
		} catch (error) {
			if (latest()) ctx.ui.notify(`browse: ${error instanceof Error ? error.message : String(error)}`, "error");
		}
	};

	/** Resume every workspace descriptor whose runtime belongs to another module epoch. */
	const resumeShared = async (ctx: ExtensionContext): Promise<void> => {
		const session = sessionOf(ctx);
		if ((await unavailableReason()) !== undefined) return;
		for (const entry of shared.list()) {
			if (entry.runtime?.epoch === epoch) continue;
			if (entry.runtime !== undefined) {
				await shared.handoff(entry, entry.runtime.epoch, "handoff");
			}
			await shared.settled(entry);
			const live = shared.get(entry.key);
			if (live === undefined || live.runtime !== undefined) continue;
			const built = await buildRuntime(live.descriptor, session).catch(() => undefined);
			if (built === undefined || built.kind === "refused") continue;
			const installed = await shared.install(live, epoch, built.runtime);
			if (!installed) await built.runtime.close("handoff");
		}
	};

	const start = async (args: string, ctx: ExtensionContext): Promise<void> => {
		liveCtx = ctx;
		sessionId = sessionOf(ctx);
		const target = args.trim();
		if (target === "status") {
			const key = current?.key ?? workspaceRoot(baseOf(ctx));
			const page = shared.get(key)?.runtime?.value.page;
			ctx.ui.notify(
				page !== undefined ? `browse: ${page.root} at ${doorAddress(page)}` : "browse: not running",
				"info",
			);
			return;
		}
		if (target === "stop") {
			const key = current?.key ?? workspaceRoot(baseOf(ctx));
			const entry = shared.get(key);
			const stopped = entry === undefined ? false : await finishEntry(entry, "stop");
			ctx.ui.notify(stopped ? "browse: stopped" : "browse: not running", "info");
			return;
		}

		const base = baseOf(ctx);
		const resolved = await resolvePage(target, base, ctx);
		if (resolved === undefined) return;
		const opened = await openRoot(resolved.root, base, ctx);
		if (opened === undefined) return;
		const url = pageUrlOf(opened.runtime.page, resolved.file);
		ctx.ui.notify(
			opened.already ? `browse: ${url} (already running)` : `browse: ${opened.runtime.root} at ${url}`,
			"info",
		);
		await openPage(url, resolved.autoOpen, ctx);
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
		sessionId = sessionOf(ctx);
		await resumeShared(ctx);
	});

	pi.on("session_shutdown", (event) => {
		const replacement =
			event.reason === "new" || event.reason === "reload" || event.reason === "resume" || event.reason === "fork";
		if (current !== undefined) detachCurrent();
		liveCtx = undefined;
		if (sessionId !== "") shared.dropSession(sessionId);
		if (replacement) {
			void shared.handoffEpoch(epoch, "handoff").catch(() => {});
			return;
		}
		// The close is bounded and backgrounded; the host gets nothing to await (#1201).
		void shared.finishAll("quit").catch(() => {});
	});
}
