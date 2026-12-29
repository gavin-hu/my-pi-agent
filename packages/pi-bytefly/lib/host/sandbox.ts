/**
 * The optional sandbox provider channel.
 *
 * Pi has no built-in OS sandbox, so the capability block reports `sandbox: none` unless an installed
 * extension answers this channel with the backend it is routing commands through (a container,
 * Gondolin, seatbelt or bwrap). The channel stores no backend itself: a provider is a closure the
 * caller owns, and the collector asks across the bus synchronously.
 */

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { type AddPayload, answerWith, collectOver, decodeAddPayload, defineChannel } from "./channel.ts";
import { SANDBOX_PROVIDER_CHANNEL } from "./events.ts";

export { SANDBOX_PROVIDER_CHANNEL };

/** One provider's answer: the backend currently enforcing the boundary, if any. */
export interface SandboxProvider {
	backend(): string | undefined;
}

/** Payload on {@link SANDBOX_PROVIDER_CHANNEL}: the one door a provider answers through. */
export interface SandboxProviderEvent extends AddPayload<SandboxProvider> {}

const SANDBOX_PROVIDER = defineChannel<SandboxProviderEvent>(
	SANDBOX_PROVIDER_CHANNEL,
	decodeAddPayload<SandboxProvider>,
);

/** The first active provider's backend, or undefined when the host has no sandbox. */
export function collectSandboxBackend(pi: Pick<ExtensionAPI, "events">): string | undefined {
	for (const provider of collectOver(SANDBOX_PROVIDER, pi, {})) {
		const backend = provider.backend();
		if (typeof backend === "string" && backend.trim() !== "") return backend.trim();
	}
	return undefined;
}

/** Answer sandbox queries with one provider; returns the unsubscribe. */
export function registerSandboxProvider(
	pi: Pick<ExtensionAPI, "events">,
	backend: () => string | undefined,
): () => void {
	return answerWith(SANDBOX_PROVIDER, pi, () => ({ backend }));
}
