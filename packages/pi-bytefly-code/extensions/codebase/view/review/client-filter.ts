/**
 * The review rail's filter and the hunk jumps.
 *
 * The filter is the rail's own narrowing — one press pair, the count that speaks for the scope,
 * and the note that explains an empty rail — while the hunk jumps step the cursor across the
 * visible files' change heads. Both read the rail's visible rows and the place's cursor through
 * the deps interface the composition root builds, so they stay apart from the place's own paint
 * without a second copy of who is visible or where the cursor stands.
 */

import { pageSource } from "@gavin-hu/pi-bytefly/lib/base/page-source.ts";
import { readingLine as readingLineImpl } from "./client-reveal.ts";
import {
	byId as byIdImpl,
	commentsFor as commentsForImpl,
	nodeList as nodeListImpl,
	numberedRows as numberedRowsImpl,
	reviewedSet as reviewedSetImpl,
	rowAnchor as rowAnchorImpl,
	sectionFor as sectionForImpl,
	sections as sectionsImpl,
	splitPath as splitPathImpl,
	visibleFiles as visibleFilesImpl,
	type Cursor,
	type ReviewData,
	type ReviewDocument,
	type ReviewNode,
} from "./client-state.ts";

// Page-scope bindings for spliced bodies: the host's transpiler rewrites imported call sites to
// namespaces the page never defines, while a local binding stays bare.
const byId = byIdImpl;
const commentsFor = commentsForImpl;
const nodeList = nodeListImpl;
const numberedRows = numberedRowsImpl;
const readingLine = readingLineImpl;
const reviewedSet = reviewedSetImpl;
const rowAnchor = rowAnchorImpl;
const sectionFor = sectionForImpl;
const sections = sectionsImpl;
const splitPath = splitPathImpl;
const visibleFiles = visibleFilesImpl;

export interface FilterDeps {
	doc: ReviewDocument;
	data: ReviewData;
	cursor: Cursor | null;
	currentFile: string | null;
	cursorRow(): ReviewNode | null;
	placeCursor(path: string, row: number, extend: boolean, place?: boolean): void;
	toast(message: string): void;
}

/** The rail rows the current filter shows, and what the filter is. */
export function visibleState(deps: Pick<FilterDeps, "doc" | "data">): {
	text: string;
	only: boolean;
	shown: number;
	total: number;
} {
	const text = (byId(deps.doc, "cb-filter")?.value ?? "").trim().toLowerCase();
	const only = byId(deps.doc, "cb-filter-mode-commented")?.getAttribute("aria-pressed") === "true";
	let shown = 0;
	nodeList(deps.doc, ".cb-rail-row").forEach(function (row) {
		const path = row.getAttribute("data-path") ?? "";
		let match = text === "" || path.toLowerCase().indexOf(text) >= 0;
		if (only) match = match && commentsFor(deps.data, path).length > 0;
		row.hidden = !match;
		if (match) shown += 1;
	});
	return { text: text, only: only, shown: shown, total: nodeList(deps.doc, ".cb-rail-row").length };
}

/**
 * How far the review has got, in the rail's head — the one place the page prints it, and the
 * reason the footer no longer does. Marking a file reaches this through paintChrome, which is
 * where the page repaints state; the filter does not, because it changes what is shown while this
 * counts the whole review.
 */
export function paintProgress(deps: Pick<FilterDeps, "doc" | "data">): void {
	const progress = byId(deps.doc, "cb-progress");
	if (!progress) return;
	progress.textContent = reviewedSet(deps.data).size + " of " + deps.data.files + " reviewed";
}

/**
 * Narrowing is the rail's business: the rows hide, the diff keeps every section, and the
 * rail and the pane both say what the narrower index leaves out.
 */
export function filtered(deps: Pick<FilterDeps, "doc" | "data">): void {
	const state = visibleState(deps);
	// The count speaks for the scope, the note for the rail: a focused page draws one row of a
	// two-file scope, and both numbers are then true of something the reader can see.
	const count = byId(deps.doc, "cb-count");
	if (count) count.textContent = state.shown + " of " + deps.data.files + " files";
	const empty = byId(deps.doc, "rv-rail-empty");
	if (empty) {
		const none = (deps.data.comments || []).length === 0;
		// A focused page draws one file of a larger scope, so the rail can be empty for a reason no filter
		// explains: the comments exist, on files this page does not draw. Say that, and name the control that
		// shows this file again, instead of blaming a filter the reader never typed.
		const focused = state.total < (deps.data.files ?? 0);
		const message =
			state.shown > 0 || state.total === 0
				? ""
				: state.text !== ""
					? 'No files match "' + state.text + '"'
					: state.only && none
						? "No comments on this review yet"
						: state.only && focused
							? "No comments in this file — clear Commented to see it"
							: "";
		empty.hidden = message === "";
		const emptyText = byId(deps.doc, "rv-rail-empty-text");
		if (emptyText) emptyText.textContent = message;
	}
	const note = byId(deps.doc, "rv-filter-note");
	if (note) {
		const active = state.text !== "" || state.only;
		note.hidden = !active;
		const noteText = byId(deps.doc, "rv-filter-note-text");
		if (noteText) {
			noteText.textContent =
				"Showing " +
				state.shown +
				" of " +
				state.total +
				" files" +
				(state.text !== "" ? ' · filter "' + state.text + '"' : "") +
				(state.only ? " · only commented" : "");
		}
	}
}

/** Clear both halves of the filter, then put the cursor back where it was typed. */
export function clearFilter(deps: Pick<FilterDeps, "doc" | "data">): void {
	const filter = byId(deps.doc, "cb-filter");
	if (filter) filter.value = "";
	pressView(deps.doc, false);
	filtered(deps);
	if (filter) filter.focus();
}

/** The rail's narrowing is one fact with two halves, so one press pair owns both segments. */
export function pressView(doc: ReviewDocument, only: boolean): void {
	byId(doc, "cb-filter-mode-all")?.setAttribute("aria-pressed", String(!only));
	byId(doc, "cb-filter-mode-commented")?.setAttribute("aria-pressed", String(only));
}

/** The visible files' hunk heads, in the order the page draws them — the same universe a move crosses. */
export function hunks(deps: Pick<FilterDeps, "doc">): ReviewNode[] {
	const out: ReviewNode[] = [];
	visibleFiles(deps.doc).forEach(function (path) {
		const section = sectionFor(deps.doc, path);
		if (!section) return;
		const heads = section.querySelectorAll(".bf-diff-line--hunk");
		for (let index = 0; index < heads.length; index++) {
			const head = heads[index];
			if (head) out.push(head);
		}
	});
	return out;
}

/** The row a hunk lands on: its first changed line, else its first numbered row. */
export function hunkRow(head: ReviewNode): ReviewNode | null {
	let first: ReviewNode | null = null;
	let node = head.nextElementSibling;
	while (node && !(node.classList && node.classList.contains("bf-diff-line--hunk"))) {
		if (node.classList && node.classList.contains("bf-diff-line") && rowAnchor(node)) {
			if (!first) first = node;
			if (node.classList.contains("bf-diff-line--add") || node.classList.contains("bf-diff-line--del")) return node;
		}
		node = node.nextElementSibling;
	}
	return first;
}

/**
 * The hunk the place is in: the cursor's when there is one, else the last hunk above the reading
 * line. A remembered place is what makes the next press monotonic — a jump the viewport cannot
 * complete would otherwise re-pick the same hunk forever.
 */
export function hunkIndex(deps: FilterDeps, heads: ReviewNode[]): number {
	const row = deps.cursorRow();
	let index: number;
	if (row) {
		let at = -1;
		for (index = 0; index < heads.length; index++) {
			const head = heads[index];
			if (head && (head.compareDocumentPosition(row) & 4) !== 0) at = index;
			else break;
		}
		return at;
	}
	const main = byId(deps.doc, "rv-main");
	const section = sectionFor(deps.doc, deps.currentFile ?? "") || sections(deps.doc)[0] || null;
	if (!main || !section) return heads.length - 1;
	const line = readingLine(main, section);
	let above = -1;
	for (index = 0; index < heads.length; index++) {
		const head = heads[index];
		if (head && head.getBoundingClientRect().top <= line) above = index;
		else break;
	}
	return above;
}

/**
 * Step to the next or previous hunk and move the place with it: the cursor lands on the hunk's
 * first changed row, so the hash, a reload and the rail all follow the jump and Enter comments on
 * the change the reader just reached. Within one file when the caller asks for it; a press past
 * either end says so rather than leaving a dead key.
 */
export function moveHunk(deps: FilterDeps, step: number, inFile: boolean): void {
	let heads = hunks(deps);
	if (heads.length === 0) return;
	const path = (deps.cursor && deps.cursor.path) || deps.currentFile || "";
	if (inFile) {
		const section = sectionFor(deps.doc, path);
		heads = heads.filter(function (head) {
			return head.closest(".rv-file") === section;
		});
		if (heads.length === 0) {
			deps.toast("No changes in " + splitPath(path).name);
			return;
		}
	}
	const target = hunkIndex(deps, heads) + step;
	if (target < 0 || target >= heads.length) {
		deps.toast(inFile ? "No more changes in " + splitPath(path).name : "No more changes");
		return;
	}
	const head = heads[target];
	if (!head) return;
	const row = hunkRow(head);
	if (!row) return;
	const home = row.closest(".rv-file");
	if (!home) return;
	const index = numberedRows(home).indexOf(row);
	if (index < 0) return;
	deps.placeCursor(home.getAttribute("data-path") ?? "", index, false, true);
}

export const REVIEW_FILTER_JS = [
	visibleState,
	paintProgress,
	filtered,
	clearFilter,
	pressView,
	hunks,
	hunkRow,
	hunkIndex,
	moveHunk,
]
	.map(pageSource)
	.join("\n\n");
