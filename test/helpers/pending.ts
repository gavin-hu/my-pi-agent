/**
 * A pending burst for a suite, so the drain's three suites build one shape rather
 * than three: the contract's fields, and only the ones a case cares about spelled
 * out. A source's answer is one of these per turn, so the default is a finished job
 * that has not asked for a turn.
 */

import {
	PENDING_COLLECT_CHANNEL,
	type PendingBurst,
	type PendingCollectEvent,
} from "@gavin-hu/pi-bytefly/lib/host/events.ts";
import pending from "@gavin-hu/pi-bytefly/extensions/pending/index.ts";
import { emitFirst } from "./fakes.ts";

/** One burst; `overrides` change the fields the case is about. */
export function pendingBurst(overrides: Partial<PendingBurst> = {}): PendingBurst {
	return {
		source: "job",
		count: 1,
		headline: "1 background job finished",
		expand: "`job logs <id>`",
		ids: ["j1"],
		rows: [{ label: "j1 build", severity: "ok" }],
		at: 1,
		...overrides,
	};
}

/** The turn's notice, as the host reads it: the one handler every case asks. */
export async function askTurn(pi: unknown): Promise<{ message?: { customType: string; content: string } } | undefined> {
	return await emitFirst(pi, "before_agent_start", {}, {});
}

/** Ask the drain's channel what a source owes, as the drain's collect does. */
export function collectBursts(pi: { events: { emit(channel: string, data: unknown): void } }): PendingBurst[] {
	const bursts: PendingBurst[] = [];
	pi.events.emit(PENDING_COLLECT_CHANNEL, {
		add: (next: readonly PendingBurst[]) => bursts.push(...next),
	} satisfies PendingCollectEvent);
	return bursts;
}

/** A gate a suite settles by hand, so "still landing" is asserted instead of raced. */
export function heldGate(): { landed: Promise<void>; release: () => void } {
	let release: () => void = () => {};
	const landed = new Promise<void>((resolve) => {
		release = resolve;
	});
	return { landed, release };
}

/**
 * Mount the drain on a fake host.
 *
 * A source's suite proves delivery by mounting the pair, and an extension may not
 * import another's modules — so the one import of `extensions/pending` lives here,
 * with the rest of the suite scaffolding.
 */
export function mountDrain(pi: unknown): void {
	pending(pi as never);
}
