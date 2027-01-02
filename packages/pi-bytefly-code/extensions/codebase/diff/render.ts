/**
 * A parsed diff as page markup: one line per row, with the gutter, the sign, and
 * the hunk sections.
 *
 * The one part of a diff page with its own rule — the old and new sides are
 * highlighted as two documents per hunk, so the tokenizer carries state within a
 * hunk and never across the unchanged lines a hunk does not show.
 *
 * The classes it emits (`bf-diff-hunk`, `bf-diff-line`, and the `browse-diff-no` /
 * `browse-diff-sign` pair) are the page's stylesheet's, and a page that serves a
 * diff supplies those rules. The gutter is the comparison's alone: a whole file is
 * not a diff, and its body is `codebase/page/file.ts` — one counted column, no
 * sign. Loading this module loads `lib/base/highlight.ts`, which is why a
 * registration graph imports `modes.ts` or `status.ts` instead of the barrel.
 */

import { escapeHtml } from "@gavin-hu/pi-bytefly/lib/base/escape.ts";
import { highlightLines, type HighlightLanguage } from "@gavin-hu/pi-bytefly/lib/base/highlight.ts";
import { createBudget, HIGHLIGHT_PLAIN_NOTE, type ScanBudget } from "@gavin-hu/pi-bytefly/lib/base/highlight-scan.ts";
import type { DiffLine } from "./parse.ts";

/**
 * The inner HTML per diff line. Hunk bodies are highlighted by rebuilding the
 * old side (context + deleted) and the new side (context + added), so the
 * tokenizer carries state within a hunk; meta, hunk, and note lines stay plain.
 * State does not cross hunks, since the unchanged lines between them are absent.
 *
 * One budget is shared by both sides of every hunk: a pass that runs out is a whole diff in plain,
 * not a highlighted hunk above a plain one.
 */
function highlightDiffText(lines: DiffLine[], language: HighlightLanguage | undefined, budget: ScanBudget): string[] {
	if (!language) return lines.map((line) => escapeHtml(line.text));
	const out: string[] = new Array(lines.length);
	let index = 0;
	while (index < lines.length) {
		const kind = lines[index].kind;
		if (kind !== "ctx" && kind !== "add" && kind !== "del") {
			out[index] = escapeHtml(lines[index].text);
			index++;
			continue;
		}
		const start = index;
		const oldDoc: string[] = [];
		const newDoc: string[] = [];
		while (index < lines.length) {
			const body = lines[index].kind;
			if (body !== "ctx" && body !== "add" && body !== "del") break;
			if (body === "ctx") {
				oldDoc.push(lines[index].text);
				newDoc.push(lines[index].text);
			} else if (body === "add") {
				newDoc.push(lines[index].text);
			} else {
				oldDoc.push(lines[index].text);
			}
			index++;
		}
		const oldHtml = highlightLines(oldDoc, language, budget);
		const newHtml = highlightLines(newDoc, language, budget);
		let oldIndex = 0;
		let newIndex = 0;
		for (let cursor = start; cursor < index; cursor++) {
			const body = lines[cursor].kind;
			if (body === "ctx") {
				out[cursor] = newHtml[newIndex];
				newIndex++;
				oldIndex++;
			} else if (body === "add") {
				out[cursor] = newHtml[newIndex];
				newIndex++;
			} else {
				out[cursor] = oldHtml[oldIndex];
				oldIndex++;
			}
		}
	}
	return out;
}

/**
 * Options for {@link renderDiffLines}.
 */
export interface DiffRenderOptions {
	/** Steps the highlight pass may take; absent is the shared default, `1` is a case. */
	highlightSteps?: number;
	/** Prefix for each hunk section's id, so two files on one page cannot both draw `hunk-1`. */
	idPrefix?: string;
}

/**
 * Render unified-diff lines with a gutter and per-kind styling.
 *
 * The gutter is always the comparison's: two number columns and a sign. A whole file is not a
 * comparison, and its body is `codebase/page/file.ts`'s — one counted column, no sign.
 */
export function renderDiffLines(
	lines: DiffLine[],
	language?: HighlightLanguage,
	options: DiffRenderOptions = {},
): string {
	const budget = createBudget(options.highlightSteps);
	const html = highlightDiffText(lines, language, budget);
	const idPrefix = escapeHtml(options.idPrefix ?? "");
	// Every hunk is a section so its sticky header is bounded by its own body;
	// the section also gives the keyboard a stable, non-sticky scroll target.
	const out: string[] = [];
	let hunks = 0;
	let open = false;
	lines.forEach((line, index) => {
		if (line.kind === "hunk") {
			if (open) out.push("</span>");
			hunks += 1;
			out.push(`<span class="bf-diff-hunk" id="${idPrefix}hunk-${hunks}" data-hunk="${hunks}">`);
			open = true;
		}
		const sign = line.kind === "add" ? "+" : line.kind === "del" ? "-" : line.kind === "ctx" ? " " : "";
		const gutter = `<span class="browse-diff-no" aria-hidden="true">${line.oldNo ?? ""}</span><span class="browse-diff-no" aria-hidden="true">${line.newNo ?? ""}</span>`;
		const marker = `<span class="browse-diff-sign" aria-hidden="true">${sign}</span>`;
		out.push(
			`<span class="bf-code__line bf-diff-line bf-diff-line--${line.kind}">${gutter}${marker}${html[index]}</span>`,
		);
	});
	// A spent pass left every row plain, and one note inside the last hunk says why — the section
	// keeps its own body, so the note belongs to the diff rather than outside it.
	if (budget.spent && open)
		out.push(`<span class="bf-code__line bf-diff-line bf-note">${escapeHtml(HIGHLIGHT_PLAIN_NOTE)}</span>`);
	if (open) out.push("</span>");
	return out.join("");
}
