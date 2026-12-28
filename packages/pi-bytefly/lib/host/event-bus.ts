/**
 * The one narrowing of Pi's event bus that contribution contracts read.
 *
 * The host's event object does not carry the synchronous emit/on pair every contribution
 * contract uses, and a test host may omit it entirely. Narrowing it in each contract
 * repeated the same cast across four modules and let one contract guard a shape another
 * did not; one reader lives here.
 *
 * Value-only: the bus is the caller's host object, read and never kept.
 */

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

/** The two calls a synchronous contribution bus answers on. */
export interface EventBus {
	emit?(channel: string, data: unknown): void;
	on?(channel: string, handler: (data: unknown) => void): () => void;
}

/** The event bus of a host, narrowed, or undefined when the host has none. */
export function eventBusOf(pi: { events?: unknown } | undefined): EventBus | undefined {
	return pi?.events as unknown as EventBus | undefined;
}
