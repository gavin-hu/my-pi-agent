/**
 * One page server: the snapshot it serves, the mount it binds, and the note it races for.
 *
 * The lifecycle in `./lifecycle.ts` owns whether a page is running and how it closes; this module
 * builds the server from the session, settles the note beside the cards, and answers whether the
 * caller now serves the page, attached to somebody else's, or failed. The caller passes its close
 * seam so a server this call created is always given back when the note does not land here.
 *
 * Rebuilding over an existing mount uses the same snapshot builder and server options: the fresh
 * session's module supplies the snapshot, viewer and notifier, and `serve` swaps the handler while
 * the port and note stay put.
 */

import { join } from "node:path";
import type { ExtensionContext } from "@earendil-works/pi-coding-agent";
import type { HttpMount } from "@gavin-hu/pi-bytefly/lib/surface/http/mount.ts";
import type { IdleReason } from "@gavin-hu/pi-bytefly/lib/surface/http/mount.ts";
import { CARDS_DIR_NAME } from "../board/path.ts";
import { PAGE_FILE } from "../board/root.ts";
import type { BoardStore } from "../card/door.ts";
import { BOARD_BASE, type PagePointer, settlePointer, urlOf } from "../card/page-pointer.ts";
import type { BoardSession } from "../card/session.ts";
import { readTeam } from "../session/roster-read.ts";
import { createSnapshot, type Snapshot, stampBus } from "./snapshot.ts";
import { type BoardServer, type BoardServerOptions, createBoardServer } from "../transport/server.ts";
import { BOARD_CLIENT_JS, BOARD_DESK_JS } from "../view/client.ts";
import { renderBoardPage } from "../view/page.ts";
import { BOARD_CSS } from "../view/styles.ts";
import { type BoardPageDeps, IDLE_FIRST_MS, IDLE_STOP_MS } from "./types.ts";

/** The server this session serves, as the lifecycle keeps it. */
export interface ServedPage {
	server: BoardServer;
	store: BoardStore;
	token: string;
}

/** What bringing one page up answered. */
export type ServeOutcome =
	| { kind: "served"; page: ServedPage }
	| { kind: "attached"; pointer: PagePointer }
	| { kind: "failed"; reason: string };

/** What the server needs from the page lifecycle around it. */
export interface ServeBoardPageInput {
	runtime: BoardSession;
	deps: BoardPageDeps;
	ctx: ExtensionContext;
	store: BoardStore;
	token: string;
	/** A frame the page cannot build, said once per start. */
	onError: (error: unknown) => void;
	/** A start that threw, as the lifecycle words it. */
	fail: (error: unknown) => { kind: "failed"; reason: string };
	/** Adopt the started page as the running one before the note is settled. */
	onRunning: (page: ServedPage) => void;
	/** Give the started page back when the note does not land here. */
	onClose: () => Promise<boolean>;
	/** The idle grace, answered by the lifecycle. */
	onIdle: (reason: IdleReason) => void;
}

/** What rebuilding a workspace page over its existing mount needs. */
export interface RebindBoardPageInput {
	runtime: BoardSession;
	deps: BoardPageDeps;
	ctx: ExtensionContext;
	store: BoardStore;
	token: string;
	mount: HttpMount;
	onError: (error: unknown) => void;
	onIdle: (reason: IdleReason) => void;
}

interface BoardSnapshotParts {
	snapshot: Snapshot;
	busDir: string;
}

/** Resolve the session-derived reads and build the snapshot this module serves. */
async function snapshotParts(input: {
	runtime: BoardSession;
	deps: BoardPageDeps;
	ctx: ExtensionContext;
	store: BoardStore;
}): Promise<BoardSnapshotParts> {
	const { runtime, deps, ctx, store } = input;
	// The seat's two functions come off one module resolved here rather than lazily per frame: the
	// seam was `import()`ed once per read, and a page's ticker asks it once a second for its life.
	const seatLease = await deps.defer.seatLease.get();
	// Resolve every session-derived read now: the workspace page outlives this session, so
	// its frame builder must not call the replaced `pi` or `ctx` action methods later.
	const who = await runtime.who(ctx, ctx.cwd).catch(() => undefined);
	const self = who?.id ?? (deps.session() || undefined);
	const [busDir, host, planDir, teammate] = await Promise.all([
		runtime.busDir(ctx.cwd),
		runtime.host(),
		runtime.planDir(ctx.cwd),
		deps.defer.teammate.get(),
	]);
	const snapshot = createSnapshot({
		store,
		// The page's current session: refreshed when a replacement adopts the page, so the band
		// and asks follow the session reading rather than the one that first opened it.
		...(self === undefined ? {} : { self }),
		now: () => runtime.now(),
		bus: () => readTeam(busDir, host === undefined ? {} : { host }),
		host: () => Promise.resolve(host),
		planDir: () => Promise.resolve(planDir),
		readSeat: seatLease.readSeat,
		seatPlaceOf: seatLease.seatPlaceOf,
		namedRows: async (rows) => teammate.namedRows(rows),
	});
	return { snapshot, busDir };
}

/** Build the server options shared by a fresh mount and a rebuild over an existing handle. */
async function serverOptions(input: {
	runtime: BoardSession;
	deps: BoardPageDeps;
	ctx: ExtensionContext;
	store: BoardStore;
	token: string;
	onError: (error: unknown) => void;
	onIdle: (reason: IdleReason) => void;
	mount?: BoardServerOptions["mount"];
	mountHandle?: HttpMount;
}): Promise<BoardServerOptions> {
	const { runtime, deps, ctx, store, token, onError, onIdle } = input;
	const { snapshot, busDir } = await snapshotParts({ runtime, deps, ctx, store });
	return {
		...(input.mount === undefined ? {} : { mount: input.mount }),
		...(input.mountHandle === undefined ? {} : { mountHandle: input.mountHandle }),
		session: deps.session(),
		workspace: store.dir,
		cwd: ctx.cwd,
		token,
		// One watched pile: a card is a file here, and the archive, the roster, and the plan
		// stats are the sweep's — the page draws cards, so the cards' directory is the news.
		dirs: [join(store.dir, CARDS_DIR_NAME)],
		// The bus is the frame's other half and no watch announces it, so the tick asks its
		// cheap question: the mailbox walk happens only when a stamp moved.
		stamp: () => stampBus(busDir),
		...(deps.interval === undefined ? {} : { interval: deps.interval }),
		...(deps.timer === undefined ? {} : { timer: deps.timer }),
		onError,
		idleMs: deps.idleMs ?? IDLE_STOP_MS,
		firstIdleMs: deps.firstIdleMs ?? IDLE_FIRST_MS,
		onIdle,
		page: async (view, snapshot) =>
			renderBoardPage(
				{ view, base: BOARD_BASE, repo: store.name(), root: store.root(), where: store.where() },
				snapshot,
			),
		script: BOARD_CLIENT_JS,
		css: BOARD_CSS,
		deskScript: BOARD_DESK_JS,
		view: () => snapshot.view(),
	};
}

export async function serveBoardPage(input: ServeBoardPageInput): Promise<ServeOutcome> {
	const { runtime, deps, ctx, store, token, onError, fail, onRunning, onClose, onIdle } = input;
	try {
		const started = await createBoardServer(
			await serverOptions({
				runtime,
				deps,
				ctx,
				store,
				token,
				onError,
				onIdle,
				mount: deps.mount,
			}),
		);
		if (started.kind === "refused") {
			ctx.ui.notify(`board: the page did not start (${started.reason})`, "error");
			return { kind: "failed", reason: started.reason };
		}
		const server = started.server;
		// The mount exists from here, and `running` is the only handle the three closes take: a
		// throw between the mount and the note — `settlePointer` writes beside the cards — would
		// otherwise leave /board mounted, its port bound and its ticker pushing for the rest of
		// the session, with every later `/board` refused as already served.
		const page: ServedPage = { server, store, token };
		onRunning(page);
		// The note: written last, on the port the server actually bound, and only if no other session
		// got there first: the loser of that race attaches to the page that won rather than serving a
		// second page nobody can find. A note that answers nobody is taken over, so a page that died
		// between its note and its server does not hold the port forever, and a note this build cannot
		// read is named rather than blamed on a session that does not exist.
		const note: PagePointer = { port: server.port, token, startedAt: runtime.now() };
		const outcome = await settlePointer(store.dir, note, deps.probe);
		if (outcome.kind === "attached") {
			// This session serves nothing after all: the close is the one every door uses, and its
			// note clear is a no-op for a note this call never wrote.
			await onClose();
			return { kind: "attached", pointer: outcome.pointer };
		}
		if (outcome.kind === "written" && outcome.took !== undefined) {
			const dead = outcome.took;
			ctx.ui.notify(
				`board: a page on :${dead.port} does not answer — open ${urlOf(dead)} · took its note over`,
				"info",
			);
		}
		if (outcome.kind !== "written") {
			await onClose();
			const path = join(store.dir, PAGE_FILE);
			const reason =
				outcome.kind === "stale"
					? `${path} names a page on :${outcome.pointer.port}, and nothing answers — remove it to serve this board`
					: outcome.kind === "busy"
						? `${path} kept changing hands — run /board again`
						: `${path} is there and cannot be read — remove it to serve this board`;
			ctx.ui.notify(`board: the page did not start (${reason})`, "error");
			return { kind: "failed", reason };
		}
		return { kind: "served", page };
	} catch (error) {
		// Nothing to close when the store or the mount failed; the page itself when the note did,
		// so the prefix is free and the page is nobody's for the next `/board`.
		await onClose();
		return fail(error);
	}
}

/**
 * Rebuild a running board server's implementation over its existing mount.
 *
 * The caller retires the old runtime before asking; this builds the new snapshot from the current
 * session's module and replaces the handler on the same port, token and note.
 */
export async function rebindBoardPage(
	input: RebindBoardPageInput,
): Promise<{ kind: "served"; server: BoardServer } | { kind: "refused"; reason: string }> {
	const { runtime, deps, ctx, store, token, mount, onError, onIdle } = input;
	try {
		const started = await createBoardServer(
			await serverOptions({
				runtime,
				deps,
				ctx,
				store,
				token,
				onError,
				onIdle,
				mountHandle: mount,
			}),
		);
		if (started.kind === "refused") return { kind: "refused", reason: started.reason };
		return { kind: "served", server: started.server };
	} catch (error) {
		return { kind: "refused", reason: error instanceof Error ? error.message : String(error) };
	}
}
