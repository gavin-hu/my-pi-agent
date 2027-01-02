/**
 * One page server: the workspace snapshot it serves, the mount it binds, and the note it settles.
 *
 * The lifecycle in `./lifecycle.ts` owns the workspace descriptor and when a page runs; this module
 * builds a runtime from that descriptor's workspace reads (store, bus, plans, host), mounts the
 * board server, and settles the note beside the cards. Nothing here takes an `ExtensionContext`,
 * a session identity or a notifier: the page is repository state, and its notices leave through
 * the registry's attached session clients.
 */

import { join } from "node:path";
import type { IdleReason, MountSource } from "@gavin-hu/pi-bytefly/lib/surface/http/mount.ts";
import { CARDS_DIR_NAME } from "../board/path.ts";
import { PAGE_FILE } from "../board/root.ts";
import type { BoardStore } from "../card/door.ts";
import { BOARD_BASE, type PagePointer, settlePointer } from "../card/page-pointer.ts";
import type { BoardSession } from "../card/session.ts";
import { readTeam } from "../session/roster-read.ts";
import { createSnapshot, type Snapshot, stampBus } from "./snapshot.ts";
import { type BoardServer, type BoardServerOptions, createBoardServer } from "../transport/server.ts";
import { BOARD_CLIENT_JS, BOARD_DESK_JS } from "../view/client.ts";
import { renderBoardPage } from "../view/page.ts";
import { BOARD_CSS } from "../view/styles.ts";
import { type BoardPageDeps, IDLE_FIRST_MS, IDLE_STOP_MS } from "./types.ts";

/** The server one runtime serves, as the lifecycle keeps it. */
export interface ServedPage {
	server: BoardServer;
	store: BoardStore;
	token: string;
}

/** What bringing a board runtime up answered. */
export type ServeOutcome =
	| { kind: "served"; page: ServedPage }
	| { kind: "attached"; pointer: PagePointer }
	| { kind: "failed"; reason: string };

/** What one workspace resume or first open gives the server builder. */
export interface ServeBoardPageInput {
	runtime: BoardSession;
	deps: BoardPageDeps;
	store: BoardStore;
	token: string;
	/** The directory the workspace config and port were read from. */
	cwd: string;
	/** The repository bus directory, resolved from the workspace store once. */
	busDir: string;
	/** The plans directory beside the store, resolved once. */
	planDir: string;
	/** This machine's host id when it has one. */
	host?: string;
	/** The serve mount request. */
	mount: MountSource;
	/** True when this runtime resumes a descriptor whose predecessor handed off its own note. */
	resuming: boolean;
	onError: (error: unknown) => void;
	onIdle: (reason: IdleReason) => void;
}

/** Build the workspace snapshot: it reads only files and workspace data, never a session. */
async function snapshotParts(input: {
	runtime: BoardSession;
	deps: BoardPageDeps;
	store: BoardStore;
	busDir: string;
	planDir: string;
	host?: string;
}): Promise<Snapshot> {
	const { runtime, deps, store, busDir, planDir, host } = input;
	// The seat's two functions come off one module resolved here rather than lazily per frame: the
	// seam was `import()`ed once per read, and a page's ticker asks it once a second for its life.
	const seatLease = await deps.defer.seatLease.get();
	const teammate = await deps.defer.teammate.get();
	const snapshot = createSnapshot({
		store,
		now: () => runtime.now(),
		bus: () => readTeam(busDir, host === undefined ? {} : { host }),
		host: () => Promise.resolve(host),
		planDir: () => Promise.resolve(planDir),
		readSeat: seatLease.readSeat,
		seatPlaceOf: seatLease.seatPlaceOf,
		namedRows: async (rows) => teammate.namedRows(rows),
	});
	return snapshot;
}

export async function serveBoardPage(input: ServeBoardPageInput): Promise<ServeOutcome> {
	const { runtime, deps, store, token, cwd, busDir, planDir, host, onError, onIdle } = input;
	const snapshot = await snapshotParts({
		runtime,
		deps,
		store,
		busDir,
		planDir,
		...(host === undefined ? {} : { host }),
	});
	const options: BoardServerOptions = {
		mount: input.mount,
		...(deps.theme === undefined ? {} : { theme: deps.theme }),
		session: deps.session(),
		workspace: store.dir,
		cwd,
		token,
		dirs: [join(store.dir, CARDS_DIR_NAME)],
		stamp: () => stampBus(busDir),
		...(deps.interval === undefined ? {} : { interval: deps.interval }),
		...(deps.timer === undefined ? {} : { timer: deps.timer }),
		onError,
		idleMs: deps.idleMs ?? IDLE_STOP_MS,
		firstIdleMs: deps.firstIdleMs ?? IDLE_FIRST_MS,
		onIdle,
		page: async (view, snapshotView) =>
			renderBoardPage(
				{ view, base: BOARD_BASE, repo: store.name(), root: store.root(), where: store.where() },
				snapshotView,
			),
		script: BOARD_CLIENT_JS,
		css: BOARD_CSS,
		deskScript: BOARD_DESK_JS,
		view: (viewer) => snapshot.view(viewer),
	};
	const started = await createBoardServer(options);
	if (started.kind === "refused") return { kind: "failed", reason: started.reason };
	const server = started.server;
	try {
		const note: PagePointer = { port: server.port, token, startedAt: runtime.now() };
		const outcome = await settlePointer(store.dir, note, deps.probe, undefined, input.resuming);
		if (outcome.kind === "attached") {
			await server.close();
			return { kind: "attached", pointer: outcome.pointer };
		}
		if (outcome.kind !== "written") {
			await server.close();
			const path = join(store.dir, PAGE_FILE);
			const reason =
				outcome.kind === "stale"
					? `${path} names a page on :${outcome.pointer.port}, and nothing answers — remove it to serve this board`
					: outcome.kind === "busy"
						? `${path} kept changing hands — run /board again`
						: `${path} is there and cannot be read — remove it to serve this board`;
			return { kind: "failed", reason };
		}
		return { kind: "served", page: { server, store, token } };
	} catch (error) {
		await server.close();
		return { kind: "failed", reason: error instanceof Error ? error.message : String(error) };
	}
}
