/**
 * The neutral readiness contribution contract: what a pack adds to base project readiness.
 *
 * Base computes only its own rows. A facet contributes a row over `pi.events`; the contract is one
 * synchronous collect per readiness read, so the caller gets every loaded pack's answer without
 * knowing which packs exist.
 */

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import type { ReadinessItem } from "../base/project.ts";
import { READINESS_COLLECT_CHANNEL, type ReadinessCollectEvent, type ReadinessCollectFacts } from "./events.ts";

/** One pack's answer: the row it owns for the facts base already read, or nothing. */
export type ReadinessContributor = (facts: ReadinessCollectFacts) => ReadinessItem | undefined;

/** Ask every loaded extension for its readiness rows, synchronously over `pi.events`. */
export function collectReadinessContributions(
	pi: Partial<Pick<ExtensionAPI, "events">>,
	facts: ReadinessCollectFacts,
): readonly ReadinessItem[] {
	const rows: ReadinessItem[] = [];
	const events = pi.events as unknown as { emit?: (channel: string, data: unknown) => void } | undefined;
	if (typeof events?.emit !== "function") return rows;
	const payload: ReadinessCollectEvent = {
		facts,
		add: (row: ReadinessItem) => {
			rows.push(row);
		},
	};
	events.emit(READINESS_COLLECT_CHANNEL, payload);
	return rows;
}

/** Answer readiness collect requests with one pack's row; returns the unsubscribe. */
export function registerReadinessContribution(
	pi: Pick<ExtensionAPI, "events">,
	contribute: ReadinessContributor,
): () => void {
	const events = pi.events as unknown as
		| {
				on?: (channel: string, handler: (data: unknown) => void) => () => void;
		  }
		| undefined;
	if (typeof events?.on !== "function") return () => {};
	return events.on(READINESS_COLLECT_CHANNEL, (data: unknown) => {
		if (typeof data !== "object" || data === null) return;
		const payload = data as Partial<ReadinessCollectEvent>;
		if (typeof payload.add !== "function" || payload.facts === undefined) return;
		const row = contribute(payload.facts);
		if (row !== undefined) payload.add(row);
	});
}
