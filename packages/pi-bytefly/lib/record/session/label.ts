/**
 * A session's label, asked of the packs that can name it.
 *
 * Base defines the channel and the fallback; a facet that knows who is on the bus answers it.
 * Pi loads every extension with its own module cache, so the answer travels on `pi.events`:
 * {@link resolveSessionLabel} asks {@link SESSION_LABEL_REQUEST}, and a provider answers with a
 * label or `undefined` for "no answer". With no listener — the facet is absent or switched off —
 * the base answer is the session's own name, else {@link ANONYMOUS_SESSION_LABEL}.
 *
 * Value-only: the request and its default; nothing here reads a file or names a facet.
 */

import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { type BusAnswer, requestOverBus } from "../../host/bus-request.ts";
import { sessionIdOf, sessionNameOf } from "./self.ts";
import { normalizeLabel } from "./who.ts";

/** EventBus channel on which a caller asks for this session's label. */
export const SESSION_LABEL_REQUEST = "my-pi-agent/session-label/request";

/** The label used when neither a provider nor the session's own name supplies one. */
export const ANONYMOUS_SESSION_LABEL = "anonymous";

/** One question for the session's label. */
export interface SessionLabelRequest {
	/** The caller's context: the provider resolves the repository and session from it. */
	ctx: ExtensionContext;
	/** The id the caller is asking about. */
	sessionId: string;
	/** Claimed once, with the label or `undefined` when the provider has no answer. */
	respond(answer: BusAnswer<string | undefined>): void;
}

/** The base answer: the session's own name, else anonymous, normalized and capped. */
export function defaultSessionLabel(ctx: Pick<ExtensionContext, "sessionManager">): string {
	return normalizeLabel(sessionNameOf(ctx), ANONYMOUS_SESSION_LABEL);
}

/** A provider's answer normalized for attribution: empty is no answer. */
function labelOf(answer: string | undefined): string | undefined {
	const text = normalizeLabel(answer, "");
	return text === "" ? undefined : text;
}

/**
 * Resolve the label this session's notes carry.
 *
 * The provider's answer when one names the session; otherwise the session's own name, else
 * anonymous. A provider that is absent, fails, times out, or answers nothing falls back cleanly.
 */
export async function resolveSessionLabel(pi: Pick<ExtensionAPI, "events">, ctx: ExtensionContext): Promise<string> {
	const fallback = defaultSessionLabel(ctx);
	const sessionId = sessionIdOf(ctx);
	if (sessionId === undefined) return fallback;
	const answered = await requestOverBus<string | undefined, SessionLabelRequest>(pi, {
		channel: SESSION_LABEL_REQUEST,
		payload: (respond) => ({ ctx, sessionId, respond }),
		unclaimed: () => undefined,
		failed: () => undefined,
		timedOut: () => undefined,
	});
	return labelOf(answered) ?? fallback;
}
