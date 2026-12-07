/**
 * The file rail: what the file is, and — for a document — where its sections are.
 *
 * Two lines of facts and one list, which is the whole rail. The facts are already formatted by the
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

/** The rail for one file: its facts, then its outline when it has enough sections to need one. */
export function renderFileRail(facts: RailFacts, headings: readonly MarkdownHeading[]): string {
	const line = [escapeHtml(facts.kind), escapeHtml(facts.size)];
	if (facts.lines !== undefined) line.push(`${facts.lines} ${facts.lines === 1 ? "line" : "lines"}`);
	const state = facts.changed
		? `<span class="browse-facts__state browse-facts__state--dirty">changed</span>`
		: "clean";
	const outline = headings.length >= OUTLINE_MIN_HEADINGS ? renderOutline(headings) : "";
	return `<aside class="bf-panel browse-rail" aria-label="File">
    <div class="browse-facts">
      <p>${line.join(SEP)}</p>
      <p class="browse-facts__when">${escapeHtml(facts.when)}${SEP}${state}</p>
    </div>
    ${outline}
  </aside>`;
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
