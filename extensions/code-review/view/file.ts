/**
 * One file's whole text, as the review draws it.
 *
 * The diff shows the hunks; this shows the file they came from, so a line number a comment
 * names can be found here too. It is a reader: the kit's one numbered panel, unwrapped above the
 * phone width so a long line scrolls where it stands and wrapped below it, and the comparison it
 * belongs to named in the footer — the view of the review's own list, carrying a way back rather
 * than a way into another page.
 *
 * It serves its own small client (`file-client.ts`) because the review page's does the work of
 * a page that writes — comments, the place, the stream — and none of that belongs here.
 */

import { HIGHLIGHT_PLAIN_NOTE } from "../../../lib/kernel/core/highlight-scan.ts";
import type { DiffLine } from "../../../lib/surface/diff/parse.ts";
import { escapeHtml } from "../../../lib/kernel/core/escape.ts";
import { renderFileBody } from "../../../lib/surface/page/file.ts";
import { newHref } from "../links.ts";
import type { ReviewPreset, ReviewScope } from "../scope.ts";
import { renderReviewDocument } from "./page.ts";
import { wrapButton } from "./wrap.ts";

/** What the file view knows: the path, the text, and the comparison it came from. */
export interface ReviewFileView {
	/** The mount prefix, `/review`. */
	base: string;
	/** The comparison the review is showing, for the way back. */
	scope: ReviewScope;
	/** The preset naming that scope, so the way back lands on the same tab. */
	preset?: ReviewPreset;
	rel: string;
	/** The repository the file is read from, so the header says whose file this is. */
	repo: string;
	/** The comparison as the review page's footer names it. */
	comparison: string;
	lines: DiffLine[];
	/** The bytes are not text, so there is nothing to draw. */
	binary: boolean;
	/** The read hit its cap, so the file continues past the last line shown. */
	truncated: boolean;
	/** The file's whole line count; absent when the byte cap cut the read, so it is not known. */
	totalLines?: number;
}

/**
 * The sentences a file's state owes, in the order they are read.
 *
 * Binary, truncated and empty are exclusive — a binary file has no lines, and an empty one is
 * never truncated — so the three are one switch. A text file that was drawn may add one more: the
 * sentence a highlight pass that ran out of steps earns.
 */
function notesFor(input: ReviewFileView, plain: boolean): string[] {
	const notes: string[] = [];
	if (input.binary) notes.push("A binary file; there is no text to show.");
	else if (input.truncated) {
		// A read cut at the byte cap knows how much it showed and not how much there is.
		if (input.totalLines === undefined) {
			const shown = `${input.lines.length} line${input.lines.length === 1 ? "" : "s"}`;
			notes.push(`Showing the first ${shown} of a larger file.`);
		} else {
			const last = input.totalLines === 1 ? "line" : "lines";
			notes.push(`Showing the first ${input.lines.length} of ${input.totalLines} ${last}.`);
		}
	} else if (input.lines.length === 0) notes.push("This file is empty.");
	if (plain) notes.push(HIGHLIGHT_PLAIN_NOTE);
	return notes;
}

/** The document, ready to serve. */
export function renderReviewFile(input: ReviewFileView): string {
	const { base, rel } = input;
	// The body is the kit's one file panel, so this page reads a file exactly as the browse file page
	// does; the mode is picked here once and spent on the panel and its button, so the control cannot
	// contradict the lines. A file reads across the pane, so the page draws it wrapped.
	const wrap = true;
	const code =
		input.binary || input.lines.length === 0
			? undefined
			: renderFileBody({ rel, lines: input.lines.map((line) => line.text ?? "") }, { wrap });
	const notes = notesFor(input, code?.plain === true);
	const note = notes.map((sentence) => `  <p class="rv-file__note">${escapeHtml(sentence)}</p>\n`).join("");
	return renderReviewDocument({
		base,
		subject: rel,
		facts: escapeHtml(input.repo),
		footer: input.comparison,
		// No panel, no control: a binary or empty file draws no rows to wrap, and a pressed button over
		// nothing is a claim the page cannot keep.
		...(code === undefined ? {} : { controls: `<div class="bf-app__actions">${wrapButton({ pressed: wrap })}</div>` }),
		main: `  <p class="rv-side__back"><a class="bf-btn" id="rv-back" href="${escapeHtml(newHref(input.scope, input.preset))}">back to the review</a></p>
${note}  ${code?.html ?? ""}`,
	});
}
