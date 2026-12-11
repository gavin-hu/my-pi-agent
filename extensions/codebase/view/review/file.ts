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

import { HIGHLIGHT_PLAIN_NOTE } from "../../../../lib/base/highlight-scan.ts";
import type { DiffLine } from "../../../../lib/surface/diff/parse.ts";
import { escapeHtml } from "../../../../lib/base/escape.ts";
import { renderFileBody } from "../../../../lib/surface/page/file.ts";
import { newHref } from "../../transport/review/links.ts";
import type { ReviewPreset, ReviewScope } from "../../diff/scope.ts";
import { renderReviewDocument } from "./page.ts";
import { wrapButton } from "../wrap.ts";
import { plural } from "../../../../lib/base/text.ts";

/**
 * Where the file view's way back lands: the page the reader left.
 *
 * A section index on the full review is the file's own section there; `focus` is the one-file page,
 * whose single section is 0 by construction. Two pages, two shapes, one field on the address — it says
 * where to go rather than restating what the linking page looked like.
 */
export type ReviewBack = { to: "focus" } | { to: "section"; index: number };

/** What the file view knows: the path, the text, and the comparison it came from. */
export interface ReviewFileView {
	/** The view's base inside the page, `/code/review`. */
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
	/** The line the address named, which the view marks and lands on. */
	line?: number;
	/** Where the way back goes; absent is the full review's first section, as before. */
	back?: ReviewBack;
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
			const shown = plural(input.lines.length, "line");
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
	// The way back is the review's own place vocabulary: the page the reader left, at the line they
	// were on. The hash is what `restorePlace` already parses, so the return trip needs no new code on
	// the page it returns to — only an address that names a section and a line.
	const back = input.back ?? { to: "section" as const, index: 0 };
	const section = back.to === "focus" ? 0 : back.index;
	const backHref = `${newHref(input.scope, input.preset, back.to === "focus" ? rel : undefined)}#rv-file-${section}${
		input.line === undefined ? "" : `:${input.line}`
	}`;
	return renderReviewDocument({
		base,
		subject: rel,
		facts: escapeHtml(input.repo),
		footer: input.comparison,
		// No panel, no control: a binary or empty file draws no rows to wrap, and a pressed button over
		// nothing is a claim the page cannot keep.
		...(code === undefined
			? {}
			: { controls: `<div class="bf-app__actions">${wrapButton({ id: "rv-wrap", pressed: wrap })}</div>` }),
		main: `  <p class="rv-side__back"><a class="bf-btn" id="rv-back" href="${escapeHtml(backHref)}">back to the review</a></p>
${note}  ${code?.html ?? ""}`,
	});
}
