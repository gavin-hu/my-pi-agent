/**
 * The plan store the `/plans` board shows (dev tooling).
 *
 * `PlanStore.index` walks the directory and answers one summary per file, so these are the rows a
 * real store hands the screen: four lanes with the `Unsigned` one holding the most, each row's title,
 * its step progress, its age and its bytes. One file carries a `record` — the line that says why no
 * approval can cover it — because that is the row whose detail prints a warning, and a frame of the
 * screen without one would show a lane the store can never draw.
 *
 * The ages are placed against `now` from `./shared.ts`, the clock `frameLines` freezes for a render,
 * so the picture, the recorded fingerprint and the test's re-render are one frame.
 */

import type { PlanSummary } from "@gavin-hu/pi-bytefly/extensions/plan/plans.ts";
import { repoStoreDir } from "@gavin-hu/pi-bytefly/lib/record/store/repo-key.ts";
import { now } from "./shared.ts";

/**
 * The store's directory, as the notice prints it: outside any checkout, keyed by the repository.
 *
 * `repoStoreDir` and not the flat `<agent-dir>/plans/<key>` it replaced: the store moved to
 * `repos/`, and this frame printed the spelling the tool had stopped writing.
 */
export const PLANS_DIR = repoStoreDir("/home/u/.pi/agent", "8872d3adda0e", "plans");

/** The store as a reader's `~` form of the same path. */
const SHOWN_DIR = PLANS_DIR.replace("/home/u", "~");

/** One day in ms, so a row's age is written as the age it reads. */
const DAY = 86_400_000;

/** One plan file as the index answers it: the stem is the handle every other verb takes. */
function summary(
	name: string,
	title: string,
	state: PlanSummary["state"],
	ago: number,
	bytes: number,
	steps?: { done: number; total: number },
	record?: PlanSummary["record"],
): PlanSummary {
	const path = `${PLANS_DIR}/${name}`;
	return {
		path,
		relativePath: `${SHOWN_DIR}/${name}`,
		title,
		modified: now - ago,
		bytes,
		state,
		...(steps === undefined ? {} : { steps }),
		...(record === undefined ? {} : { record }),
	};
}

/**
 * The store's plans, newest first, which is the order the walk hands them in.
 *
 * Four `Unsigned` rows fill the body of the frame; the other lanes are the counts on the strip — the
 * fact a lane a reader is not on still owes. The last row is a file the store cannot act on, with
 * the line `stateOf` refused it at.
 */
export const PLAN_SUMMARIES: readonly PlanSummary[] = [
	summary(
		"2026-12-05-2110-refuse-a-body-that-spells-the-frame.md",
		"Refuse a plan body that spells the ledger frame",
		"unsigned",
		2 * 3_600_000,
		4218,
		{ done: 3, total: 5 },
	),
	summary("2026-12-05-1856-plans-declare-their-evidence.md", "Plans declare their evidence", "unsigned", DAY, 5027, {
		done: 2,
		total: 7,
	}),
	summary(
		"2026-12-04-0932-session-mail-reads-newest-first.md",
		"Session mail: read the newest first",
		"unsigned",
		3 * DAY,
		3664,
		{ done: 0, total: 4 },
	),
	summary("2026-11-23-1740-rewind-keeps-the-branch.md", "Rewind keeps the branch", "unsigned", 12 * DAY, 2980, {
		done: 6,
		total: 6,
	}),
	summary("2026-10-25-0815-one-worktree-per-task.md", "One worktree per task", "approved", 40 * DAY, 3901, {
		done: 5,
		total: 5,
	}),
	summary("2026-10-01-1420-the-boards-seat-line.md", "The board's seat line", "approved", 65 * DAY, 2744, {
		done: 1,
		total: 3,
	}),
	summary("2026-05-18-0900-dock-the-question-dialog.md", "Dock the question dialog", "closed", 200 * DAY, 3105, {
		done: 4,
		total: 4,
	}),
	summary("2026-04-02-1630-annotate-the-outline.md", "Annotate the outline", "unrecorded", 240 * DAY, 1180, undefined, {
		line: 41,
		message: "the plan has no ledger: a schema-2 plan ends in its machine block",
	}),
];
