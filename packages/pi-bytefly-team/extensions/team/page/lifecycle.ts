/**
 * The page's lifecycle: one workspace descriptor per repository board directory, plus the runtime
 * current module epoch serves from it.
 *
 * `/new`, `/reload`, `/resume` and `/fork` replace the session inside the process, not the
 * repository page. They detach this module's runtime synchronously (the registry keeps the
 * descriptor, token and note) and the replacement session resumes it with its own code on the same
 * workspace port. `quit` finishes every workspace page and clears its note; `/board close` and a
 * team withdrawal finish the repository's page.
 *
 * Nothing in a runtime holds an `ExtensionContext`, a session identity or a notifier. Notices go
 * through registry clients that the current session attaches and drops at shutdown.
 */

import type { ExtensionContext } from "@earendil-works/pi-coding-agent";
import { messageOf } from "@gavin-hu/pi-bytefly/lib/base/errors.ts";
import { createTeardown } from "@gavin-hu/pi-bytefly/lib/host/teardown.ts";
import { openPageFor } from "@gavin-hu/pi-bytefly/lib/surface/browser.ts";
import { mintToken } from "@gavin-hu/pi-bytefly/lib/surface/http/index.ts";
import { type IdleReason, serveUnavailableReason } from "@gavin-hu/pi-bytefly/lib/surface/http/mount.ts";
import type { BoardStore } from "../card/door.ts";
import { type PagePointer, clearPointer, urlOf } from "../card/page-pointer.ts";
import type { BoardSession } from "../card/session.ts";
import { createPageAttachment } from "./attach.ts";
import { serveBoardPage } from "./serve.ts";
import {
	type BoardCloseReason,
	type BoardPage,
	type BoardPageDeps,
	type BoardPageStatus,
	IDLE_FIRST_MS,
	IDLE_STOP_MS,
	type PageStart,
	type StaleDrop,
} from "./types.ts";
import type { PageView } from "../view/page.ts";
import { boardWorkspacePages, type BoardPageDescriptor, type BoardRuntime } from "./workspace.ts";

export { IDLE_FIRST_MS, IDLE_STOP_MS };
export type { BoardCloseReason, BoardPage, BoardPageDeps, BoardPageStatus, PageStart, StaleDrop };

const isReplacement = (reason: BoardCloseReason | undefined): boolean =>
	reason === "new" || reason === "reload" || reason === "resume" || reason === "fork";

export function createBoardPage(runtime: BoardSession, deps: BoardPageDeps): BoardPage {
	/** A fresh epoch per extension module instance, so replacement runtime cannot be mistaken for this one. */
	const epoch = mintToken();
	const attachment = createPageAttachment(deps.probe);
	const shared = boardWorkspacePages();
	const storeOf = (ctx: ExtensionContext): Promise<BoardStore> => runtime.store(ctx.cwd);

	const sessionOf = (ctx?: ExtensionContext): string => {
		const id = ctx?.sessionManager.getSessionId();
		return id === undefined || id === "" ? deps.session() : id;
	};

	/** A session's notice sink, safe to call after its context was replaced. */
	const notifierOf = (ctx: ExtensionContext) => {
		return (line: string, tone?: string): void => {
			const painted = tone === "warning" || tone === "error" ? tone : "info";
			try {
				ctx.ui.notify(line, painted);
			} catch {
				// A replaced session cannot paint; the page's close must still finish.
			}
		};
	};

	const subscribe = (ctx: ExtensionContext, entry: ReturnType<typeof shared.get>) => {
		if (entry === undefined) return;
		const session = sessionOf(ctx);
		// A session adopting a live workspace runtime is a viewer on its port chip too.
		entry.runtime?.value.attach(session);
		shared.subscribe(entry, { session, notify: notifierOf(ctx) });
	};

	const viewerOf = async (ctx: ExtensionContext): Promise<string | undefined> => {
		const who = await runtime.who(ctx, ctx.cwd).catch(() => undefined);
		return who?.id ?? (sessionOf(ctx) || undefined);
	};

	const targetUrl = (url: string, view: PageView, viewer: string | undefined): string => {
		const target = new URL(url);
		if (view !== "works") target.searchParams.set("view", view);
		if (viewer !== undefined) target.searchParams.set("viewer", viewer);
		return target.toString();
	};

	/** Put the page in front of the person, or say why the page is only a URL. */
	const openPage = async (ctx: ExtensionContext, url: string, view: PageView): Promise<string> => {
		const { loadServeConfig } = await import("@gavin-hu/pi-bytefly/lib/host/serve-config.ts");
		const { autoOpen } = loadServeConfig(ctx.cwd);
		const viewer = await viewerOf(ctx);
		const target = targetUrl(url, view, viewer);
		openPageFor(ctx, target, {
			label: "board",
			autoOpen,
			...(deps.open === undefined ? {} : { open: deps.open }),
			...(deps.launch === undefined ? {} : { launch: deps.launch }),
		});
		return target;
	};

	/** Build a workspace runtime from its descriptor; the runtime knows no session. */
	const buildRuntime = async (
		descriptor: BoardPageDescriptor,
		options: { resuming: boolean },
	): Promise<
		| { kind: "served"; runtime: BoardRuntime }
		| { kind: "attached"; pointer: PagePointer }
		| { kind: "failed"; reason: string }
	> => {
		const store = await runtime.store(descriptor.cwd);
		if (store.dir !== descriptor.dir) {
			return { kind: "failed", reason: `the board moved from ${descriptor.dir} to ${store.dir}` };
		}
		await store.ensure();
		const [busDir, planDir, host] = await Promise.all([
			runtime.busDir(descriptor.cwd),
			runtime.planDir(descriptor.cwd),
			runtime.host(),
		]);
		let built: BoardRuntime | undefined;
		let blind = false;
		const onError = (error: unknown): void => {
			if (blind) return;
			blind = true;
			const entry = shared.get(descriptor.dir);
			if (entry !== undefined && entry.runtime?.value === built) {
				shared.notify(
					entry,
					`board: the page cannot read the board (${messageOf(error)}) — it will keep trying`,
					"warning",
				);
			}
		};
		const outcome = await serveBoardPage({
			runtime,
			deps,
			store,
			token: descriptor.token,
			cwd: descriptor.cwd,
			busDir,
			planDir,
			...(host === undefined ? {} : { host }),
			mount: deps.mount,
			resuming: options.resuming,
			onError,
			onIdle: (reason) => {
				const entry = shared.get(descriptor.dir);
				if (entry === undefined || built === undefined || entry.runtime?.value !== built) return;
				void stopIdle(entry, reason);
			},
		});
		if (outcome.kind === "attached") return outcome;
		if (outcome.kind === "failed") return outcome;
		const { server, token } = outcome.page;
		const teardown = createTeardown();
		const pageRuntime: BoardRuntime = {
			dir: store.dir,
			port: server.port,
			url: server.url,
			repo: store.name(),
			where: store.where(),
			token,
			attach: (session) => server.attach(session),
			status: async () => ({
				running: true,
				port: server.port,
				url: server.url,
				repo: store.name(),
				where: store.where(),
				watchers: server.watchers(),
			}),
			close: async (reason) => {
				if (reason === "handoff") {
					await server.close();
					return;
				}
				const closing = teardown.close("board", () => server.close());
				await clearPointer(store.dir, token);
				await closing;
			},
		};
		built = pageRuntime;
		return { kind: "served", runtime: pageRuntime };
	};

	const stopIdle = async (entry: NonNullable<ReturnType<typeof shared.get>>, reason: IdleReason): Promise<void> => {
		shared.notify(
			entry,
			reason === "first"
				? "board: stopped — no tab ever opened; /board starts it again"
				: "board: stopped — the last page was closed",
			"info",
		);
		await shared.finish(entry, "abandoned");
		await clearPointer(entry.descriptor.dir, entry.descriptor.token);
	};

	const statusOf = async (ctx?: ExtensionContext): Promise<BoardPageStatus> => {
		if (ctx !== undefined) {
			try {
				const store = await storeOf(ctx);
				const entry = shared.get(store.dir);
				if (entry?.runtime !== undefined) return await entry.runtime.value.status();
				if (entry !== undefined) return { running: false };
				return await attachment.status(store);
			} catch {
				// No readable store means no workspace page to report; a watch left from another
				// process still answers below.
			}
		}
		return attachment.status();
	};

	const stop = async (ctx?: ExtensionContext): Promise<boolean> => {
		if (ctx === undefined) return false;
		try {
			const store = await storeOf(ctx);
			const entry = shared.get(store.dir);
			if (entry === undefined) return false;
			const stopped = await shared.finish(entry, "stop");
			await clearPointer(entry.descriptor.dir, entry.descriptor.token);
			return stopped;
		} catch {
			return false;
		}
	};

	const start = async (ctx: ExtensionContext, view: PageView = "works") => {
		const failed = (reason: string): PageStart => {
			notifierOf(ctx)(`board: the page did not start (${reason})`, "error");
			return { kind: "failed", reason };
		};
		const unavailable = serveUnavailableReason();
		if (unavailable !== undefined) return failed(unavailable);
		let store: BoardStore;
		try {
			store = await storeOf(ctx);
			await store.ensure();
		} catch (error) {
			return failed(messageOf(error));
		}
		const dir = store.dir;
		let entry = shared.get(dir);
		const existed = entry !== undefined;
		if (entry === undefined) {
			entry = shared.open(dir, {
				dir,
				cwd: ctx.cwd,
				token: mintToken(),
				startedAt: runtime.now(),
			});
		}
		if (entry === undefined) {
			entry = shared.get(dir);
			if (entry === undefined) return failed("the workspace page could not be registered");
		}
		if (entry.runtime !== undefined && entry.runtime.epoch !== epoch) {
			await shared.handoff(entry, entry.runtime.epoch, "handoff");
		}
		await shared.settled(entry);
		if (entry.runtime === undefined) {
			const built = await buildRuntime(entry.descriptor, { resuming: existed }).catch((error: unknown) => ({
				kind: "failed" as const,
				reason: messageOf(error),
			}));
			if (built.kind === "attached") {
				shared.remove(entry);
				const target = await openPage(ctx, urlOf(built.pointer), view);
				const attached = attachment.attach(built.pointer, store, () => undefined);
				return { ...attached, url: target } satisfies PageStart;
			}
			if (built.kind === "failed") {
				if (!existed) shared.remove(entry);
				return failed(built.reason);
			}
			const installed = await shared.install(entry, epoch, built.runtime);
			if (!installed) {
				await built.runtime.close("handoff");
				const live = shared.get(dir);
				if (live?.runtime !== undefined) {
					subscribe(ctx, live);
					const url = await openPage(ctx, live.runtime.value.url, view);
					return {
						kind: "attached",
						port: live.runtime.value.port,
						url,
						repo: live.runtime.value.repo,
						where: live.runtime.value.where,
					} satisfies PageStart;
				}
				return failed("the workspace page could not be installed");
			}
			entry = shared.get(dir) ?? entry;
		}
		subscribe(ctx, entry);
		const current = entry.runtime?.value;
		if (current === undefined) return failed("the workspace page has no runtime");
		const url = await openPage(ctx, current.url, view);
		return {
			kind: existed ? "attached" : "served",
			port: current.port,
			url,
			repo: current.repo,
			where: current.where,
		} satisfies PageStart;
	};

	/** Resume every workspace descriptor whose runtime belongs to another module epoch. */
	const resume = async (ctx: ExtensionContext): Promise<void> => {
		if (sessionOf(ctx) === "" || serveUnavailableReason() !== undefined) return;
		for (const entry of shared.list()) {
			if (entry.runtime?.epoch === epoch) continue;
			if (entry.runtime !== undefined) {
				await shared.handoff(entry, entry.runtime.epoch, "handoff");
			}
			await shared.settled(entry);
			const live = shared.get(entry.key);
			if (live === undefined || live.runtime !== undefined) continue;
			const built = await buildRuntime(live.descriptor, { resuming: true }).catch((error: unknown) => ({
				kind: "failed" as const,
				reason: messageOf(error),
			}));
			if (built.kind === "attached") {
				shared.remove(live);
				continue;
			}
			if (built.kind === "failed") continue;
			const installed = await shared.install(live, epoch, built.runtime);
			if (!installed) await built.runtime.close("handoff");
		}
	};

	const dropStale = async (ctx: ExtensionContext): Promise<StaleDrop> =>
		attachment.dropStale(ctx, async (from) => (await storeOf(from)).dir);

	return {
		start,
		resume,
		stop,
		status: statusOf,
		dropStale,
		closeAll: async (ctx?: ExtensionContext, reason?: BoardCloseReason) => {
			const session = sessionOf(ctx);
			if (session !== "") shared.dropSession(session);
			if (isReplacement(reason)) {
				await shared.handoffEpoch(epoch, "handoff");
				return;
			}
			if (reason === "withdraw") {
				if (ctx !== undefined) await stop(ctx);
				else await shared.finishAll("withdraw");
				return;
			}
			const entries = shared.list();
			await shared.finishAll(reason ?? "quit");
			for (const entry of entries) {
				await clearPointer(entry.descriptor.dir, entry.descriptor.token);
			}
		},
	};
}
