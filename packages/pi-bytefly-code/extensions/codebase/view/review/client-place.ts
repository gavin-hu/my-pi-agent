/**
 * The review page's place: the cursor, the file in view, the headers' measured height, and the
 * scroll position the URL names.
 *
 * These are one capability because they share one state: `cursor` and `anchor` say which rows the
 * keys act on, `currentFile` says which file the rail marks and the spy writes, and `restoring`
 * keeps the first paints from overwriting the place the URL names. Where a row lands is the
 * reveal's; `expectedScroll` and the tail live there, because placement and the spy that names
 * the file measure one line. The rail filter and the hunk jumps live beside it in
 * `client-filter.ts`, sharing the same row helpers through the deps interfaces the composition
 * root builds.
 */

import { pageSource } from "@gavin-hu/pi-bytefly/lib/base/page-source.ts";
import { pathRef as pathRefImpl } from "@gavin-hu/pi-bytefly/lib/base/text.ts";
import { clipQuote as clipQuoteImpl } from "@gavin-hu/pi-bytefly/lib/surface/page/note/composer.ts";
import {
	byId as byIdImpl,
	nodeList as nodeListImpl,
	numberedRows as numberedRowsImpl,
	railFor as railForImpl,
	rowAnchor as rowAnchorImpl,
	rowAtCursor as rowAtCursorImpl,
	rowFor as rowForImpl,
	rowText as rowTextImpl,
	sectionFor as sectionForImpl,
	sections as sectionsImpl,
	visibleFiles as visibleFilesImpl,
	type Anchor,
	type Cursor,
	type RangeAnchor,
	type ReviewData,
	type ReviewDocument,
	type ReviewNode,
	type ReviewWindow,
	type SelectionResult,
} from "./client-state.ts";

// Page-scope bindings for spliced bodies: the host's transpiler rewrites imported call sites to
// namespaces the page never defines, while a local binding stays bare.
const byId = byIdImpl;
const clipQuote = clipQuoteImpl;
const nodeList = nodeListImpl;
const numberedRows = numberedRowsImpl;
const pathRef = pathRefImpl;
const railFor = railForImpl;
const rowAnchor = rowAnchorImpl;
const rowAtCursor = rowAtCursorImpl;
const rowFor = rowForImpl;
const rowText = rowTextImpl;
const sectionFor = sectionForImpl;
const sections = sectionsImpl;
const visibleFiles = visibleFilesImpl;

export interface ResizeHandle {
	observe(node: ReviewNode): void;
	disconnect(): void;
}

export interface PlaceDeps {
	doc: ReviewDocument;
	win: ReviewWindow;
	data: ReviewData;
	cursor: Cursor | null;
	anchor: RangeAnchor | null;
	currentFile: string | null;
	anchorNumber: ReviewNode | null;
	anchorRow: ReviewNode | null;
	restoring: boolean;
	headObserver: ResizeHandle | null;
	createResizeObserver?: ((handler: () => void) => ResizeHandle | null) | null;
	reveal(row: ReviewNode | null, keep?: boolean): void;
	syncViewFile(): void;
	fitTail(): void;
}

export function cursorRow(deps: Pick<PlaceDeps, "doc" | "cursor">): ReviewNode | null {
	return rowAtCursor(deps.doc, deps.cursor);
}

export function cursorAnchor(deps: Pick<PlaceDeps, "doc" | "cursor">): Anchor | null {
	return rowAnchor(cursorRow(deps));
}

/**
 * What the selection names, as the span a comment stores — or the sentence saying why it names
 * none. One side only: a rectangle across a removed and an added row names two different anchors,
 * and the page refuses rather than comment on a subset of what the reviewer highlighted.
 *
 * Takes the anchor paintSelection already read, so one paint derives it once; its other caller
 * (commentOnSelection) reads it here.
 */
export function selectionSpan(
	deps: Pick<PlaceDeps, "doc" | "data" | "cursor" | "anchor">,
	at?: Anchor | null,
): SelectionResult {
	const picked = at || rowAnchor(cursorRow(deps));
	if (!deps.cursor || !picked) return { refusal: "Select a line that is in the diff, then comment" };
	const single = { path: deps.cursor.path, line: picked.line, side: picked.side };
	if (!deps.anchor || deps.anchor.path !== deps.cursor.path || deps.anchor.row === deps.cursor.row)
		return { span: single };
	const rows = numberedRows(sectionFor(deps.doc, deps.cursor.path));
	const from = Math.min(deps.anchor.row, deps.cursor.row);
	const to = Math.max(deps.anchor.row, deps.cursor.row);
	const first = rowAnchor(rows[from] ?? null);
	const last = rowAnchor(rows[to] ?? null);
	if (!first || !last) return { span: single };
	if (first.side !== last.side) {
		return { refusal: "A range stays on one side of the diff — comment on the new side or the old" };
	}
	const text = rows
		.slice(from, to + 1)
		.map(rowText)
		.join("\n");
	const quote = clipQuote(text, deps.data.limits.quote);
	return {
		span: {
			path: deps.cursor.path,
			line: first.line,
			endLine: last.line,
			side: first.side,
			quote: quote.quote,
			clipped: quote.clipped,
		},
	};
}

/** The first numbered row of a file, or of the first visible file that has one. */
export function firstRowOf(
	deps: Pick<PlaceDeps, "doc">,
	path: string,
): { path: string; row: number; rows: ReviewNode[] } | null {
	const section = sectionFor(deps.doc, path);
	const rows = numberedRows(section);
	if (section && rows.length) return { path: section.getAttribute("data-path") ?? path, row: 0, rows: rows };
	const files = visibleFiles(deps.doc);
	for (let index = 0; index < files.length; index++) {
		const candidate = sectionFor(deps.doc, files[index] ?? "");
		const found = numberedRows(candidate);
		if (found.length) return { path: files[index] ?? "", row: 0, rows: found };
	}
	return null;
}

/**
 * Mark the gutter span the bar's ref names, so the number in the bar is the number on the row.
 *
 * A surviving row carries two numbers and anchors to the new one, so a click on the old column
 * would otherwise show a ref matching no number under the pointer. The other column then says what
 * it is and what a press on it names; the mark and those titles move with every pick.
 */
export function markAnchor(
	deps: Pick<PlaceDeps, "anchorNumber" | "anchorRow">,
	row: ReviewNode | null,
	at: Anchor | null,
): void {
	const previousNumber = deps.anchorNumber;
	const previousRow = deps.anchorRow;
	if (previousNumber) previousNumber.removeAttribute("data-anchor");
	if (previousRow) {
		const was = previousRow.querySelectorAll(".browse-diff-no");
		for (let index = 0; index < was.length; index++) {
			const number = was[index];
			if (number) number.removeAttribute("title");
		}
	}
	deps.anchorNumber = null;
	deps.anchorRow = null;
	if (!row || !at) return;
	const numbers = row.querySelectorAll(".browse-diff-no");
	const wanted = numbers[at.side === "old" ? 0 : 1];
	if (!wanted || (wanted.textContent ?? "").trim() === "") return;
	wanted.setAttribute("data-anchor", "true");
	deps.anchorNumber = wanted;
	deps.anchorRow = row;
	const other = numbers[at.side === "old" ? 1 : 0];
	const otherNumber = other ? (other.textContent ?? "").trim() : "";
	// Only where the two numberings differ: on a hunk that moves nothing the old number says nothing.
	if (otherNumber !== "" && otherNumber !== String(at.line)) {
		other.title = "old line " + otherNumber + " — this line survives, so the comment names new line " + at.line;
	}
}

/**
 * The box that scrolls the rail: the nearest ancestor whose own overflow makes it one.
 *
 * The shell owns the scroll, and it owns two boxes for it: above the fold the rail's list scrolls
 * (.bf-rail__list), and in the band the sidebar itself does. A page class names neither, so the
 * page finds the box by walking up from the row it wants to show; a box whose scrollHeight exceeds
 * its clientHeight is a scroller, and one that merely says overflow: auto is not.
 */
export function railBox(deps: Pick<PlaceDeps, "win">, row: ReviewNode): ReviewNode | null {
	for (let node = row.parentNode; node && node.nodeType === 1; node = node.parentNode) {
		const overflow = deps.win.getComputedStyle(node).overflowY;
		if ((overflow === "auto" || overflow === "scroll") && node.scrollHeight > node.clientHeight) return node;
	}
	return null;
}

/** The rail's own scroll follows the place: a key move brings its row into the rail's box. */
export function scrollRailTo(deps: Pick<PlaceDeps, "doc" | "win">, path: string): void {
	const row = railFor(deps.doc, path);
	const box = row ? railBox(deps, row) : null;
	if (!box || !row) return;
	const rect = row.getBoundingClientRect();
	const bounds = box.getBoundingClientRect();
	if (rect.top < bounds.top) box.scrollTop += rect.top - bounds.top;
	else if (rect.bottom > bounds.bottom) box.scrollTop += rect.bottom - bounds.bottom;
}

/** The rail's current mark, from the file in view; the cursor never moves from here. */
export function paintRail(deps: Pick<PlaceDeps, "doc" | "currentFile">): void {
	nodeList(deps.doc, ".cb-rail-row").forEach(function (row) {
		row.setAttribute("aria-current", row.getAttribute("data-path") === deps.currentFile ? "true" : "false");
	});
}

/**
 * How far the bar reaches up from a box's bottom edge, plus the gap it wants above itself.
 * Measured rather than fixed, because the bar's height follows its ref: 45px at 1440 wide and
 * 61 at 600. A closed bar reaches nowhere, and 0 is how a caller knows there is nothing to
 * reserve.
 */
export function barClearance(deps: Pick<PlaceDeps, "doc">, edgeBottom: number): number {
	const bar = byId(deps.doc, "rv-selbar");
	if (!bar || bar.getAttribute("data-open") !== "true") return 0;
	return Math.max(0, edgeBottom - bar.getBoundingClientRect().top) + 8;
}

/**
 * Reserve the bar's height under the diff while the bar is open, so the file's last rows can be
 * scrolled above it instead of being read through it. The pair the pinned head already uses: the
 * measurement here, the rule in the sheet, and one property joining the two.
 */
export function fitBarInset(deps: Pick<PlaceDeps, "doc">): void {
	const main = byId(deps.doc, "rv-main");
	if (!main) return;
	const clearance = barClearance(deps, main.getBoundingClientRect().bottom);
	if (clearance > 0) main.style.setProperty("--rv-bar-inset", clearance + "px");
	else main.style.removeProperty("--rv-bar-inset");
}

/** Both measurements follow the viewport: the heads' height, how far the bar reaches, and the tail. */
export function remeasure(deps: PlaceDeps): void {
	measureHeads(deps);
	fitBarInset(deps);
	deps.fitTail();
}

/**
 * Each head's measured height, written to the diff kit's own --diff-head-h lever on the section:
 * the hunk rows beneath it read it as their scroll-margin-top, so a jump clears the pinned head.
 */
export function measureHeads(deps: Pick<PlaceDeps, "doc">): void {
	sections(deps.doc).forEach(function (section) {
		const head = section.querySelector(".rv-file__head");
		const height = head && head.offsetHeight;
		if (height) section.style.setProperty("--diff-head-h", height + "px");
	});
}

export function observeHeads(deps: PlaceDeps): void {
	const create = deps.createResizeObserver;
	if (!create) return;
	if (deps.headObserver) deps.headObserver.disconnect();
	const observer = create(function () {
		measureHeads(deps);
	});
	if (!observer) return;
	deps.headObserver = observer;
	sections(deps.doc).forEach(function (section) {
		const head = section.querySelector(".rv-file__head");
		if (head) observer.observe(head);
	});
}

/**
 * The place as state: the hash names the file and, when there is one, the cursor's line.
 * Replace rather than push, so a key move does not leave one history entry per line.
 */
export function writePlace(deps: PlaceDeps): void {
	// The head's whole-file link is the place as an address too, and it moves with the cursor.
	deps.syncViewFile();
	let hash = "";
	if (deps.cursor) {
		const at = cursorAnchor(deps);
		const section = sectionFor(deps.doc, deps.cursor.path);
		const index = section ? sections(deps.doc).indexOf(section) : -1;
		if (at && index >= 0) hash = "#rv-file-" + index + ":" + at.line;
	} else if (deps.currentFile) {
		const fileSection = sectionFor(deps.doc, deps.currentFile);
		const fileIndex = fileSection ? sections(deps.doc).indexOf(fileSection) : -1;
		if (fileIndex >= 0) hash = "#rv-file-" + fileIndex;
	}
	if (!hash || deps.win.location.hash === hash) return;
	try {
		deps.win.history.replaceState(null, "", hash);
	} catch (error) {
		deps.win.location.hash = hash;
	}
}

/**
 * Restore the place a reload or a re-render left in the URL. Only where it still exists: a
 * line that is gone falls back to its file's first numbered row, and a file the render no
 * longer holds falls back to the first rendered section.
 */
export function restorePlace(deps: PlaceDeps): void {
	const match = /^#rv-file-(\d+)(?::(\d+))?$/.exec(deps.win.location.hash || "");
	let index = match ? Number(match[1]) : -1;
	let line = match && match[2] ? Number(match[2]) : null;
	// A crossing from the tree names its line in the query, because a fragment cannot be sent: the same
	// place, read only where the hash names no section (#1640).
	const asked = match ? 0 : Number(new URLSearchParams(deps.win.location.search).get("line") || "");
	if (asked > 0) {
		index = 0;
		line = asked;
	}
	const all = sections(deps.doc);
	const section = index >= 0 && index < all.length ? all[index] : null;
	if (!section) {
		// A render that dropped the hashed file falls back to the first section rather than
		// leaving a hash that names nothing.
		if (all.length) deps.currentFile = all[0]?.getAttribute("data-path") ?? null;
		deps.restoring = false;
		paintSelection(deps, false);
		writePlace(deps);
		return;
	}
	const path = section.getAttribute("data-path") ?? "";
	deps.currentFile = path;
	deps.cursor = null;
	deps.anchor = null;
	if (line) {
		const row = rowFor(deps.doc, path, line, "new") || rowFor(deps.doc, path, line, "old");
		if (row) {
			const at = numberedRows(section).indexOf(row);
			if (at >= 0) deps.cursor = { path: path, row: at };
		}
		if (!deps.cursor) {
			const rows = numberedRows(section);
			if (rows.length) deps.cursor = { path: path, row: 0 };
		}
	}
	deps.restoring = false;
	paintSelection(deps, Boolean(deps.cursor));
	deps.reveal(cursorRow(deps));
	scrollRailTo(deps, deps.currentFile ?? path);
	writePlace(deps);
}

/** Paint the cursor (and its range), the rail's current file, and the bar's ref. */
export function paintSelection(deps: PlaceDeps, focus: boolean): void {
	sections(deps.doc).forEach(function (section) {
		const path = section.getAttribute("data-path") ?? "";
		const rows = numberedRows(section);
		let from = -1;
		let to = -1;
		if (deps.cursor && deps.cursor.path === path) {
			from = deps.cursor.row;
			to = deps.cursor.row;
			if (deps.anchor && deps.anchor.path === path) {
				from = Math.min(deps.anchor.row, deps.cursor.row);
				to = Math.max(deps.anchor.row, deps.cursor.row);
			}
		}
		for (let index = 0; index < rows.length; index++) {
			const row = rows[index];
			if (row) row.setAttribute("data-picked", index >= from && index <= to ? "true" : "false");
		}
	});
	paintRail(deps);
	const bar = byId(deps.doc, "rv-selbar");
	if (!bar) return;
	const row = cursorRow(deps);
	const at = rowAnchor(row);
	if (!deps.cursor || !at || !row) {
		markAnchor(deps, null, null);
		bar.setAttribute("data-open", "false");
		fitBarInset(deps);
		return;
	}
	markAnchor(deps, row, at);
	const picked = selectionSpan(deps, at);
	// A selection that names no span — two sides of a removed-and-added pair — shows the cursor's own line, and
	// the title says why the range is not one: the press that comments refuses with the same words.
	const ref = picked.span
		? pathRef(picked.span.path, picked.span.line, picked.span.endLine, picked.span.side === "old" ? "old" : undefined)
		: pathRef(deps.cursor.path, at.line, undefined, at.side === "old" ? "old" : undefined);
	const refNode = byId(deps.doc, "rv-selbar-ref");
	if (!refNode) return;
	refNode.title = picked.refusal || "";
	refNode.textContent = ref;
	refNode.setAttribute("data-ref", ref);
	bar.setAttribute("data-open", "true");
	// After the open: the bar's box is what the inset is measured from, and a closed bar has none.
	fitBarInset(deps);
	if (focus) {
		// The row is the focus target: tabindex="-1" keeps it out of the tab order, and the
		// focus ring tells a keyboard reader which line the next key acts on.
		row.setAttribute("tabindex", "-1");
		try {
			row.focus({ preventScroll: true });
		} catch (error) {
			row.focus();
		}
	}
}

/** Put the cursor on one row, clearing or keeping the range anchor; place on the reading line. */
export function placeCursor(deps: PlaceDeps, path: string, row: number, extend: boolean, place?: boolean): void {
	if (!extend) deps.anchor = null;
	else if (!deps.anchor && deps.cursor && deps.cursor.path === path) {
		deps.anchor = { path: path, row: deps.cursor.row };
	}
	deps.cursor = { path: path, row: row };
	deps.currentFile = path;
	followCursor(deps, path, place);
}

/**
 * Paint what the cursor now means and write the place.
 *
 * One tail for every cursor change: a caller that moves the cursor and paints it by hand — the
 * shift-click in the keys module — would otherwise skip the hash, and a reload would land on
 * the line the reader had before the click. A hunk jump places the row on the reading line; a
 * key move or a click keeps it where it is while it stays inside its band.
 */
export function followCursor(deps: PlaceDeps, path: string, place?: boolean): void {
	paintSelection(deps, true);
	deps.reveal(cursorRow(deps), !place);
	scrollRailTo(deps, path);
	writePlace(deps);
}

/** Move one numbered row, crossing into the next or previous visible file at an end. */
export function moveCursor(deps: PlaceDeps, step: number, extend: boolean): void {
	const files = visibleFiles(deps.doc);
	if (!files.length) return;
	if (!deps.cursor) {
		const preferred = deps.currentFile && files.indexOf(deps.currentFile) >= 0 ? deps.currentFile : (files[0] ?? "");
		const start = firstRowOf(deps, preferred);
		if (start) placeCursor(deps, start.path, step > 0 ? 0 : start.rows.length - 1, false);
		return;
	}
	const rows = numberedRows(sectionFor(deps.doc, deps.cursor.path));
	if (extend) {
		const extended = Math.max(0, Math.min(rows.length - 1, deps.cursor.row + step));
		deps.anchor =
			deps.anchor && deps.anchor.path === deps.cursor.path
				? deps.anchor
				: { path: deps.cursor.path, row: deps.cursor.row };
		placeCursor(deps, deps.cursor.path, extended, true);
		return;
	}
	const next = deps.cursor.row + step;
	if (next >= 0 && next < rows.length) {
		placeCursor(deps, deps.cursor.path, next, false);
		return;
	}
	let at = files.indexOf(deps.cursor.path);
	if (at < 0) at = step > 0 ? -1 : files.length;
	for (let index = at + (step > 0 ? 1 : -1); index >= 0 && index < files.length; index += step > 0 ? 1 : -1) {
		const file = files[index] ?? "";
		const target = numberedRows(sectionFor(deps.doc, file));
		if (target.length) {
			placeCursor(deps, file, step > 0 ? 0 : target.length - 1, false);
			return;
		}
	}
}

export function clearSelection(deps: PlaceDeps): void {
	deps.cursor = null;
	deps.anchor = null;
	paintSelection(deps, false);
	writePlace(deps);
}

/** A save closes the composer; the cursor is where the reviewer was, so focus goes back to it. */
export function focusCursor(deps: PlaceDeps): void {
	if (cursorRow(deps)) paintSelection(deps, true);
}

export const REVIEW_PLACE_JS = [
	cursorRow,
	cursorAnchor,
	selectionSpan,
	firstRowOf,
	markAnchor,
	railBox,
	scrollRailTo,
	paintRail,
	barClearance,
	fitBarInset,
	remeasure,
	measureHeads,
	observeHeads,
	writePlace,
	restorePlace,
	paintSelection,
	placeCursor,
	followCursor,
	moveCursor,
	clearSelection,
	focusCursor,
]
	.map(pageSource)
	.join("\n\n");
