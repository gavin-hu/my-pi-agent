/**
 * The `/jobs` board's lanes: what a row is owed by, what it is doing, and whose it is.
 *
 * Four lanes over one store, disjoint and exhaustive, so the strip's counts sum to the store and
 * every count names the rows it holds. The order is the one a person asks in — an outcome nobody
 * was told about, then what is running, then what settled, then another session's — and the last
 * lane is the one the screen will refuse to end, so it is the last rather than interleaved.
 *
 * The shapes are `/plans`' own (`extensions/plan/plan-index.ts`): one list of lanes, walked by the
 * strip, the title rule, the empty lines and `Tab`, so a fifth lane is one row here rather than
 * four edits and a forgotten one.
 */

import type { Theme } from "@earendil-works/pi-coding-agent";
import { paint, type TuiRole } from "../../../lib/surface/tui/tokens.ts";
import { unreported } from "../format.ts";
import type { JobRecord } from "../types.ts";

/** The lanes a job can be in, in the order the strip shows them. */
export const JOB_LANES = ["needs", "running", "settled", "others"] as const;

/** One lane of the board. */
export type JobLane = (typeof JOB_LANES)[number];

/** The lane's name, in the strip and in the title rule. */
const LANE_LABEL: Readonly<Record<JobLane, string>> = {
	needs: "Needs you",
	running: "Running",
	settled: "Settled",
	others: "Others",
};

/** What a lane says when it holds no row: the strip has already counted it as zero. */
const LANE_EMPTY: Readonly<Record<JobLane, string>> = {
	needs: "Nothing is waiting on you: every outcome here has been reported.",
	running: "Nothing of yours is running.",
	settled: "Nothing of yours has settled without being reported.",
	others: "No other session has a job in this store.",
};

/** The lane's name, for the title rule and the strip. */
export function laneLabel(lane: JobLane): string {
	return LANE_LABEL[lane];
}

/** The line a lane shows in place of its body. */
export function laneEmpty(lane: JobLane): string {
	return LANE_EMPTY[lane];
}

/**
 * The lane one record belongs to.
 *
 * A held job is nobody's, and an outcome nobody was told about is owed, so both come first —
 * whoever owns them. After that the lane is ownership, and then status: `running` and `settled` are
 * this session's, and everything else is the `others` lane, whose rows the screen will not end. The
 * read ends on `others` rather than returning nothing, so every record lands somewhere.
 */
export function jobLane(job: JobRecord, me: string): JobLane {
	if (job.held || unreported(job, me)) return "needs";
	if (job.sessionId !== me) return "others";
	return job.status === "running" ? "running" : "settled";
}

/** The records in one lane, in the order they were handed over. */
export function laneRows(jobs: readonly JobRecord[], lane: JobLane, me: string): JobRecord[] {
	return jobs.filter((job) => jobLane(job, me) === lane);
}

/** The lane the board opens on: the first with a row, else `needs`, whose empty line says how it starts. */
export function firstLane(jobs: readonly JobRecord[], me: string): JobLane {
	return JOB_LANES.find((lane) => laneRows(jobs, lane, me).length > 0) ?? "needs";
}

/** The lane `delta` tabs away from `lane`, the ring wrapping at both ends. */
export function nextLane(lane: JobLane, delta: number): JobLane {
	const length = JOB_LANES.length;
	return JOB_LANES[(((JOB_LANES.indexOf(lane) + delta) % length) + length) % length] ?? "needs";
}

/**
 * The strip: every lane with what it holds, the one on screen in `accent` so the row reads as a
 * position rather than four labels, and `Needs you`'s count in `warn` while it holds anything,
 * because that is the one lane whose rows can be lost. A count is what its lane lists, so a tab a
 * reader is not on still answers.
 */
export function tabCells(theme: Theme, jobs: readonly JobRecord[], active: JobLane, me: string): string[] {
	return JOB_LANES.map((lane) => {
		const count = laneRows(jobs, lane, me).length;
		const name = paint(theme, lane === active ? "accent" : "faint", laneLabel(lane));
		const tone: TuiRole = lane === "needs" && count > 0 ? "warn" : "faint";
		return `${name} ${paint(theme, tone, String(count))}`;
	});
}
