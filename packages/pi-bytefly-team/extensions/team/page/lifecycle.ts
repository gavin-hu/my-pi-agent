/**
 * The page's lifecycle: one workspace page per repository board directory, started by
 * `/board open`, shared across Pi session instances in this process, and given back by
 * `/board close`, team withdrawal, the idle grace once the last tab has been gone for a minute,
 * or a process that is quitting.
 *
 * A `/new`, `/reload`, `/resume`, or `/fork` replaces the transcript inside the process, not the
 * repository's board view: the page stays up, its note and port stay beside the cards, and the
 * new module rebuilds its snapshot, viewer identity and notifier over the same mount through
 * `page/serve.ts`. A quit or an explicit withdrawal closes the repository page through the
 * latest session context.
 *
 * Only the lifecycle lives here — the state machine, the prefix it holds, the note that
 * names it, and the three closes. The session's port belongs to `page/serve.ts`, the page
 * watched elsewhere belongs to `page/attach.ts`, and the public shapes live in
 * `page/types.ts`. What the page *reads* is `snapshot.ts`, and it writes nothing: how a
 * request reaches the snapshot is `transport/`, the router knows nothing of the page's markup,
 * and this is still the one place they meet.
 *
 * All state lives in this closure or the process-wide workspace slot, not at module scope:
 * Pi loads each extension with an isolated module cache, so a module variable would be one
 * copy per extension.
 */

import type { ExtensionContext } from "@earendil-works/pi-coding-agent";
import { messageOf } from "@gavin-hu/pi-bytefly/lib/base/errors.ts";
import { createTeardown } from "@gavin-hu/pi-bytefly/lib/host/teardown.ts";
import { openPageFor } from "@gavin-hu/pi-bytefly/lib/surface/browser.ts";
import { mintToken } from "@gavin-hu/pi-bytefly/lib/surface/http/index.ts";
import type { IdleReason } from "@gavin-hu/pi-bytefly/lib/surface/http/mount.ts";
import type { BoardStore } from "../card/door.ts";
import { type PagePointer, clearPointer } from "../card/page-pointer.ts";
import type { BoardSession } from "../card/session.ts";
import { createPageAttachment } from "./attach.ts";
import { rebindBoardPage, type ServedPage, serveBoardPage } from "./serve.ts";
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
import { type SharedBoardPage, boardWorkspacePages } from "./workspace.ts";

export { IDLE_FIRST_MS, IDLE_STOP_MS };
export type { BoardCloseReason, BoardPage, BoardPageDeps, BoardPageStatus, PageStart, StaleDrop };

export function createBoardPage(runtime: BoardSession, deps: BoardPageDeps): BoardPage {
	let running: ServedPage | undefined;
	/** The close seam: a socket stops behind the deadline, and the note leaves either way. */
	const teardown = createTeardown();
	const attachment = createPageAttachment(deps.probe);
	const shared = boardWorkspacePages();
	const storeOf = async (ctx: ExtensionContext): Promise<BoardStore> => runtime.store(ctx.cwd);

	/** A session's notice sink, safe to call after its context was replaced. */
	const notifierOf = (ctx: ExtensionContext) => {
		return (line: string, tone: "info" | "warning" | "error" = "info"): void => {
			try {
				ctx.ui.notify(line, tone);
			} catch {
				// A replaced session cannot paint; the page's close must still finish.
			}
		};
	};

	/** Close one page server and take its note with it; the registry removes the shared entry. */
	const closePage = async (page: ServedPage): Promise<boolean> => {
		if (running === page) running = undefined;
		const { server, store, token } = page;
		// The note leaves first: a socket that misses its deadline must not keep every open tab
		// reconnecting to a session that has ended.
		const closing = teardown.close("board", () => server.close());
		await clearPointer(store.dir, token);
		await closing;
		// Nothing about the seat moves here: the page is a view, so the one place a page closes —
		// `stop`, the idle grace and shutdown — is not a place a grant can change (#1065).
		return true;
	};

	/**
	 * Close the page this session serves, and take its note with it.
	 *
	 * One close for both callers: `/board close` has a context and clears the status line, and
	 * a clean `session_shutdown` has none. The note must leave either way — a note nobody
	 * answers makes every open tab reconnect forever and costs the next `/board` a probe
	 * and a takeover before it serves.
	 */
	const closeRunning = async (): Promise<boolean> => {
		const page = running;
		if (page === undefined) return false;
		const entry = shared.get(page.store.dir);
		if (entry !== undefined && entry.value.url === page.server.url) {
			return await shared.finish(entry, "stop");
		}
		return await closePage(page);
	};

	const statusOf = async (ctx?: ExtensionContext): Promise<BoardPageStatus> => {
		if (running !== undefined) {
			return {
				running: true,
				port: running.server.port,
				url: running.server.url,
				repo: running.store.name(),
				where: running.store.where(),
				watchers: running.server.watchers(),
			};
		}
		if (ctx !== undefined) {
			try {
				const store = await storeOf(ctx);
				const entry = shared.get(store.dir)?.value;
				if (entry !== undefined) return await entry.status();
				return await attachment.status(store);
			} catch {
				// No readable store means no workspace page to report; a watch left from another
				// process still answers below.
			}
		}
		return attachment.status();
	};

	const stop = async (ctx?: ExtensionContext): Promise<boolean> => {
		if (ctx !== undefined) {
			try {
				const store = await storeOf(ctx);
				const entry = shared.get(store.dir);
				if (entry !== undefined) {
					entry.value.notify = notifierOf(ctx);
					return await shared.finish(entry, "stop");
				}
			} catch {
				// Fall back to the page this closure owns, if any.
			}
		}
		return closeRunning();
	};

	const start = async (ctx: ExtensionContext, view: PageView = "works") => {
		// The tab's switch is `serve`'s and is read once per start, from the directory `serve`
		// reads its port from — so a project document states both, and a worktree session keeps
		// reading the checkout's. Loaded here rather than at registration: a session that never
		// summons the page pays nothing for it.
		const { loadServeConfig } = await import("@gavin-hu/pi-bytefly/lib/host/serve-config.ts");
		const { autoOpen } = loadServeConfig(ctx.cwd);
		/**
		 * Put the page in front of the person, or say why the page is only a URL.
		 *
		 * The address is on the command's own line either way; this adds the one fact that line
		 * cannot carry — that the tab did not come, and why.
		 */
		const openPage = (url: string): void => {
			// The view is the page's own query, so the address is rewritten before the opener sees it —
			// both notices then name the address that would have opened.
			const target = view === "works" ? url : `${url}&view=${view}`;
			openPageFor(ctx, target, {
				label: "board",
				autoOpen,
				...(deps.open === undefined ? {} : { open: deps.open }),
				...(deps.launch === undefined ? {} : { launch: deps.launch }),
			});
		};
		// `/board` is how the page is summoned, and a page whose tab was closed is one
		// command away from being shown again — the same answer a viewer's `/board` gives.
		if (running !== undefined) {
			const entry = shared.get(running.store.dir)?.value;
			if (entry !== undefined) entry.notify = notifierOf(ctx);
			openPage(running.server.url);
			return describe(running);
		}
		/** One refusal for every way a start can fail, named by what failed. */
		const failed = (error: unknown): { kind: "failed"; reason: string } => {
			const reason = error instanceof Error ? error.message : String(error);
			notifierOf(ctx)(`board: the page did not start (${reason})`, "error");
			return { kind: "failed", reason };
		};
		// The board's own directory, then the page: both can fail on a path that exists and
		// cannot be written, and a start that fails must leave no listener behind.
		let store: BoardStore;
		try {
			store = await storeOf(ctx);
			await store.ensure();
		} catch (error) {
			return failed(error);
		}
		// A page already serving this repository in this process is the workspace's, not a
		// past session's: a replacement session opens its URL and shares its lifetime.
		const sharedEntry = shared.get(store.dir)?.value;
		if (sharedEntry !== undefined) {
			sharedEntry.notify = notifierOf(ctx);
			openPage(sharedEntry.url);
			return {
				kind: "attached",
				port: sharedEntry.port,
				url: sharedEntry.url,
				repo: sharedEntry.repo,
				where: sharedEntry.where,
			} satisfies PageStart;
		}
		// The page is a view: it names no session and grants nothing, so a page outlives whichever
		// session serves it and a closed tab costs no role. The seat is a lease `/lead take` writes, and the
		// page reads it with the cards rather than wearing it.
		/** Watch the page another session serves: its note is the URL. */
		const attach = (pointer: PagePointer): PageStart => attachment.attach(pointer, store, openPage);
		try {
			const existing = await attachment.existing(store);
			if (existing !== undefined) return attach(existing);
			// Minted here rather than by the server: the note this session leaves has to carry it,
			// and that is what a second session reads to attach instead of serving its own page.
			const token = mintToken();
			/** Whether this page has already said it cannot read the board. */
			let blind = false;
			const notify = notifierOf(ctx);
			// A frame the page cannot build is a dropped frame, not a crash: the ticker asks again
			// in a second. Said once, because a failure that persists would otherwise become one
			// notice per tick — and unsaid, a page that stopped following the board looks frozen.
			const warnBlind = (error: unknown): void => {
				if (blind) return;
				blind = true;
				notify(`board: the page cannot read the board (${messageOf(error)}) — it will keep trying`, "warning");
			};
			const outcome = await serveBoardPage({
				runtime,
				deps,
				ctx,
				store,
				token,
				onError: warnBlind,
				fail: failed,
				onRunning: (page) => {
					running = page;
					const entry: SharedBoardPage = {
						dir: store.dir,
						port: page.server.port,
						url: page.server.url,
						repo: store.name(),
						where: store.where(),
						token,
						mount: page.server.mount,
						server: page.server,
						watchers: () => page.server.watchers(),
						close: () => closePage(page),
						status: statusOf,
						notify,
					};
					shared.register(store.dir, entry);
				},
				onClose: closeRunning,
				onIdle: (reason) => void stopIdle(reason),
			});
			if (outcome.kind === "attached") return attach(outcome.pointer);
			if (outcome.kind === "failed") return outcome;
			openPage(outcome.page.server.url);
			return describe(outcome.page);
		} catch (error) {
			// Nothing to close when the store or the mount failed; the page itself when the note did,
			// so the prefix is free and the page is nobody's for the next `/board`.
			await closeRunning();
			return failed(error);
		}
	};

	/** The idle grace closes the page and says which grace it was, once. */
	const stopIdle = async (reason: IdleReason): Promise<void> => {
		const storeDir = running?.store.dir;
		const notify = storeDir === undefined ? undefined : shared.get(storeDir)?.value.notify;
		if (!(await stop())) return;
		notify?.(
			reason === "first"
				? "board: stopped — no tab ever opened; /board starts it again"
				: "board: stopped — the last page was closed",
			"info",
		);
	};

	/**
	 * Rebuild a shared board page with this session's module and identity, keeping its port and note.
	 *
	 * A replacement session or reload starts a new module instance; the old runtime is retired and
	 * its handler swapped on the same mount, so no stale context or closure stays behind the page.
	 */
	const refresh = async (ctx: ExtensionContext): Promise<void> => {
		let store: BoardStore;
		let entry: ReturnType<typeof shared.get>;
		try {
			store = await storeOf(ctx);
			entry = shared.get(store.dir);
			if (entry === undefined) return;
			await store.ensure();
		} catch {
			return;
		}
		if (entry === undefined) return;
		const previous = entry.value;
		const notify = notifierOf(ctx);
		let blind = false;
		const warnBlind = (error: unknown): void => {
			if (blind) return;
			blind = true;
			notify(`board: the page cannot read the board (${messageOf(error)}) — it will keep trying`, "warning");
		};
		previous.server.retire();
		const outcome = await rebindBoardPage({
			runtime,
			deps,
			ctx,
			store,
			token: previous.token,
			mount: previous.mount,
			onError: warnBlind,
			onIdle: (reason) => void stopIdle(reason),
		});
		if (outcome.kind === "refused") {
			await previous.close().catch(() => undefined);
			shared.remove(entry);
			notify(`board: the page could not be refreshed (${outcome.reason})`, "warning");
			return;
		}
		const page: ServedPage = { server: outcome.server, store, token: previous.token };
		running = page;
		const value: SharedBoardPage = {
			dir: store.dir,
			port: page.server.port,
			url: page.server.url,
			repo: store.name(),
			where: store.where(),
			token: previous.token,
			mount: previous.mount,
			server: page.server,
			watchers: () => page.server.watchers(),
			close: () => closePage(page),
			status: statusOf,
			notify,
		};
		shared.replace(entry, value);
	};

	const describe = (state: ServedPage): PageStart => ({
		kind: "served",
		port: state.server.port,
		url: state.server.url,
		repo: state.store.name(),
		where: state.store.where(),
	});

	/**
	 * What the page's `status` answers, wherever the page is: served here, watched, watched and
	 * dead, or absent.
	 *
	 * A watched page is probed, because the note saying it exists is not the same thing as
	 * it answering: after the lead's session ends, its note stays and the reader would
	 * otherwise be told about a port nobody holds.
	 */
	const status = async (ctx?: ExtensionContext): Promise<BoardPageStatus> => statusOf(ctx);

	/**
	 * Drop the note of a page that has stopped answering.
	 *
	 * Only a note this session watched, and only while it answers nobody: a page that came
	 * back between the status line and this call keeps its note, and `clearPointer`'s token
	 * check makes that true even if a new page wrote one in between. Either way this session
	 * stops watching what it was: a note already removed by its owner, or replaced by a newer
	 * one, is not one this session can clear, and holding the reference to it is what kept
	 * the status call calling a gone note stale and `/board close` calling its page alive.
	 */
	const dropStale = async (ctx: ExtensionContext): Promise<StaleDrop> =>
		attachment.dropStale(ctx, async (from) => (await storeOf(from)).dir);

	return {
		start,
		refresh,
		stop,
		status,
		dropStale,
		closeAll: async (ctx?: ExtensionContext, reason?: BoardCloseReason) => {
			// A replacement transcript or a reloaded extension is not the repository page ending.
			if (reason === "new" || reason === "reload" || reason === "resume" || reason === "fork") return;
			// Quit and withdraw close this repository's page even when another session opened it.
			if (ctx !== undefined) {
				await stop(ctx);
				return;
			}
			await closeRunning();
		},
	};
}
