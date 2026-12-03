/**
 * A pending burst for a suite, so the drain's three suites build one shape rather
 * than three: the contract's fields, and only the ones a case cares about spelled
 * out. A source's answer is one of these per turn, so the default is a finished job
 * that has not asked for a turn.
 */

import type { PendingBurst } from "../../lib/host/pending.ts";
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
export async function askTurn(pi: unknown): Promise<{ message?: { content: string } } | undefined> {
	return await emitFirst(pi, "before_agent_start", {}, {});
}
