/**
 * The file's facts and its outline: two parts of the rail a document has.
 *
 * The facts are one line on the pane's head, beside the breadcrumbs; the outline is the rail's
 * foot, under the tree. The facts are already formatted by the
 * page: this module decides only what the rail says and in what order, because the wording of a
 * number is the page's and a second copy of `formatSize` is how two places start disagreeing.
 *
 * Nothing here repeats the frame. The path is in the breadcrumbs, the footer and the `copy path`
 * control; the branch is the header's chip; a per-file `+N −M` is not available — the change index
 * carries the scope's totals and a set of paths, nothing finer — so the rail says `changed` and
 * stops. The outline appears only when there is enough of a document to be lost in, and its ids come
 * from the pass that wrote them.
 */

import { escapeHtml } from "../../../lib/kernel/core/escape.ts";
import type { MarkdownHeading } from "./markdown.ts";

/** What the rail says about the file, formatted by the page that knows how it words a number. */
export interface RailFacts {
	/** The kind as the page names it, e.g. `Markdown`. */
	kind: string;
	/** The size as the page formats it, e.g. `5.6 kB`. */
	size: string;
	/** Lines, when the kind was read as lines; a binary or an image has none to state. */
	lines?: number;
	/** When it was last written, as the page formats a date. */
	when: string;
	/** Whether the served tree has uncommitted changes to this path. */
	changed: boolean;
}

/** How many sections make an outline worth the room it takes: three is a document, not a manual. */
export const OUTLINE_MIN_HEADINGS = 4;

/** One trailing separator, so a line of facts reads as one line rather than a run of words. */
const SEP = `<span class="browse-facts__sep">·</span>`;

/** The file's facts, as the pane's head row says them: one line, escaped, separated by a middot. */
export function renderFileFacts(facts: RailFacts): string {
	const line = [escapeHtml(facts.kind), escapeHtml(facts.size)];
	if (facts.lines !== undefined) line.push(`${facts.lines} ${facts.lines === 1 ? "line" : "lines"}`);
	const state = facts.changed ? `<span class="browse-facts__state browse-facts__state--dirty">changed</span>` : "clean";
	return `<span>${line.join(SEP)}</span>${SEP}<span>${escapeHtml(facts.when)}</span>${SEP}${state}`;
}

/**
 * The outline for the rail's foot, or nothing at all when the document has too few sections to need
 * one. `undefined` rather than `""`: the frame draws the foot for anything it is handed, so an empty
 * string is a 17px band with a rule over it at the bottom of the rail.
 */
export function renderFileOutline(headings: readonly MarkdownHeading[]): string | undefined {
	return headings.length >= OUTLINE_MIN_HEADINGS ? renderOutline(headings) : undefined;
}

/** The sections, as links to the ids the renderer wrote. */
function renderOutline(headings: readonly MarkdownHeading[]): string {
	const items = headings
		.map(
			(heading) =>
				`<li><a class="bf-outline__link" href="#${escapeHtml(heading.id)}"><span class="bf-outline__label">${escapeHtml(heading.text)}</span></a></li>`,
		)
		.join("");
	return `<nav class="bf-outline" aria-label="On this page">
      <p class="bf-outline__title">On this page</p>
      <ol class="bf-outline__list">${items}</ol>
    </nav>`;
}
