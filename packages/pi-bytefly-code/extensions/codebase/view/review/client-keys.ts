/**
 * The review page's wiring: the controls, the two document handlers, and the keys.
 *
 * The map comes from the codebase shell's one key vocabulary, the same rows its sheet prints;
 * the handler only looks a key up and acts on it. Nothing here owns state: every mutable value
 * is read and written through `KeysDeps`, and the other capabilities' rules arrive as callbacks
 * built by the composition root, so the key and click rules are driven by a unit suite.
 */

import { pageSource } from "@gavin-hu/pi-bytefly/lib/base/page-source.ts";
import { pathRef } from "@gavin-hu/pi-bytefly/lib/base/text.ts";
import { typing } from "@gavin-hu/pi-bytefly/lib/surface/page/client/keys.ts";
import { keyRoute, peelEscape } from "@gavin-hu/pi-bytefly/lib/surface/page/note/keys.ts";
import { keyAction, keysFor } from "../../shell/keys.ts";
import { BROWSE, switchHref } from "../../shell/views.ts";
import { pressView } from "./client-filter.ts";
import {
	byId,
	nodeList,
	numberedRows,
	reviewedSet,
	sections,
	type Cursor,
	type RangeAnchor,
	type ReviewData,
	type ReviewDocument,
	type ReviewEvent,
	type ReviewNode,
	type ReviewWindow,
} from "./client-state.ts";

export interface ReviewKeyRow {
	key: string;
	action: string;
	modifier?: string;
}

/** The map, in the shape the page's handler looks up: one row per key the review answers. */
export const REVIEW_KEY_ROWS: readonly ReviewKeyRow[] = keysFor("review").map(function (row) {
	return {
		key: row.key,
		action: row.action,
		...(row.modifier === undefined ? {} : { modifier: row.modifier }),
	};
});

/** The address the view switch leads to: the same door the tree's own button prints. */
export const BROWSE_HREF = switchHref(BROWSE);

export interface MediaQuery {
	matches: boolean;
	addEventListener?: (type: string, run: () => void) => void;
	addListener?: (run: () => void) => void;
}

export interface KeysDeps {
	doc: ReviewDocument;
	win: ReviewWindow;
	data: ReviewData;
	cursor: Cursor | null;
	anchor: RangeAnchor | null;
	currentFile: string | null;
	keyRows: readonly ReviewKeyRow[];
	browseHref: string;
	syncSide(panel: ReviewNode | null, query: MediaQuery | null): void;
	codeWrap(options: {
		button: ReviewNode | null;
		panels: ReviewNode[];
		store: { get(key: string): string | null; set(key: string, value: string): void };
		key: string;
		narrow: MediaQuery | null;
	}): void;
	paintSelection(focus: boolean): void;
	writePlace(): void;
	followCursor(path: string, place?: boolean): void;
	placeCursor(path: string, row: number, extend: boolean, place?: boolean): void;
	moveCursor(step: number, extend: boolean): void;
	moveHunk(step: number, inFile: boolean): void;
	clearSelection(): void;
	commentOnSelection(): void;
	openSend(): void;
	closeSend(): void;
	sendNow(): void;
	markReviewed(path: string, reviewed: boolean): void;
	filtered(): void;
	clearFilter(): void;
	cancelComposer(wrap: ReviewNode): void;
	toast(message: string): void;
	byId: typeof byId;
	keyAction: typeof keyAction;
	keyRoute: typeof keyRoute;
	nodeList: typeof nodeList;
	numberedRows: typeof numberedRows;
	pathRef: typeof pathRef;
	peelEscape: typeof peelEscape;
	pressView: typeof pressView;
	reviewedSet: typeof reviewedSet;
	sections: typeof sections;
	typing: typeof typing;
}

/** The one lookup: the event's key against the map, chords first, and an unmodified press never reaching a chord. */
/** The lookup under the name the review suites import; both clients share `keyAction`. */
export const pageKeyAction = keyAction;

/** Enter acts on the cursor only when the page or a diff row has focus, never on a control. */
export function actsOnCursor(doc: ReviewDocument, target: ReviewNode | null | undefined): boolean {
	if (!target || target === doc.body) return true;
	if (target.id === "rv-main") return true;
	return !!(target.classList && target.classList.contains("bf-diff-line"));
}

export function copyAll(deps: Pick<KeysDeps, "doc" | "win" | "data" | "toast" | "pathRef">): void {
	// The one reference body the bar, a thread and the dialog print, so an old-side line and a span
	// copy the anchor the page itself would name — never a hand-joined rel:line.
	const text = (deps.data.comments || [])
		.map(function (comment) {
			const ref = pathRefOf(deps, comment);
			return ref + "\n" + comment.body;
		})
		.join("\n\n");
	const done = function () {
		deps.toast(text ? "Copied every comment as Markdown" : "No comments yet");
	};
	try {
		const clipboard = deps.win.navigator?.clipboard;
		if (!clipboard) {
			deps.toast("The clipboard is blocked here");
			return;
		}
		clipboard.writeText(text || "no comments yet").then(done, done);
	} catch (error) {
		deps.toast("The clipboard is blocked here");
	}
}

function pathRefOf(
	deps: Pick<KeysDeps, "pathRef">,
	comment: { rel: string; line: number; endLine?: number; side: string },
): string {
	return deps.pathRef(comment.rel, comment.line, comment.endLine, comment.side === "old" ? "old" : undefined);
}

export function selectionCopy(deps: Pick<KeysDeps, "doc" | "win" | "toast" | "byId">): void {
	const refNode = deps.byId(deps.doc, "rv-selbar-ref");
	const ref = refNode ? (refNode.getAttribute("data-ref") ?? "") : "";
	const done = function () {
		deps.toast("Copied " + ref);
	};
	try {
		const clipboard = deps.win.navigator?.clipboard;
		if (!clipboard) {
			deps.toast(ref);
			return;
		}
		clipboard.writeText(ref).then(done, done);
	} catch (error) {
		deps.toast(ref);
	}
}

export function gutterClick(deps: KeysDeps, event: ReviewEvent): void {
	const gutter = event.target?.closest ? event.target.closest(".browse-diff-no") : null;
	if (!gutter) return;
	// A click on a gutter is a selection: the row it belongs to becomes the cursor.
	const section = gutter.closest(".rv-file");
	if (!section) return;
	const path = section.getAttribute("data-path") ?? "";
	const row = gutter.closest(".bf-diff-line");
	const index = row ? deps.numberedRows(section).indexOf(row) : -1;
	if (index < 0) return;
	if (event.shiftKey && deps.cursor && deps.cursor.path === path) {
		deps.anchor = deps.anchor && deps.anchor.path === path ? deps.anchor : { path: path, row: deps.cursor.row };
		deps.cursor = { path: path, row: index };
		deps.currentFile = path;
		deps.followCursor(path);
	} else {
		deps.placeCursor(path, index, false);
	}
}

export function reviewedClick(deps: Pick<KeysDeps, "markReviewed">, reviewed: ReviewNode): void {
	deps.markReviewed(reviewed.getAttribute("data-reviewed") ?? "", reviewed.checked);
}

export function railClick(deps: KeysDeps, rail: ReviewNode): void {
	// The rail navigates: it says which file the reader is in and drops the line cursor, so
	// no bar opens and no line is invented. The anchor's own jump does the scrolling.
	deps.currentFile = rail.getAttribute("data-path");
	deps.cursor = null;
	deps.anchor = null;
	deps.paintSelection(false);
	deps.writePlace();
}

/**
 * v, as the head's own link spells it: the mode, followed rather than rebuilt.
 *
 * The head draws the act — "whole file" while the pane draws a diff, "diff" while it draws the whole
 * file — and syncViewFile keeps the first on the cursor's line. So the key follows that link: one
 * builder of the address, and both doors land on the same place.
 */
export function followMode(deps: Pick<KeysDeps, "doc" | "win" | "cursor" | "currentFile" | "sections">): void {
	const at = deps.currentFile || (deps.cursor && deps.cursor.path);
	const found = deps.sections(deps.doc);
	for (let i = 0; i < found.length; i += 1) {
		const section = found[i];
		if (!section) continue;
		if (at && section.getAttribute("data-path") !== at) continue;
		const link = section.querySelector(".rv-file__acts a[data-mode]");
		if (link) deps.win.location.assign(link.getAttribute("href") ?? "");
		return;
	}
}

/** The comparison disclosure, when it is standing open. */
function openCompareMenu(deps: Pick<KeysDeps, "doc" | "byId">): ReviewNode | null {
	const menu = deps.byId(deps.doc, "rv-compare");
	return menu !== null && menu.getAttribute("open") !== null ? menu : null;
}

/**
 * Dismiss the comparison disclosure, and hand focus back to its trigger when a key or a choice
 * closed it. The disclosure opens natively, so its three ways out are the page's to wire — the
 * browse file menu beside it already has the same three.
 */
export function closeCompareMenu(deps: Pick<KeysDeps, "doc" | "byId">, refocus: boolean): boolean {
	const menu = openCompareMenu(deps);
	if (!menu) return false;
	menu.removeAttribute("open");
	if (refocus) {
		const trigger = menu.querySelector("summary");
		if (trigger) trigger.focus();
	}
	return true;
}

export function keydown(deps: KeysDeps, event: ReviewEvent): void {
	const route = deps.keyRoute(event, {
		typing: (target) => !!(target && deps.typing(target as { tagName?: string; isContentEditable?: boolean })),
		modalOpen: () => {
			const send = deps.win.rvSend;
			return !!(send && send.isOpen());
		},
		sheetOpen: () => {
			const keys = deps.win.bfKeys;
			return !!(keys && keys.isOpen());
		},
	});
	if (route === "escape") {
		// The kit's dialog script owns Escape while the send dialog is open: its capture listener
		// closes, restores the opener and stops propagation, so this handler never sees that layer.
		deps.peelEscape(
			[
				() => closeCompareMenu(deps, true),
				() => {
					// The composer Escape closes is the one the focus is in: with one per line, closing them all
					// would take text the reviewer was not done writing. The textarea itself stops the event, so
					// this branch is the Save and Cancel buttons' own.
					const active = deps.doc.activeElement;
					const inComposer = active && active.closest ? active.closest(".rv-compose") : null;
					if (!inComposer) return false;
					deps.cancelComposer(inComposer);
					return true;
				},
				() => {
					const active = deps.doc.activeElement;
					const filter = deps.byId(deps.doc, "cb-filter");
					if (!filter || !(active === filter || filter.value !== "")) return false;
					filter.value = "";
					deps.pressView(deps.doc, false);
					deps.filtered();
					filter.blur();
					return true;
				},
				() => {
					deps.clearSelection();
					return true;
				},
			],
			event,
		);
		return;
	}
	if (route === "blocked") return;
	if (route === "toggle-sheet") {
		event.preventDefault();
		const bfKeys = deps.win.bfKeys;
		if (bfKeys) bfKeys.toggle();
		return;
	}
	// The map, and where the switch leads: the one vocabulary this handler reads. A key that is
	// not in the map is a key the page does not have.
	const action = deps.keyAction(deps.keyRows, event);
	if (action === "filter") {
		event.preventDefault();
		const filter = deps.byId(deps.doc, "cb-filter");
		if (filter) filter.focus();
		return;
	}
	if (action === "wrap") {
		// A whole file draws no wrap button — the panel is wrapped and there is no diff to speak for — so
		// the key has nothing to press there rather than a null to throw through.
		const wrapToggle = deps.byId(deps.doc, "rv-wrap");
		if (wrapToggle) wrapToggle.click();
		return;
	}
	// The arrows are the same moves as j and k, and the sheet prints the letters: an alias is the
	// page's own, not a second row in the map.
	if (action === "next-line" || event.key === "ArrowDown") {
		event.preventDefault();
		deps.moveCursor(1, event.shiftKey === true);
		return;
	}
	if (action === "previous-line" || event.key === "ArrowUp") {
		event.preventDefault();
		deps.moveCursor(-1, event.shiftKey === true);
		return;
	}
	if (action === "next-hunk") {
		deps.moveHunk(1, false);
		return;
	}
	if (action === "previous-hunk") {
		deps.moveHunk(-1, false);
		return;
	}
	if (action === "next-commented") {
		deps.moveHunk(1, true);
		return;
	}
	if (action === "previous-commented") {
		deps.moveHunk(-1, true);
		return;
	}
	if (action === "view-browse") {
		event.preventDefault();
		deps.win.location.assign(deps.browseHref);
		return;
	}
	if (action === "reload") {
		event.preventDefault();
		deps.win.location.reload();
		return;
	}
	// Enter is the page's own: it acts on the cursor and is not a key the sheet prints.
	if (event.key === "Enter" && deps.cursor && actsOnCursor(deps.doc, event.target)) {
		event.preventDefault();
		deps.commentOnSelection();
		return;
	}
	if (action === "comment" && deps.cursor) {
		event.preventDefault();
		deps.commentOnSelection();
		return;
	}
	if (action === "mark-reviewed") {
		const marked = deps.currentFile || (deps.cursor && deps.cursor.path);
		if (marked) deps.markReviewed(marked, !deps.reviewedSet(deps.data).has(marked));
		return;
	}
	if (action === "whole-file") {
		event.preventDefault();
		followMode(deps);
		return;
	}
}

export function wireKeys(deps: KeysDeps): void {
	const on = function (id: string, type: string, run: (event: ReviewEvent) => void): void {
		const node = deps.byId(deps.doc, id);
		if (node) node.addEventListener(type, run);
	};
	// The rail folds below this page's own width, as the tree does, so the diff keeps the height the
	// band would spend and the summary is where a reader opens it.
	const narrow = deps.win.matchMedia ? deps.win.matchMedia("(max-width: " + deps.data.narrow + "px)") : null;
	deps.syncSide(deps.doc.querySelector("details.bf-app__sidebar"), narrow);
	// The page wraps below the fold whatever the button said, so the button speaks for the diff and
	// not for itself (#814): it starts pressed there, and only the reader's own press crosses over.
	deps.codeWrap({
		button: deps.byId(deps.doc, "rv-wrap"),
		panels: deps.nodeList(deps.doc, ".rv-diff"),
		store: {
			get: function (key) {
				try {
					return deps.win.localStorage.getItem(key);
				} catch (error) {
					return null;
				}
			},
			set: function (key, value) {
				try {
					deps.win.localStorage.setItem(key, value);
				} catch (error) {
					// private mode
				}
			},
		},
		key: "review-wrap",
		narrow: narrow,
	});
	const filter = deps.byId(deps.doc, "cb-filter");
	if (filter) {
		filter.addEventListener("input", function () {
			deps.filtered();
		});
		filter.addEventListener("keydown", function (event) {
			if (event.key !== "Escape") return;
			// Inside the field, Escape is the field's: clear both halves and leave the field.
			event.stopPropagation();
			filter.value = "";
			deps.pressView(deps.doc, false);
			deps.filtered();
			filter.blur();
		});
	}
	on("cb-filter-mode-all", "click", function () {
		deps.pressView(deps.doc, false);
		deps.filtered();
	});
	on("cb-filter-mode-commented", "click", function () {
		deps.pressView(deps.doc, true);
		deps.filtered();
	});
	on("rv-rail-clear", "click", function () {
		deps.clearFilter();
	});
	on("rv-filter-clear", "click", function () {
		deps.clearFilter();
	});
	on("rv-copy", "click", function () {
		copyAll(deps);
	});
	on("rv-send", "click", function () {
		deps.openSend();
	});
	on("rv-send-cancel", "click", function () {
		deps.closeSend();
	});
	on("rv-send-confirm", "click", function () {
		deps.sendNow();
	});
	on("rv-sel-clear", "click", function () {
		deps.clearSelection();
	});
	on("rv-sel-comment", "click", function () {
		deps.commentOnSelection();
	});
	on("rv-sel-copy", "click", function () {
		selectionCopy(deps);
	});
	deps.doc.addEventListener("click", function (event) {
		const target = event.target;
		const menu = openCompareMenu(deps);
		if (menu) {
			const inside = target !== undefined && target !== null && menu.contains(target);
			const summary = target && target.closest ? target.closest("summary") : null;
			const list = target && target.closest ? target.closest(".bf-menu__list") : null;
			// A click on the summary is the disclosure's own toggle; one inside the list closes it
			// after the choice, and one anywhere else closes it without moving focus.
			if (!inside) closeCompareMenu(deps, false);
			else if (list && !summary) closeCompareMenu(deps, true);
		}
		const gutter = target && target.closest ? target.closest(".browse-diff-no") : null;
		if (gutter) {
			gutterClick(deps, event);
			return;
		}
		const reviewed = target && target.closest ? target.closest("[data-reviewed]") : null;
		if (reviewed) {
			reviewedClick(deps, reviewed);
			return;
		}
		const rail = target && target.closest ? target.closest(".cb-rail-row") : null;
		if (rail) railClick(deps, rail);
	});
	deps.doc.addEventListener("keydown", function (event) {
		keydown(deps, event);
	});
}

export const REVIEW_KEYS_JS = [
	actsOnCursor,
	copyAll,
	pathRefOf,
	selectionCopy,
	gutterClick,
	reviewedClick,
	railClick,
	followMode,
	openCompareMenu,
	closeCompareMenu,
	keydown,
	wireKeys,
]
	.map(pageSource)
	.join("\n\n");

export const REVIEW_KEYS_CLIENT_JS = REVIEW_KEYS_JS;
