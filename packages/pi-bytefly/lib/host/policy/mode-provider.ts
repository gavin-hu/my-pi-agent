/**
 * The policy mode-provider contract: what an active mode contributes to the session's one gate.
 *
 * A mode whose answer changes with session state — plan mode is active or not — cannot be answered by
 * the static session-start contribution table. Its extension answers this channel with a provider
 * that returns the modes it currently holds; the collecting gate asks across the bus per call.
 *
 * Value-only, as `lib/` must be: the provider is a closure the caller owns.
 */

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { type AddPayload, answerWith, collectOver, decodeAddPayload, defineChannel } from "../channel.ts";
import { POLICY_MODE_CHANNEL } from "../events.ts";

export { POLICY_MODE_CHANNEL };
import type { Mode } from "./mode-stack.ts";

/** One extension's answer to the mode bus: the modes active right now. */
export interface PolicyModeContribution {
	/** The modes currently active; a provider with none answers an empty list. */
	modes(): readonly Mode[];
}

/** Payload on {@link POLICY_MODE_CHANNEL}: the one door an active mode answers through. */
export interface PolicyModeContributionEvent extends AddPayload<PolicyModeContribution> {}

/** Policy mode channel: the session gate asks every loaded extension for its active modes. */
const POLICY_MODE = defineChannel<PolicyModeContributionEvent>(
	POLICY_MODE_CHANNEL,
	decodeAddPayload<PolicyModeContribution>,
);

/** Ask every loaded extension for its currently active modes, synchronously over `pi.events`. */
export function collectPolicyModes(pi: Pick<ExtensionAPI, "events">): readonly Mode[] {
	return collectOver(POLICY_MODE, pi, {}).flatMap((contribution) => contribution.modes());
}

/** Answer mode requests with one provider; returns the unsubscribe. */
export function registerPolicyMode(
	pi: Pick<ExtensionAPI, "events">,
	modes: () => readonly Mode[],
): () => void {
	return answerWith(POLICY_MODE, pi, () => ({ modes }));
}
