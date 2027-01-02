/**
 * The served pages' event streams: which pages are listening, what they are told, and the tick a
 * page pushes on its own.
 *
 * A frame carries only a kind, so the registry is the only thing that knows who is connected. It
 * is keyed by sink — a page may hold more than one stream — and records a `key` and an optional
 * `token` for the caller it belongs to, so a frame for one kind of reader, or one revoked link,
 * can be addressed without the caller reaching into the map. Liveness is the sink's own (a write
 * after the end is a no-op), so the registry never asks the socket whether it is still writable.
 *
 * **The closed-tab rule belongs to the mount, not to a stream.** `serve` owns the socket, every
 * mount's requests and its open streams, so it alone decides when a page is idle; this registry
 * is only the page's fan-out and tick.
 *
 * **The cadence is a dep for the same reason: it is one consumer's meaning.** Browse's page shows a
 * status snapshot nothing pushes, so it passes a `tick`; the registry asks it once per interval
 * while at least one page is attached, writes one frame however many pages there are, and parks the
 * interval when the last one leaves. Every other consumer brings its own trigger — a comment, a
 * card's change, a plan's poll — so a registry that required a tick would fit one page and no other.
 *
 * **Two files, two halves of one pipe, and the names do not carry the difference.** This is the
 * server's side — who is connected to a page's stream. The client's side is `liveStream` in
 * `lib/surface/stream/client.ts`, the `EventSource` state machine each page's bundle follows; its suite
 * is `live-stream.test.ts` and this one is `streams.test.ts`. So this module reaches no page
 * bundle: it declares the `EventSink` a route writes and imports `lib/timer`'s arm,
 * and nothing that reaches a page.
 */

import { defaultInterval, type RepeatTimer } from "../../host/timer.ts";

/** One open event stream, as a route writes it. */
export interface EventSink {
	/** Write one frame; a no-op once the stream has ended, or once the socket is gone. */
	write(frame: string): void;
	/** End the stream, optionally with a last frame; safe to call twice. */
	end(frame?: string): void;
}

/** One stream's caller: what kind of page it is, the token when it has one, and request metadata. */
export interface StreamRecord {
	readonly key: string;
	readonly token?: string;
	/** Per-connection facts a page's fan-out may use, e.g. a board viewer id. */
	readonly data?: Readonly<Record<string, string | undefined>>;
}

/**
 * One server-sent event frame: `data: <payload>\n\n`, or with a name, `event: <event>\ndata: <payload>\n\n`.
 *
 * **The payload is one line, and a newline in it is a caller's bug.** The spec's answer for a
 * multi-line payload is one `data:` prefix per line, and that would be an invisible change to the
 * bytes every page's `EventSource` parses; every payload here is single-line by construction, so a
 * newline reaching this function is a caller's mistake rather than something to split (#846). A JSON
 * payload whose text contains a newline still arrives as one line, because `JSON.stringify` escapes it.
 *
 * Beside the registry because a frame's spelling belongs with the fan-out that writes it: the two
 * callers here and the three bodies that used to spell it themselves cannot drift apart.
 */
export function eventFrame(payload: string, event?: string): string {
	return event === undefined ? `data: ${payload}\n\n` : `event: ${event}\ndata: ${payload}\n\n`;
}

/** Which streams a frame is for; absent means every open page. */
interface StreamFilter {
	readonly key?: string;
	readonly token?: string;
	/** The frame's own name, for a broadcast that carries a named event. */
	readonly event?: string;
}

/**
 * A cadence a page's stream keeps itself: what it says on its own, and how often.
 *
 * The frame is read once per tick, so one snapshot serves every attached page; a frame that
 * rejects writes nothing and the next tick tries again, because a feed that cannot read must
 * never be able to fail the page it feeds.
 */
interface StreamTick {
	/** How far apart the frames are, in ms. */
	readonly intervalMs: number;
	/** The frame's event name; absent is an unnamed `data:` frame. */
	readonly event?: string;
	/** One tick's payload. */
	frame(): Promise<string>;
	/** Timer seam; defaults to an unref'd repeating interval. */
	readonly timer?: RepeatTimer;
}

/** What a consumer may tell the registry about the session it serves. */
interface StreamRegistryDeps {
	/** A cadence the registry keeps while at least one page is attached; absent is event-driven only. */
	tick?: StreamTick;
}

/** The stream set one running page holds. */
export interface StreamRegistry {
	/** Register a stream. */
	add(sink: EventSink, record: StreamRecord): void;
	/** Forget a stream. */
	remove(sink: EventSink): void;
	/** Tell the open pages something changed; a filter's `event` names the frame. */
	broadcast(payload: string, only?: StreamFilter): void;
	/** Write a frame per matching stream, letting each record personalize it; `undefined` skips it. */
	broadcastEach(payloadFor: (record: StreamRecord) => string | undefined, only?: StreamFilter): void;
	/**
	 * End every matching stream: with one last frame when a kind is given, and silently when it is
	 * absent. A page being told why it is over reads the frame; a server shutting down has nobody
	 * left to read one, so the frameless call is a teardown rather than a message.
	 */
	end(kind?: string, only?: StreamFilter): void;
	/** Drop every stream without ending it, after they have all been ended. */
	clear(): void;
	/** Every open stream, whatever page it belongs to — the count a fan-out reads. */
	size(): number;
}

export function createStreams(deps: StreamRegistryDeps): StreamRegistry {
	const clients = new Map<EventSink, StreamRecord>();
	let stopTick: (() => void) | undefined;
	let ticking = false;

	/** One frame per tick, whichever page asked, and never two ticks in flight. */
	const tickOnce = (): void => {
		const tick = deps.tick;
		if (tick === undefined || ticking || clients.size === 0) return;
		ticking = true;
		void tick
			.frame()
			.then((payload) => {
				for (const client of clients.keys()) client.write(eventFrame(payload, tick.event));
			})
			.catch(() => {
				// A tick that cannot read writes nothing: the pages keep what they last showed.
			})
			.finally(() => {
				ticking = false;
			});
	};

	const armTick = (): void => {
		const tick = deps.tick;
		if (tick === undefined || stopTick !== undefined) return;
		stopTick = (tick.timer ?? defaultInterval)(tick.intervalMs, tickOnce);
	};

	const parkTick = (): void => {
		stopTick?.();
		stopTick = undefined;
	};

	const matches = (record: StreamRecord, only: StreamFilter | undefined): boolean => {
		if (only === undefined) return true;
		if (only.key !== undefined && record.key !== only.key) return false;
		if (only.token !== undefined && record.token !== only.token) return false;
		return true;
	};

	return {
		add(sink, record) {
			clients.set(sink, record);
			// A page that has just arrived is told at once, then on the cadence: otherwise the
			// first frame it ever sees is one interval away.
			if (clients.size === 1) armTick();
			tickOnce();
		},
		remove(sink) {
			clients.delete(sink);
			if (clients.size === 0) parkTick();
		},
		broadcast(payload, only) {
			for (const [client, record] of clients) {
				if (!matches(record, only)) continue;
				client.write(eventFrame(payload, only?.event));
			}
		},
		broadcastEach(payloadFor, only) {
			for (const [client, record] of clients) {
				if (!matches(record, only)) continue;
				const payload = payloadFor(record);
				if (payload !== undefined) client.write(eventFrame(payload, only?.event));
			}
		},
		end(kind, only) {
			for (const [client, record] of clients) {
				if (!matches(record, only)) continue;
				if (kind === undefined) client.end();
				else client.end(eventFrame(kind));
			}
		},
		clear: () => {
			clients.clear();
			parkTick();
		},
		size: () => clients.size,
	};
}
