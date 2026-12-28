/**
 * The plan store's directory read model: what `/plans` lists without opening a plan.
 *
 * The directory is the index: one walk answers the rows, their parsed title, steps, state and
 * close facts, and the bounds the store's writer keeps — a file past `maxBytes` is
 * listed `oversize` without being read, a symlink, a dotfile or a file that vanishes mid-walk is
 * simply not a plan. Kept apart from `plans.ts` so storage and this presentation read model
 * change independently; the store holds this one function and hands it the deferred ledger reader.
 */

import { lstatSync, readFileSync, readdirSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { sanitizeLine, shortenPath } from "@gavin-hu/pi-bytefly/lib/base/text.ts";
import type { PlanState } from "@gavin-hu/pi-bytefly/lib/record/plans/ledger.ts";
import type { PlanStateRead } from "@gavin-hu/pi-bytefly/lib/record/plans/plan-file.ts";
import { isContainedPlan, isPlanFileName } from "@gavin-hu/pi-bytefly/lib/record/plans/paths.ts";
import { extractChecks, extractPlanSteps, unprovenClaimTexts } from "./doc/projections.ts";
import { scanDoc } from "./doc/scan.ts";

/** One row of the plan index: enough to choose a plan without opening it. */
export interface PlanSummary {
	/** Absolute path. */
	path: string;
	/** How the path is shown to the user: `~`-shortened, since plans live outside the project. */
	relativePath: string;
	/** The plan's `# title`, or a title derived from the file name. */
	title: string;
	/** File modification time, ms since the epoch. */
	modified: number;
	bytes: number;
	/** Steps done and total, or undefined for a file the store would not have written. */
	steps?: { done: number; total: number };
	/**
	 * What the landing answered, for a closed plan: the merge, the claims left unproven in their own
	 * words, and how many the plan holds.
	 */
	close?: { merge?: string; unproven: number; checks: number; unprovenClaims: string[] };
	/** True when the file is over {@link MAX_PLAN_BYTES} and was listed without a read. */
	oversize?: boolean;
	/**
	 * The state its own record puts it in, which is the lane `/plans` draws it under.
	 *
	 * Every row has one: a file too large to read, and one that throws while being read, are
	 * `unrecorded` — the store cannot act on a record it never got.
	 */
	state: PlanState;
	/** For `unrecorded` only: the line that says why no approval can cover this file. */
	record?: { line: number; message: string };
}

/** Timestamp prefix the plan store adds to file names. */
const PLAN_STAMP = /^\d{4}-\d{2}-\d{2}-\d{4}-/;

/** Human title for a plan file name: drop the extension and the timestamp prefix. */
export function planTitle(fileName: string): string {
	return fileName.replace(/\.md$/i, "").replace(PLAN_STAMP, "") || fileName;
}

/**
 * Every plan in the directory, newest first: one `readdir`, one `stat` per entry, and one
 * bounded read per plan. A file past `maxBytes` is listed `oversize` without being read — the
 * store would never have written it — and a symlink, a dotfile or a file that vanishes mid-walk
 * is simply not a plan.
 */
export async function indexPlans(
	dir: string,
	stateOf: (content: string) => PlanStateRead,
	maxBytes: number,
): Promise<PlanSummary[]> {
	let names: string[];
	try {
		names = readdirSync(dir);
	} catch {
		return [];
	}

	const summaries: PlanSummary[] = [];
	for (const name of names) {
		const path = join(dir, name);
		if (!isPlanFileName(path)) continue;
		let info: ReturnType<typeof statSync>;
		try {
			// lstat, not stat: a symlink is never a plan.
			info = lstatSync(path);
		} catch {
			continue;
		}
		if (!info.isFile()) continue;
		if (!isContainedPlan(dir, path)) continue;

		// Everything the walk can answer without reading the file; the read adds the rest.
		const summary: Omit<PlanSummary, "state"> = {
			path,
			relativePath: shortenPath(path, homedir()),
			title: planTitle(name),
			modified: info.mtimeMs,
			bytes: info.size,
		};
		if (info.size > maxBytes) {
			// No read, so no record: the store would never have written a file this large, and the
			// cap is the whole reason it sits outside the states a reader can act on.
			summaries.push({
				...summary,
				oversize: true,
				state: "unrecorded",
				record: { line: 1, message: `this file is ${info.size} bytes; the store writes at most ${maxBytes}` },
			});
			continue;
		}
		try {
			const content = readFileSync(path, "utf-8");
			// The document's own H1, through the fence-aware parser: a `#` inside a code
			// sample is not a heading, and the row's name must be the one a reader sees.
			const heading = scanDoc(content).sections.find((section) => section.level === 1)?.title ?? "";
			const title = sanitizeLine(heading).trim();
			const steps = extractPlanSteps(content);
			const state = stateOf(content);
			summaries.push({
				...summary,
				...(title ? { title } : {}),
				steps: { done: steps.filter((step) => step.status === "completed").length, total: steps.length },
				state: state.state,
				...(state.record === undefined ? {} : { record: state.record }),
				// Both halves of the close: a count of claims the plan no longer holds is not a fact about it.
				...(state.close === undefined
					? {}
					: {
							close: {
								...state.close,
								checks: extractChecks(content).length,
								unprovenClaims: unprovenClaimTexts(content),
							},
						}),
			});
		} catch (error) {
			// An unreadable plan is still a file the user may want to see; list the row from
			// its name, and say why the store can make no promise about it.
			summaries.push({
				...summary,
				state: "unrecorded",
				record: {
					line: 1,
					message: `this file could not be read (${error instanceof Error ? error.message : String(error)})`,
				},
			});
		}
	}
	// Newest first, with the name (which carries the stamp) as the tie break, so the
	// list's own first row is the plan a reader would call newest.
	summaries.sort((a, b) => b.modified - a.modified || (a.path < b.path ? 1 : a.path > b.path ? -1 : 0));
	return summaries;
}
