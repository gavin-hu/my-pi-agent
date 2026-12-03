/**
 * A plan's `## Verification` list (pure): what a close asks about, and how each line proves itself.
 *
 * One convention carries the whole section: an item ends with ` — run: ` and a command, or with
 * ` — judged`. A command is the plan proving itself when the close runs the suite; `judged` is a
 * person answering. An item with neither is treated as judged, because the close asks a person
 * either way and a claim nobody can run must not read as a claim nobody must check.
 *
 * The list grammar is `steps.ts`'s, not a second one: a verification item and a step are the same
 * markdown, and two scanners would disagree on the first item holding a nested note or a fence.
 */

import { extractSections, normalizeHeadingText } from "./headings.ts";
import { sectionItems } from "./steps.ts";

/** The heading this list sits under. */
export const VERIFICATION_TITLE = "Verification";

/** One thing the close must answer. */
export interface PlanCheck {
	/** The claim, in the words a person would check it by. */
	claim: string;
	/** The command that shows it. Absent: a person judges it. */
	run?: string;
	/** Whether the item is already ticked, as a close that ran before answers it. */
	proven: boolean;
	/** 1-based number of the item within the section, as the close and a ledger name it. */
	index: number;
}

/** A trailing ` — run: <command>`, in either dash a person types. */
const RUN_SUFFIX = /\s+[—–-]\s+run:\s*(.+)$/i;
/** A trailing ` — judged`. */
const JUDGED_SUFFIX = /\s+[—–-]\s+judged\s*$/i;

/** The `## Verification` section's text, or `""` when the plan holds none. */
function verificationText(body: string): string {
	const section = extractSections(body).find(
		(entry) => normalizeHeadingText(entry.title).toLowerCase() === VERIFICATION_TITLE.toLowerCase(),
	);
	return section?.text ?? "";
}

/**
 * The checks a plan's `## Verification` section lists, in order.
 *
 * Numbers are the section's own order, because that is what the close asks about and what a
 * ledger's `unproven` names: a check renumbered by an edit is a different check to the record,
 * which is the intended reading — the promise moved, so the answer to it did too.
 */
export function extractChecks(body: string): PlanCheck[] {
	return sectionItems(verificationText(body)).map((item, at) => {
		const text = item.step.content;
		const run = text.match(RUN_SUFFIX);
		if (run !== null) {
			return {
				claim: text.slice(0, run.index).trim(),
				run: run[1].trim(),
				proven: item.step.status === "completed",
				index: at + 1,
			};
		}
		const judged = text.match(JUDGED_SUFFIX);
		const claim = judged === null ? text : text.slice(0, judged.index).trim();
		return { claim, proven: item.step.status === "completed", index: at + 1 };
	});
}
