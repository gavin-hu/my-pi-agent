/**
 * The loopback servers pages are served on, and the prefixes mounted on them.
 *
 * Two lifetimes share this registry:
 *
 * - A **session** server is keyed by Pi session id, remembers its port, and closes when that
 *   session's shutdown asks it to. Two sessions in this process never land on one socket.
 * - A **workspace** server is keyed by an extension's workspace identity (a board directory, a
 *   workspace root) and shared through {@link ServeState}. It outlives a `/new` or `/reload` in
 *   the same process: the replacement session reaches the same server and its mounts, while a
 *   session's own page still closes with that session.
 *
 * The registry is the only place that knows what is served: it binds on the first mount,
 * remembers the port so a closed page reopens where it was, and closes a server with its last
 * mount. A release is scoped to the exact server generation and mount it was minted for, and a
 * page that mounts while the last release is still closing waits for that close before binding a
 * fresh server on the remembered port.
 *
 * The port is a preference, not a reservation: one process-wide claim table covers both scopes,
 * so whichever server binds a pinned port owns it and a later same-process session falls back to
 * an OS-chosen port instead of failing on it. A workspace server also falls back when its
 * preferred port is taken outside this process. The state is value-only; the process-wide sharing
 * is supplied by the caller (`processSlot` in `index.ts`).
 */

import { lazy } from "@gavin-hu/pi-bytefly/lib/host/lazy.ts";
import type {
	HttpMount,
	MountOutcome,
	MountRequest,
	MountReplaceOptions,
} from "@gavin-hu/pi-bytefly/lib/surface/http/mount.ts";
import type { Mount, ServedMount, ServedServer } from "./serve.ts";

type Scope = "session" | "workspace";

/** One prefix as this registry holds it: the mount, the spec that remounts it, and its lifetime. */
interface Held {
	mount: Mount;
	spec: ServedMount;
}

/** One bound server and the prefixes it carries. */
interface Served {
	server: ServedServer;
	mounts: Map<string, Held>;
	/** The session that opened it, so the port chip can name the session it belonged to. */
	owner: string;
	/** Whether this server belongs to a workspace rather than a session. */
	scope: Scope;
}

/** What is shared across every `serve` extension instance in one process. */
export interface ServeState {
	servers: Map<string, Served>;
	binding: Map<string, Promise<Opened>>;
	closing: Map<string, Promise<void>>;
	remembered: Map<string, number>;
	pinnedBy: string | undefined;
}

/** The process-wide state a `serve` extension instance passes in. */
export function createServeState(): ServeState {
	return {
		servers: new Map(),
		binding: new Map(),
		closing: new Map(),
		remembered: new Map(),
		pinnedBy: undefined,
	};
}

/** What the registry needs besides the request it is answering. */
export interface ServeRegistryDeps {
	/**
	 * The port a target is pinned to, or `0` to pick one.
	 *
	 * `cwd` is present for a workspace mount, whose opener named the directory its config comes
	 * from; a session's cwd is already known to the extension.
	 */
	portFor(target: string, cwd?: string): number;
	/**
	 * The port a target's first bind tries, before the OS-chosen fallback: the project's own
	 * number, so a session that starts again lands on the one a bookmark names.
	 */
	pickPort(target: string, cwd?: string): number | Promise<number>;
	/** Told when a server's port comes up and when it goes away, so a chip can say so. */
	onPort?: (session: string, port: number | undefined) => void;
	/** Shared workspace and session state; absent gives this registry a private state (tests). */
	state?: ServeState;
	/** The serve runtime; loaded on the first bind, so registration never pays for it. */
	loadServe?: () => Promise<typeof import("./serve.ts")>;
}

/** The servers this registry drives. */
export interface ServeRegistry {
	/** Answer one mount request: claims it synchronously, then binds. */
	handle(request: MountRequest): void;
	/** Close one session's socket; workspace servers survive. */
	closeSession(session: string, notify?: (line: string) => void): Promise<void>;
	/** Close every workspace server, for a process that is leaving. */
	closeWorkspaces(notify?: (line: string) => void): Promise<void>;
}

/** A bind that failed, or the server it produced. */
type Opened = { kind: "open"; served: Served } | { kind: "failed"; reason: string };

/** The state key a target's server lives under, kept apart by scope. */
function stateKey(scope: Scope, id: string): string {
	return `${scope}:${id}`;
}

/** Whether a key names a workspace server. */
function isWorkspaceKey(key: string): boolean {
	return key.startsWith("workspace:");
}

/** Release a port claim that belongs to `key`, leaving another owner's claim alone. */
function releaseClaim(state: ServeState, key: string): void {
	if (state.pinnedBy === key) state.pinnedBy = undefined;
}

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
	const state = deps.state ?? createServeState();
	/** The serve runtime: one load, on the first bind, shared by every later one. */
	const runtime = lazy(deps.loadServe ?? (() => import("./serve.ts")));
	/** The teardown seam, loaded with the first close: a socket close is the only thing it runs. */
	const teardown = lazy(() =>
		import("@gavin-hu/pi-bytefly/lib/host/teardown.ts").then((module) => module.createTeardown()),
	);

	/** Bind one target's server: sessions follow the pin, workspace servers fall back. */
	const bind = async (scope: Scope, id: string, owner: string, cwd?: string): Promise<Opened> => {
		const { serveHttp } = await runtime.get();
		const key = stateKey(scope, id);
		const pinned = deps.portFor(id, cwd);
		// One claim table serves both scopes: a workspace server that binds the pinned port owns it
		// for the process just as a session server does, so the next session falls back cleanly.
		const pinFree = pinned > 0 && (state.pinnedBy === undefined || state.pinnedBy === key);
		const usePin = scope === "session" && pinFree;
		const preferred =
			state.remembered.get(key) ?? (scope === "workspace" && pinned > 0 ? pinned : await deps.pickPort(id, cwd));
		const ports = usePin ? [pinned] : preferred > 0 ? [preferred, 0] : [0];
		try {
			const server = await serveHttp({ ports });
			if (usePin || (scope === "workspace" && pinFree && server.port === pinned)) state.pinnedBy = key;
			state.remembered.set(key, server.port);
			const served: Served = { server, mounts: new Map(), owner, scope };
			state.servers.set(key, served);
			deps.onPort?.(owner, server.port);
			return { kind: "open", served };
		} catch (error) {
			return { kind: "failed", reason: refusalReason(error, usePin ? pinned : undefined) };
		}
	};

	/** This target's server, binding it if no page has yet. */
	const open = async (scope: Scope, id: string, owner: string, cwd?: string): Promise<Opened> => {
		const key = stateKey(scope, id);
		for (;;) {
			const pending = state.closing.get(key);
			if (pending !== undefined) {
				await pending.catch(() => {});
				continue;
			}
			const existing = state.servers.get(key);
			if (existing !== undefined) return { kind: "open", served: existing };
			const inflight = state.binding.get(key);
			if (inflight !== undefined) return inflight;
			const started = bind(scope, id, owner, cwd).finally(() => state.binding.delete(key));
			state.binding.set(key, started);
			return started;
		}
	};

	/** Forget a server whose socket has already closed. */
	const closed = (key: string, served: Served): void => {
		if (state.servers.get(key) !== served) return;
		state.servers.delete(key);
		releaseClaim(state, key);
		deps.onPort?.(served.owner, undefined);
	};

	/** Track a close so a mount or shutdown arriving during it waits for it to settle. */
	const trackClosing = (key: string, work: () => Promise<void>): Promise<void> => {
		const done = Promise.resolve()
			.then(work)
			.finally(() => {
				if (state.closing.get(key) === done) state.closing.delete(key);
			});
		state.closing.set(key, done);
		return done;
	};

	/** Wait out every close already in flight for `key`. */
	const waitClosing = async (key: string): Promise<void> => {
		for (;;) {
			const pending = state.closing.get(key);
			if (pending === undefined) return;
			await pending.catch(() => {});
		}
	};

	const release = async (key: string, served: Served, base: string, mounted: Mount): Promise<void> => {
		const held = served.mounts.get(base);
		// A stale or repeated handle cannot touch a later generation's mount, or a mount
		// another page now owns.
		if (held === undefined || held.mount !== mounted) return;
		served.mounts.delete(base);
		if (served.mounts.size > 0) {
			await mounted.release();
			return;
		}
		// The last prefix takes the socket with it: a server with no pages has no port to
		// answer on. The closing entry is set before the detach so a mount triggered by the
		// port being cleared waits for the close instead of landing on a shutting server.
		const done = trackClosing(key, () => mounted.release());
		closed(key, served);
		await done;
	};

	/** Mount `request`'s prefix, or say why its target has none. */
	const mount = async (request: MountRequest): Promise<MountOutcome> => {
		const { spec } = request;
		const scope: Scope = spec.scope ?? "session";
		const id = (scope === "workspace" ? spec.workspace : spec.session)?.trim() ?? "";
		if (id === "") {
			return {
				kind: "refused",
				reason:
					scope === "workspace"
						? "a workspace page must name a workspace — the workspace field is empty"
						: "a page must mount on a named Pi session — the session field is empty",
			};
		}
		const key = stateKey(scope, id);
		const owner = spec.session.trim() === "" ? id : spec.session;
		const opened = await open(scope, id, owner, spec.cwd);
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
			replaceHandler(handler: Parameters<HttpMount["replaceHandler"]>[0], options?: MountReplaceOptions) {
				const held = served.mounts.get(mounted.base);
				if (held === undefined || held.mount !== mounted) return false;
				return mounted.replace(handler, options);
			},
			release: () => release(key, served, mounted.base, mounted),
		};
		return { kind: "mounted", mount: handed };
	};

	const closeOne = async (key: string, notify?: (line: string) => void): Promise<void> => {
		if (state.closing.has(key)) await waitClosing(key);
		const served = state.servers.get(key);
		if (served === undefined) return;
		const done = trackClosing(key, async () => {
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
		closed(key, served);
		served.mounts.clear();
		await done;
	};

	const closeSession = async (session: string, notify?: (line: string) => void): Promise<void> => {
		const key = stateKey("session", session);
		state.remembered.delete(key);
		releaseClaim(state, key);
		// A close already in flight owns the socket until it settles: wait for it rather than
		// closing the same server twice or racing its mount map. With none in flight, stay
		// synchronous up to the socket close so shutdown detaches before the caller resumes.
		await closeOne(key, notify);
	};

	const closeWorkspaces = async (notify?: (line: string) => void): Promise<void> => {
		const keys = [...state.servers.keys()].filter(isWorkspaceKey);
		for (const key of keys) {
			state.remembered.delete(key);
			releaseClaim(state, key);
		}
		await Promise.all(keys.map((key) => closeOne(key, notify)));
	};

	return {
		handle(request) {
			// A payload this extension does not recognise is left unclaimed, so the caller
			// is refused rather than answered with a page nobody serves.
			if (typeof request?.spec?.handler !== "function" || typeof request.respond !== "function") return;
			request.respond(mount(request));
		},
		closeSession,
		closeWorkspaces,
	};
}
