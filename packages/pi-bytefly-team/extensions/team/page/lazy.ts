/**
 * The board's page, loaded when `/board` first needs it.
 *
 * The page module owns the HTTP surface, the snapshots, and the view; none of it
 * is needed to register the command or the tool. The factory therefore returns a
 * proxy over `lib/lazy`: every command path loads the real page once, and
 * `closeAll` on shutdown only closes a page that was already opened, so a
 * session that never touched the board imports none of it.
 *
 * The loader is a seam: a test drives the proxy without a socket. Every member is a line of the
 * spec (`lazySeam`), so a member the page grows is a spec that cannot compile until it is answered.
 */

import type { BoardSession } from "../card/session.ts";
import { lazy, lazySeam } from "@gavin-hu/pi-bytefly/lib/host/lazy.ts";
import type { BoardPage, BoardPageDeps } from "./lifecycle.ts";

/** The page module, as the proxy loads it. */
export type BoardPageModule = typeof import("./lifecycle.ts");

/** How the proxy reaches the page module; production uses the dynamic import. */
export type BoardPageLoader = () => Promise<BoardPageModule>;

export function createLazyBoardPage(
	session: BoardSession,
	deps: BoardPageDeps,
	load: BoardPageLoader = () => import("./lifecycle.ts"),
): BoardPage {
	const page = lazy(async () => (await load()).createBoardPage(session, deps));
	return lazySeam(page, {
		start: (p) => async (ctx, view) => (await p.get()).start(ctx, view),
		refresh: (p) => async (ctx) => (await p.get()).refresh(ctx),
		stop: (p) => async (ctx) => (await p.get()).stop(ctx),
		status: (p) => async (ctx) => (await p.get()).status(ctx),
		dropStale: (p) => async (ctx) => (await p.get()).dropStale(ctx),
		// Shutdown must not start a load: a page that never opened has nothing to close.
		closeAll: (p) => async (ctx, reason) => {
			await p.peek()?.closeAll(ctx, reason);
		},
	});
}
