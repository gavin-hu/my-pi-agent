/**
 * The neutral readiness contribution contract: what a pack adds to base project readiness.
 *
 * Base computes only its own rows. A facet contributes a row over `pi.events`; the contract is one
 * synchronous collect per readiness read, so the caller gets every loaded pack's answer without
 * knowing which packs exist.
 */

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import type { ReadinessItem } from "../base/project.ts";
import { READINESS_COLLECT, type ReadinessCollectEvent, type ReadinessCollectFacts } from "./events.ts";

/** One pack's answer: the row it owns for the facts base already read, or nothing. */
export type ReadinessContributor = (facts: ReadinessCollectFacts) => ReadinessItem | undefined;

/** Ask every loaded extension for its readiness rows, synchronously over `pi.events`. */
export function collectReadinessContributions(
	pi: Partial<Pick<ExtensionAPI, "events">>,
	facts: ReadinessCollectFacts,
): readonly ReadinessItem[] {
	const rows: ReadinessItem[] = [];
	const payload: ReadinessCollectEvent = {
		facts,
		add: (row: ReadinessItem) => {
			rows.push(row);
		},
	};
	READINESS_COLLECT.emit(pi, payload);
	return rows;
}

/** Answer readiness collect requests with one pack's row; returns the unsubscribe. */
export function registerReadinessContribution(
	pi: Pick<ExtensionAPI, "events">,
	contribute: ReadinessContributor,
): () => void {
	return READINESS_COLLECT.on(pi, (payload) => {
		const row = contribute(payload.facts);
		if (row !== undefined) payload.add(row);
	});
}
