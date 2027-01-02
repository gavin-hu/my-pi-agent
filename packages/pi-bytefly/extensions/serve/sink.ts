/**
 * The event streams one loopback server keeps open, the heartbeat that keeps one
 * alive, the reconnect hint its reconnects back off on, and the idle grace that
 * ends a server nobody is reading.
 *
 * The sink is the only thing a route writes: it owns liveness, so a frame after
 * the end is a no-op and `end` twice is fine, and no caller has to ask the raw
 * response whether it is still writable. A route writes what changed, and the sink
 * writes the `: keepalive` comment every {@link KEEPALIVE_MS} on its behalf — a
 * page left open overnight is otherwise dropped as an idle connection somewhere
 * between it and this process, while its chip still says live.
 *
 * The registry is the one place that knows how many are open, which is exactly what
 * an idle policy needs — the last one leaving arms the grace, and a reload
 * re-attaching stands it down — and the one place that sees attempts, which is what
 * a reconnect hint needs: the head's `retry:` doubles per failed connect up to
 * {@link RETRY_MAX_MS}. A stream that got a frame onto the wire resets it, because
 * one that delivered was read, not a server that never answered.
 *
 * A stream whose socket stops reading is dropped at {@link MAX_BUFFERED_BYTES} rather
 * than buffered: the queue is the process's memory, and an SSE response never times
 * out on its own.
 *
 * Value-only: the only state is what the returned closure carries.
 */

import type { ServerResponse } from "node:http";
import { type ArmTimer, defaultInterval, defaultTimer, type RepeatTimer } from "@gavin-hu/pi-bytefly/lib/host/timer.ts";
import type { IdleGrace, IdleReason } from "@gavin-hu/pi-bytefly/lib/surface/http/mount.ts";
import type { ServeResponse } from "@gavin-hu/pi-bytefly/lib/surface/http/response.ts";
import type { EventSink } from "@gavin-hu/pi-bytefly/lib/surface/stream/server.ts";
import { openEventStream } from "./server.ts";

/** How often an open stream says it is still there, in ms. */
export const KEEPALIVE_MS = 20_000;

/** The reconnect hint the first attempt carries, in ms. */
export const RETRY_MS = 2_000;

/** The cap the hint climbs to, so a server that stays down costs minutes, not seconds. */
export const RETRY_MAX_MS = 60_000;

/**
 * How many bytes one stream may have waiting for a socket that has stopped reading.
 *
 * A socket that is behind but reading stays under it and is never dropped; one that has stopped
 * — a suspended tab, a frozen page — is dropped, which is the only bound this server has: an SSE
 * response carries no timeout of its own, so without it the backlog would grow for as long as the
 * tab is away.
 */
export const MAX_BUFFERED_BYTES = 1 << 20;

/** The heartbeat itself: a comment frame, which carries no event and no data. */
const KEEPALIVE_FRAME = ": keepalive\n\n";

/** What the registry needs besides the streams themselves. */
export interface SinkDeps {
	/** Grace after the last stream leaves; omitted, the server waits for `endAll`. */
	idle?: IdleGrace;
	/** The timer the grace is armed on; defaults to an unref'd one. */
	timer?: ArmTimer;
	/** The ticker a keepalive is armed on; defaults to an unref'd one. */
	interval?: RepeatTimer;
	/**
	 * The hint the first reconnect carries, in ms; defaults to {@link RETRY_MS}.
	 *
	 * A browser waits it out before trying again, so this is the seam a case that watches a
	 * stream die uses instead of waiting on the browser's own clock.
	 */
	retryMs?: number;
}

/** The open streams of one loopback server. */
export interface SinkRegistry {
	/**
	 * Write the event-stream head this attempt deserves, and attach a sink over one
	 * response; ending it starts the idle grace.
	 */
	attach(response: ServerResponse, head: Pick<ServeResponse, "status" | "headers">): EventSink;
	/** How many streams are open. */
	size(): number;
	/**
	 * Count one request as activity until the returned end runs. An in-flight request
	 * keeps an idle grace from firing, and its end starts the grace again.
	 */
	beginRequest(): () => void;
	/** Arm the grace for a server nobody may ever read. Does nothing without `firstMs`. */
	start(): void;
	/** End every open stream, because the server is closing. */
	endAll(): void;
	/**
	 * End every open stream while leaving the mount live, so a replaced handler serves the reconnect.
	 * Unlike `endAll`, this does not retire the grace: the last stream leaving arms it normally.
	 */
	disconnect(): void;
	/** Replace the idle policy, cancelling any grace armed for the old handler. */
	setIdle(idle: IdleGrace | undefined): void;
}

/**
 * The reconnect hint for the `attempt`th connect in a row: `base`, then doubling, and
 * never past `RETRY_MAX_MS`.
 */
function retryHint(attempt: number, base: number): number {
	return Math.min(base * 2 ** Math.max(0, attempt - 1), RETRY_MAX_MS);
}

export function createSinks(deps: SinkDeps = {}): SinkRegistry {
	const streams = new Set<EventSink>();
	let idle = deps.idle;
	const retry = deps.retryMs ?? RETRY_MS;
	const timer = deps.timer ?? defaultTimer;
	const beat = deps.interval ?? defaultInterval;
	let cancelIdle: (() => void) | undefined;
	/** The mount was released, so no later request or stream may arm an idle grace again. */
	let retired = false;
	/** A stream has attached at least once, so a departure is one to wait on. */
	let sawStream = false;
	/** The server asked for the first grace, so it may go idle without a reader. */
	let started = false;
	/** Requests currently being answered: page builds, scripts, writes and streams. */
	let activeRequests = 0;
	/** Connects in a row with no frame delivered, which is what the hint climbs on. */
	let attempt = 0;

	const standDown = (): void => {
		cancelIdle?.();
		cancelIdle = undefined;
	};

	/** Arm `ms` from now, unless a stream or request is active or a grace already runs. */
	const arm = (ms: number, reason: IdleReason): void => {
		if (
			idle === undefined ||
			retired ||
			(!started && !sawStream) ||
			streams.size > 0 ||
			activeRequests > 0 ||
			cancelIdle !== undefined
		)
			return;
		const current = idle;
		cancelIdle = timer(ms, () => {
			cancelIdle = undefined;
			// A tab that attached while the grace ran has already stood it down, but a
			// second look costs nothing and keeps a race from closing a page being read.
			if (streams.size === 0 && activeRequests === 0) current.onIdle(reason);
		});
	};

	/** The grace a quiet mount takes: the last-tab one once a stream existed, else the first one. */
	const armQuiet = (): void => {
		if (idle === undefined) return;
		if (sawStream) {
			arm(idle.ms, "last");
			return;
		}
		if (started && idle.firstMs !== undefined) arm(idle.firstMs, "first");
	};

	return {
		attach(response, head) {
			standDown();
			sawStream = true;
			// A second tab on a mount that is already being read is not a reconnect, so it
			// neither climbs the ladder nor takes a bigger hint than the first one got.
			if (streams.size === 0) attempt += 1;
			openEventStream(response, head, retryHint(attempt, retry));
			const sink = createSink(response, beat, (delivered) => {
				if (delivered) attempt = 0;
				if (!streams.delete(sink)) return;
				armQuiet();
			});
			streams.add(sink);
			return sink;
		},
		size: () => streams.size,
		beginRequest() {
			activeRequests += 1;
			standDown();
			let ended = false;
			return () => {
				if (ended) return;
				ended = true;
				activeRequests -= 1;
				if (activeRequests === 0) armQuiet();
			};
		},
		start() {
			if (idle?.firstMs === undefined || started || sawStream) return;
			started = true;
			arm(idle.firstMs, "first");
		},
		endAll() {
			retired = true;
			standDown();
			const open = [...streams];
			streams.clear();
			for (const sink of open) sink.end();
		},
		disconnect() {
			for (const sink of [...streams]) sink.end();
		},
		setIdle(next) {
			idle = next;
			standDown();
			armQuiet();
		},
	};
}

/**
 * A sink over one response, released from its registry exactly once.
 *
 * `delivered` is the difference between a stream that was read and one that never
 * answered, which is the only thing the reconnect hint needs to know: a heartbeat
 * counts, since a comment frame that reached the wire proves the same connection.
 */
function createSink(response: ServerResponse, beat: RepeatTimer, released: (delivered: boolean) => void): EventSink {
	let ended = false;
	let delivered = false;
	let stopBeat = (): void => {};
	/**
	 * Close the stream, once, and release it.
	 *
	 * The bound's drop is a `destroy` and not an `end`: a paused socket keeps its backlog after an
	 * `end` — there is no socket timeout here to reap it — so the memory it is being dropped for
	 * would stay for the life of the process. A browser cannot tell the two apart: EventSource
	 * reports an error and reconnects either way.
	 */
	const finish = (how: "end" | "drop", frame?: string): void => {
		if (ended) return;
		ended = true;
		stopBeat();
		if (how === "drop") {
			if (!response.destroyed) response.destroy();
		} else if (!response.writableEnded && !response.destroyed) {
			if (frame === undefined) response.end();
			else response.end(frame);
		}
		released(delivered);
	};
	const write = (frame: string): void => {
		if (ended || response.writableEnded || response.destroyed) return;
		// Asked of the backlog the last frame left, and before this one is appended: a socket that is
		// past the bound has stopped reading, and the frame that trips it is one nobody would see. A
		// fresh socket's large snapshot is never mistaken for a stall, because its backlog is zero.
		if (response.writableLength > MAX_BUFFERED_BYTES) return finish("drop");
		delivered = true;
		response.write(frame);
	};
	stopBeat = beat(KEEPALIVE_MS, () => write(KEEPALIVE_FRAME));
	return {
		write,
		end(frame) {
			finish("end", frame);
		},
	};
}
