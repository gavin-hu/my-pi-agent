/**
 * One typed event-bus channel: its name, its payload decoder, and the two calls every contract
 * makes on it.
 *
 * `pi.events` carries `unknown` payloads across extension module caches. A channel object keeps the
 * name and the shape check together so a producer and a listener cannot drift apart, and a malformed
 * payload is dropped at the boundary instead of reaching a listener that may cast it into a crash.
 *
 * Value-only, as `lib/` must be: the state is the caller's bus and its closures.
 */

/** The two calls a synchronous contribution bus answers on. */
export interface EventBus {
	emit?(channel: string, data: unknown): void;
	on?(channel: string, handler: (data: unknown) => void): () => void;
}

/** The event bus of a host, narrowed, or undefined when the host has none. */
export function eventBusOf(pi: { events?: unknown } | undefined): EventBus | undefined {
	return pi?.events as unknown as EventBus | undefined;
}

/** A decoded bus payload, or the refusal that keeps it out of a listener. */
export type Decoded<T> = { readonly ok: true; readonly value: T } | { readonly ok: false };

/** The shape check one channel runs on every arriving payload. */
export type ChannelDecoder<T> = (data: unknown) => Decoded<T>;

/** One broadcast channel on `pi.events`. */
export interface Channel<T> {
	/** The channel name the bus carries. */
	readonly name: string;
	/** Publish one payload; a host without an event bus is a no-op. */
	emit(host: { events?: unknown } | undefined, value: T): void;
	/** Subscribe to valid payloads; returns the unsubscribe. */
	on(host: { events?: unknown } | undefined, handler: (value: T) => void): () => void;
}

/**
 * Define one channel from its name and decoder.
 *
 * Emitting passes the payload through as given; listening decodes it and skips anything the decoder
 * refuses. A listener on a host without an event bus subscribes to nothing and returns a no-op.
 */
export function defineChannel<T>(name: string, decode: ChannelDecoder<T>): Channel<T> {
	return {
		name,
		emit(host, value) {
			const bus = eventBusOf(host);
			if (typeof bus?.emit !== "function") return;
			bus.emit(name, value);
		},
		on(host, handler) {
			const bus = eventBusOf(host);
			if (typeof bus?.on !== "function") return () => {};
			return bus.on(name, (data: unknown) => {
				const decoded = decode(data);
				if (decoded.ok) handler(decoded.value);
			});
		},
	};
}

/** Whether an untrusted value is a non-null record. */
export function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null;
}

/** Accept a structural value the decoder has already checked. */
export function accepted<T>(value: T): Decoded<T> {
	return { ok: true, value };
}

/** Refuse a payload that does not have the channel's shape. */
export function refused<T>(): Decoded<T> {
	return { ok: false };
}

/** A signal channel whose payload carries nothing the listener reads. */
export function decodeVoid(_data: unknown): Decoded<void> {
	return { ok: true, value: undefined };
}
