/**
 * The contract a page and the server it mounts on agree on: the request a mount is
 * handed, the reply it answers with, and the idle policy it may ask for.
 *
 * `serve` owns the socket, so a page cannot bind: it *mounts* a prefix and is handed
 * back where it answers. A session-scoped mount lands on the session's server; a
 * workspace-scoped mount lands on a workspace-keyed server whose remembered port survives
 * `new` and `reload`, while the page runtime handoff releases the old mount and rebinds the
 * same port instead of keeping an old module's handler alive. Pi loads every extension with
 * an isolated module cache and forbids one extension importing another, so the request
 * travels on `pi.events` as an in-process request/response, on the handshake in
 * `lib/bus-request.ts`.
 *
 * The handshake is claimed, not awaited: a mount binds, and `server.listen` cannot
 * answer synchronously, so `respond` takes the *pending* outcome and only a request
 * no listener claimed settles as "no server". That distinction is the difference
 * between a page that starts and a page that is told the extension is missing.
 *
 * Value-only, as `lib/` must be: the state is the caller's bus and its closures.
 */

import type { IncomingHttpHeaders } from "node:http";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import type { BusAnswer } from "../../host/bus-request.ts";
import { accepted, defineChannel, isRecord, refused } from "../../host/channel.ts";
import { isExtensionEnabled } from "../../host/environment.ts";
import { messageOf } from "../../base/errors.ts";
import type { ArmTimer } from "../../host/timer.ts";
import type { EventSink } from "../stream/server.ts";
import type { ServeResponse } from "./response.ts";

/** EventBus channel on which a page asks the session's server for a prefix. */
const HTTP_MOUNT_CHANNEL = "my-pi-agent/http/mount";

/** The refusal a page shows when nothing owns the session's socket. */
const NO_SERVER_REASON = "the serve extension is not loaded, so this session has no port";

/** Why this process cannot serve a page, when `serve` is disabled; undefined when it may open one. */
export function serveUnavailableReason(): string | undefined {
	return isExtensionEnabled("serve") ? undefined : NO_SERVER_REASON;
}

/** One request as a route sees it: the envelope, and a body already capped. */
export interface LoopbackRequest {
	/** Upper-cased method, e.g. `GET`. */
	method: string;
	/** The request target, path and query, relative to the mount's prefix. */
	url: string;
	/** Headers exactly as the socket carried them; the router applies its `Host` rule. */
	headers: IncomingHttpHeaders;
	/** The body, read up to the cap; `""` for every method when no cap was set. */
	body: string;
}

/** What a route answers with. */
export interface LoopbackReply {
	/** The response to write. A `stream` one needs `openSink` to go with it. */
	result: ServeResponse;
	/**
	 * Runs once, on whichever comes first of the response reaching the wire and the
	 * socket closing — the point a route may settle a session without a client
	 * seeing a dropped connection.
	 */
	afterResponse?: () => void;
	/** Open the reply as an event stream; the returned function detaches it. */
	openSink?: (sink: EventSink) => () => void;
}

/** One request in, one reply out. A throw is answered as a plain 500. */
export type LoopbackHandler = (request: LoopbackRequest) => Promise<LoopbackReply> | LoopbackReply;

/** Why a server went idle: no stream ever opened, or the last one left. */
export type IdleReason = "first" | "last";

/** The idle policy a server was given, or none. */
export interface IdleGrace {
	/** How long the last stream's departure is held, in ms. */
	ms: number;
	/**
	 * How long a server may stand with no stream ever opened, in ms.
	 *
	 * A page opened in a browser that never came up would otherwise hold its port for the
	 * rest of the session. Omitted, the grace still waits for the first stream, which is
	 * what a server whose page is opened by hand wants.
	 */
	firstMs?: number;
	/** Called once no stream has been open for the grace that applied. */
	onIdle: (reason: IdleReason) => void;
}

/** One page's request for a prefix on a session or workspace server. */
export interface MountSpec {
	/**
	 * The Pi session asking. A session-scoped server belongs to this session, so a mount
	 * from another one — a WeChat peer, a second session in this process — never lands on
	 * this socket.
	 */
	session: string;
	/**
	 * What lifetime owns the server.
	 *
	 * `session` (the default) closes with the session named by {@link session}. `workspace`
	 * belongs to {@link workspace} and keeps a remembered port across a Pi session replacement
	 * or reload in the same process; the opening session is the initial chip claim and config
	 * provider, and other sessions attach with {@link HttpMount.attach}. A runtime handoff
	 * releases the old mount and rebinds the port rather than reusing its handler.
	 */
	scope?: "session" | "workspace";
	/** The workspace key for a `workspace` mount, e.g. a board directory or a workspace root. */
	workspace?: string;
	/** The directory whose serve config and project port choose a `workspace` server's port. */
	cwd?: string;
	/** The prefix it answers under, e.g. `/team`; `""` claims the whole origin. */
	prefix: string;
	handler: LoopbackHandler;
	/** Largest request body accepted here; absent, a route sees `""`. */
	maxBodyBytes?: number;
	/** Grace after this page's last reader leaves; omitted, it waits for `release()`. */
	idle?: IdleGrace;
	/**
	 * The timer that grace is armed on; absent, the process's own.
	 *
	 * A page's grace is a minute or two of wall clock, so a test that awaits it is really
	 * betting its budget on machine load; the seam is how a case fires it instead.
	 */
	timer?: ArmTimer;
	/**
	 * The hint this page's first reconnect carries, in ms; absent, `RETRY_MS`.
	 *
	 * The same seam as `timer`, for the same reason: a browser waits the hint out before it
	 * tries again, so a case watching a stream die would be spending its budget on that clock.
	 */
	retryMs?: number;
}

/** A prefix this page now serves. */
export interface HttpMount {
	/** The prefix, normalized: `/team`. */
	base: string;
	/** `http://127.0.0.1:<port>`, the session's one origin. */
	origin: string;
	/** The port the session's server bound. */
	port: number;
	/**
	 * Attach `session` to this mount's port chip, for a workspace page another session adopted.
	 * The claim is per mount generation and idempotent; the returned detach is idempotent, and a
	 * stale handle or an empty session changes nothing.
	 */
	attach(session: string): () => void;
	/**
	 * Free the prefix. Idempotent; the socket closes with its last mount, so a page
	 * that is done does not hold the session's port.
	 */
	release(): Promise<void>;
}

/** What a mount request answers with: the page's place, or the reason it has none. */
export type MountOutcome = { kind: "mounted"; mount: HttpMount } | { kind: "refused"; reason: string };

/** The question, as it travels on the bus. */
export interface MountRequest {
	spec: MountSpec;
	/**
	 * Called once, by the owner, **synchronously** with the bind it just started. A
	 * request nobody claims is a session without a server.
	 */
	respond(pending: BusAnswer<MountOutcome>): void;
}

/** HTTP mount channel: a page asks `serve` for a prefix. */
export const HTTP_MOUNT = defineChannel<MountRequest>(HTTP_MOUNT_CHANNEL, (data) => {
	if (!isRecord(data) || typeof data.respond !== "function" || !isRecord(data.spec)) return refused();
	return accepted(data as unknown as MountRequest);
});

/** How a page asks for its prefix; the seam a caller substitutes in a test. */
export type MountSource = (spec: MountSpec) => Promise<MountOutcome>;

/**
 * Ask the session's server for `spec`'s prefix.
 *
 * Resolves `refused` with {@link NO_SERVER_REASON} when no listener claims the
 * request, so a session running without `serve` fails with a sentence instead of
 * hanging or binding a rival socket.
 */
export async function requestMount(pi: Pick<ExtensionAPI, "events">, spec: MountSpec): Promise<MountOutcome> {
	const { requestOverBus } = await import("../../host/bus-request.ts");
	return requestOverBus<MountOutcome, MountRequest>(pi, {
		channel: HTTP_MOUNT_CHANNEL,
		payload: (respond) => ({ spec, respond }),
		unclaimed: () => ({ kind: "refused", reason: NO_SERVER_REASON }),
		failed: (error) => ({ kind: "refused", reason: messageOf(error) }),
	});
}
