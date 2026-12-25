/**
 * The session's one loopback server, and the prefixes mounted on it.
 *
 * The registry is the only place that knows what a session is serving: it binds on
 * the first mount, remembers the port so a closed page reopens where it was, keys
 * every server by Pi session id so another session in this process never lands on the host's socket,
 * and closes a session's socket with its last mount. A page that goes away takes
 * only its own prefix with it. A release is scoped to the exact server generation and mount it was
 * minted for, and a page that mounts while the last release is still closing waits for that close
 * before binding a fresh server on the remembered port.
 *
 * The port is a preference, not a reservation: a session's first bind tries the port
 * it is pinned to, or the project's own number, and falls back to an OS-chosen one when
 * that port is taken. Pinning is the session's, not a page's: `serve.port` belongs to the
 * first session that binds, so a second session in this process — a session that loads this
 * bridge twice — falls back to an OS-chosen port instead of failing on the host's pin, and a
 * second *process* is told the pin is in use rather than moved off the address a bookmark names.
 *
 * Value-only: every byte of state is in the returned closure.
 */

import { lazy } from "@gavin-hu/pi-bytefly/lib/host/lazy.ts";
import type { HttpMount, MountOutcome, MountRequest } from "@gavin-hu/pi-bytefly/lib/surface/http/index.ts";
import type { Mount, ServedMount, ServedServer } from "./serve.ts";

/** One prefix as this session's server holds it: the mount, and the spec that remounts it. */
interface Held {
	mount: Mount;
	spec: ServedMount;
}

/** One session's served state. */
interface Served {
	server: ServedServer;
	mounts: Map<string, Held>;
}

/** What the registry needs besides the request it is answering. */
export interface ServeRegistryDeps {
	/** The port a session is pinned to, or `0` to pick one. */
	portFor(session: string): number;
	/**
	 * The port a session's first bind tries, before the OS-chosen fallback: the project's
	 * own number, so a session that starts again lands on the one a bookmark names.
	 */
	pickPort(session: string): number | Promise<number>;
	/** Told when a session's port comes up and when it goes away, so a chip can say so. */
	onPort?: (session: string, port: number | undefined) => void;
	/** The serve runtime; loaded on the first bind, so registration never pays for it. */
	loadServe?: () => Promise<typeof import("./serve.ts")>;
}

/** The session's servers, as the extension's bus listener drives them. */
export interface ServeRegistry {
	/** Answer one mount request: claims it synchronously, then binds. */
	handle(request: MountRequest): void;
	/** Close one session's socket. */
	closeSession(session: string, notify?: (line: string) => void): Promise<void>;
}

/** A bind that failed, or the server it produced. */
type Opened = { kind: "open"; served: Served } | { kind: "failed"; reason: string };

/**
 * Why a bind failed, naming the setting when the pinned port was the reason: a bind
 * error's own text says the address, not the key that chose it.
 */
function refusalReason(error: unknown, pinned: number | undefined): string {
	const code = (error as NodeJS.ErrnoException | undefined)?.code;
	if (pinned !== undefined && code === "EADDRINUSE") {
		return `port ${pinned} is in use — change "port" in the bytefly.json serve section, or stop what answers on it`;
	}
	return error instanceof Error ? error.message : String(error);
}

export function createServeRegistry(deps: ServeRegistryDeps): ServeRegistry {
	const sessions = new Map<string, Served>();
	/** Binds in flight, so two pages opening together share one socket. */
	const binding = new Map<string, Promise<Opened>>();
	/** Closes in flight, so a mount arriving during one waits for it to settle. */
	const closing = new Map<string, Promise<void>>();
	/** The port each session last bound, so a page that closed reopens where it was. */
	const remembered = new Map<string, number>();
	/** The session the pinned port belongs to; every later session picks its own. */
	let pinnedBy: string | undefined;
	/** The serve runtime: one load, on the first bind, shared by every later one. */
	const runtime = lazy(deps.loadServe ?? (() => import("./serve.ts")));
	/** The teardown seam, loaded with the first close: a socket close is the only thing it runs. */
	const teardown = lazy(() =>
		import("@gavin-hu/pi-bytefly/lib/host/teardown.ts").then((module) => module.createTeardown()),
	);

	/** Bind `session`'s server on the pin when it is this session's to take. */
	const bind = async (session: string): Promise<Opened> => {
		const { serveHttp } = await runtime.get();
		const pinned = deps.portFor(session);
		const usePin = pinned > 0 && (pinnedBy === undefined || pinnedBy === session);
		const preferred = remembered.get(session) ?? (await deps.pickPort(session));
		try {
			const server = await serveHttp({ ports: usePin ? [pinned] : [preferred, 0] });
			if (usePin) pinnedBy = session;
			remembered.set(session, server.port);
			const served: Served = { server, mounts: new Map() };
			sessions.set(session, served);
			deps.onPort?.(session, server.port);
			return { kind: "open", served };
		} catch (error) {
			return { kind: "failed", reason: refusalReason(error, usePin ? pinned : undefined) };
		}
	};

	/** This session's server, binding it if no page has yet. */
	const open = async (session: string): Promise<Opened> => {
		for (;;) {
			const pending = closing.get(session);
			if (pending !== undefined) {
				await pending.catch(() => {});
				continue;
			}
			const existing = sessions.get(session);
			if (existing !== undefined) return { kind: "open", served: existing };
			const inflight = binding.get(session);
			if (inflight !== undefined) return inflight;
			const started = bind(session).finally(() => binding.delete(session));
			binding.set(session, started);
			return started;
		}
	};

	/** Forget a session's server, which the socket has already closed. */
	const closed = (session: string, served: Served): void => {
		if (sessions.get(session) !== served) return;
		sessions.delete(session);
		deps.onPort?.(session, undefined);
	};

	/** Track a close so a mount or shutdown arriving during it waits for it to settle. */
	const trackClosing = (session: string, work: () => Promise<void>): Promise<void> => {
		const done = Promise.resolve()
			.then(work)
			.finally(() => {
				if (closing.get(session) === done) closing.delete(session);
			});
		closing.set(session, done);
		return done;
	};

	/** Wait out every close already in flight for `session`. */
	const waitClosing = async (session: string): Promise<void> => {
		for (;;) {
			const pending = closing.get(session);
			if (pending === undefined) return;
			await pending.catch(() => {});
		}
	};

	const release = async (session: string, served: Served, base: string, mounted: Mount): Promise<void> => {
		const held = served.mounts.get(base);
		// A stale or repeated handle cannot touch a later generation's mount, or a mount
		// another page now owns.
		if (held === undefined || held.mount !== mounted) return;
		served.mounts.delete(base);
		if (served.mounts.size > 0) {
			await mounted.release();
			return;
		}
		// The last prefix takes the socket with it: a session with no pages has no port to
		// answer on. The closing entry is set before the detach so a mount triggered by the
		// port being cleared waits for the close instead of landing on a shutting server.
		const done = trackClosing(session, () => mounted.release());
		closed(session, served);
		await done;
	};

	/** Mount `request`'s prefix, or say why this session has none. */
	const mount = async (request: MountRequest): Promise<MountOutcome> => {
		const { spec } = request;
		if (spec.session.trim() === "") {
			return { kind: "refused", reason: "a page must mount on a named Pi session — the session field is empty" };
		}
		const opened = await open(spec.session);
		if (opened.kind === "failed") return { kind: "refused", reason: opened.reason };
		const { served } = opened;
		if (served.mounts.has(spec.prefix)) {
			return { kind: "refused", reason: `${spec.prefix} is already served on :${served.server.port}` };
		}
		const mounted = served.server.mount({
			prefix: spec.prefix,
			handler: spec.handler,
			maxBodyBytes: spec.maxBodyBytes,
			idle: spec.idle,
			...(spec.timer === undefined ? {} : { timer: spec.timer }),
			...(spec.retryMs === undefined ? {} : { retryMs: spec.retryMs }),
		});
		if (mounted === undefined) {
			return { kind: "refused", reason: `${spec.prefix} is already served on :${served.server.port}` };
		}
		served.mounts.set(mounted.base, { mount: mounted, spec });
		const handed: HttpMount = {
			base: mounted.base,
			origin: served.server.origin,
			port: served.server.port,
			release: () => release(spec.session, served, mounted.base, mounted),
		};
		return { kind: "mounted", mount: handed };
	};

	const closeSession = async (session: string, notify?: (line: string) => void): Promise<void> => {
		remembered.delete(session);
		if (pinnedBy === session) pinnedBy = undefined;
		// A close already in flight owns the socket until it settles: wait for it rather than
		// closing the same server twice or racing its mount map. With none in flight, stay
		// synchronous up to the socket close so shutdown detaches before the caller resumes.
		if (closing.has(session)) await waitClosing(session);
		const served = sessions.get(session);
		if (served === undefined) return;
		const done = trackClosing(session, async () => {
			await (await teardown.get()).close(
				"serve",
				async () => {
					await served.server.close();
				},
				notify === undefined ? {} : { notify },
			);
		});
		// The record leaves before the socket does: a second close, a page that asks during the
		// wait, and the chip all read state that cannot be half-applied.
		closed(session, served);
		served.mounts.clear();
		await done;
	};

	return {
		handle(request) {
			// A payload this extension does not recognise is left unclaimed, so the caller
			// is refused rather than answered with a page nobody serves.
			if (typeof request?.spec?.handler !== "function" || typeof request.respond !== "function") return;
			request.respond(mount(request));
		},
		closeSession,
	};
}
