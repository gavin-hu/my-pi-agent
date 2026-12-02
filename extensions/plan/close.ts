/**
 * The close of an approved plan (pure): what a person is asked at the end, and what their
 * answer writes back.
 *
 * Nothing here runs a command — the plan tool has no shell — so the person is the gate: they
 * read each check, run the ones that carry a command, and say what was proven. The lines come
 * from `record.bands()`, so the close reads the same words the review did.
 */

import { bands, type BandLine, type PlanRecord } from "./record.ts";

export interface CloseRead {
	/** The checks, with their commands, as the last band lists them. */
	lines: BandLine[];
	/** How many of them carry a command, which is how many the person may run rather than judge. */
	runnable: number;
}

/**
 * The close: an approved plan's checks, shown once at the end.
 *
 * Nothing here runs a command — the plan tool has no shell — so the person is the gate:
 * they read each claim, run the ones that carry a command, and say what was proven. The
 * same reading is offered on every surface, because `lines` is `bands()`'s.
 */
export function closeRead(record: PlanRecord): CloseRead {
	return {
		lines: bands(record).filter((line) => line.kind === "check" || line.kind === "run"),
		runnable: record.checks.filter((check) => check.run !== undefined).length,
	};
}

/**
 * The record after a person said which checks were not proven.
 *
 * A missed check is written as a deviation with no step: it is not one of the plan's
 * steps, and pretending otherwise would put a number in the `steps` action's numbering
 * that a reader could try to tick. Reopening the close replaces its own notes, so the
 * answers are a statement rather than a pile.
 */
export function closeWith(record: PlanRecord, unproven: readonly string[]): PlanRecord {
	const kept = record.deviations.filter((deviation) => deviation.step !== undefined);
	const missed = unproven.map((claim) => ({ did: `not proven: ${claim}`, because: "accepted at the close" }));
	return { ...record, deviations: [...kept, ...missed] };
}
