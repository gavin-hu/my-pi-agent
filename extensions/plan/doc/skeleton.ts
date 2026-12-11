/**
 * The skeleton a writer fills: the plan document as the table defines it.
 *
 * One heading per row, in the order a reviewer settles them, each followed by the specimen its body
 * may copy — so the shape arrives as a document to edit rather than as a clause to reconstruct.
 * Derived, never stored: a heading, a specimen and their order are `SECTION_TABLE`'s, so the
 * skeleton cannot drift from what `write` accepts.
 *
 * `enter` answers it, and `write` before the mode answers it too. It is a request's answer, never an
 * ambient hint: nothing here is shown to a writer who did not ask.
 *
 * Value-only: no I/O, nothing to await.
 */

import { SECTION_TABLE, type SectionRule } from "./sections.ts";

/** The one line a writer replaces with the plan's own short title. */
export const SKELETON_TITLE = "# <short title>";

/** One section's block: its heading, then the specimen a writer copies over. */
function sectionBlock(row: SectionRule): string {
	return `## ${row.title}\n${row.specimen}`;
}

/** The whole document, title through the last section, as the writer meets it. */
export function planSkeleton(): string {
	return [SKELETON_TITLE, ...SECTION_TABLE.map(sectionBlock)].join("\n\n");
}
