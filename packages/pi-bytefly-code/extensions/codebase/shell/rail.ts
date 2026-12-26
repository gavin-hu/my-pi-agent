/**
 * The page's one rail: a row, a list of them, and the head every rail opens with.
 *
 * The two drawings carried two rails with nothing in common but the shell's wrapper — the tree's
 * row was a `div` inside `ul > li[data-open]` with a twisty and a category glyph, the diff's was an
 * `a.rv-rail` with a status mark, a name, a directory and a total. A reader moving between them was
 * reading two vocabularies for one idea: *the things this page is about, in a column*.
 *
 * So there is one row, `a.cb-rail-row`, with four cells — mark, name, directory, meta — and two
 * shapes: the tree's (`kind="dir|file"`, a glyph in the mark, a depth for the indent) and the diff's
 * (`kind="change"`, the change's own sign in the mark, `+n −m` in the meta). One head over both: a
 * filter field, an All | Changed | Commented strip, and the count.
 *
 * The row is an `<a>` because a rail is a way between places, not a control: the diff's rows go to
 * an anchor in the same page and the tree's go to a URL, and both are things a reader follows.
 */

import { raw, type Html } from "@gavin-hu/pi-bytefly/lib/base/html.ts";
import { escapeHtml } from "@gavin-hu/pi-bytefly/lib/base/escape.ts";
import { tabStrip } from "@gavin-hu/pi-bytefly/lib/surface/page/tabs.ts";

/** What a row is about. */
export type RailKind = "dir" | "file" | "change";

/** One row, as the two shapes fill it. */
export interface RailRow {
	/** The path a reader would name the row by: the rail's own key. */
	path: string;
	/** Which shape drew it. */
	kind: RailKind;
	/** The diff's state of the file — `reviewed`, `commented` or `new`; absent on the tree. */
	state?: string;
	/** The mark cell: a folder or file glyph on the tree, the change's sign on the diff. */
	mark: string;
	/** The mark cell as markup, when a shape draws it rather than typing it — the tree's sprite icon. */
	markHtml?: Html;
	/** The mark's meaning in words, so the row's own name says the kind and never only its letter. */
	markLabel?: string;
	/** The name a reader reads. */
	name: string;
	/** A word after the name — the diff's comment count; absent when there is nothing to say. */
	notes?: string;
	/** The same cell as markup, when it is a mark rather than a word — the tree's changed dot. */
	notesHtml?: Html;
	/** The directory the name sits in; absent for a top-level entry. */
	dir?: string;
	/** The diff's totals; absent on the tree, which has none. */
	meta?: { add: number; del: number };
	/** How deep the row sits, for the tree's indent; absent on a flat list. */
	depth?: number;
	/** Where the row goes. */
	href: string;
	/** The row a reader is on. */
	current?: boolean;
	/** The row's own sentence, for a hover or assistive tech. */
	note?: string;
	/** Whether a folder's children are drawn, for the anchor that carries its folding state. */
	expanded?: boolean;
	/** A folder's folded state, for its twisty. */
	open?: boolean;
}

/** The words git's one letter stands for, as a reader hears them. */
const MARK_WORDS: Readonly<Record<string, string>> = {
	M: "modified",
	A: "added",
	D: "deleted",
	R: "renamed",
	C: "copied",
	T: "type changed",
	U: "unmerged",
	"?": "untracked",
};

/**
 * A change's mark in words: what the letter beside a row and a file's head means, said rather than
 * drawn. An unknown letter says `changed`, because a kind it may not be is worse than a vague one.
 */
export function statusWord(status: string): string {
	return MARK_WORDS[status] ?? "changed";
}

/**
 * The row: one anchor, three cells, and the two attributes a shape is read by.
 *
 * A folder's caret is drawn by the sheet rather than typed here: the vocabulary's own glyph belongs
 * to an import, and the two states are a stylesheet's job — `data-open` is the fact, the caret is
 * how it is painted. The caret's anchor is the *list item's*, beside this row and not inside it: an
 * anchor is one link, and a cell for a second control is what pushed every folder's name to the
 * rail's right edge (#1640).
 */
export function railRow(row: RailRow): Html {
	const state = row.state === undefined ? "" : ` data-state="${escapeHtml(row.state)}"`;
	const current = row.current === true ? ' aria-current="true"' : "";
	const expanded = row.expanded === undefined ? "" : ` aria-expanded="${row.expanded ? "true" : "false"}"`;
	const title = row.note === undefined ? "" : ` title="${escapeHtml(row.note)}"`;
	const dir =
		row.dir === undefined || row.dir === ""
			? ""
			: `<span class="cb-rail-row__dir" dir="rtl"><bdi>${escapeHtml(row.dir)}</bdi></span>`;
	const notes =
		row.notesHtml !== undefined
			? String(row.notesHtml)
			: row.notes === undefined
				? ""
				: `<span class="cb-rail-row__notes"${row.notes === "" ? " hidden" : ""}>${escapeHtml(row.notes)}</span>`;
	const mark = row.markHtml === undefined ? escapeHtml(row.mark) : String(row.markHtml);
	// The word follows the mark it explains, and the mark itself stays hidden: a letter is a drawing.
	const label = row.markLabel === undefined ? "" : `<span class="sr-only">${escapeHtml(row.markLabel)}</span>`;
	// Only a non-zero side is printed — `+4` already says `−0` — while a mode-only change, with neither
	// side to print, keeps the explicit both-zero pair rather than an empty cell (#1758).
	let meta = "";
	if (row.meta !== undefined) {
		const { add, del } = row.meta;
		const both = add === 0 && del === 0;
		const addSide = both || add > 0 ? `<span class="cb-rail-row__add">+${add}</span>` : "";
		const delSide = both || del > 0 ? `<span class="cb-rail-row__del">−${del}</span>` : "";
		meta = `<span class="cb-rail-row__meta">${addSide}${delSide}</span>`;
	}
	const open = row.kind === "dir" ? ` data-open="${row.open === true ? "true" : "false"}"` : "";
	// Two lines at most, and the name owns the first: the directory and the totals take the second, so no
	// name is squeezed between a count and a pair of figures in a rail 260px wide (#1640).
	const sub = dir === "" && meta === "" ? "" : `<span class="cb-rail-row__sub">${dir}${meta}</span>`;
	return raw(
		`<a class="cb-rail-row" href="${escapeHtml(row.href)}" data-path="${escapeHtml(row.path)}" data-kind="${row.kind}"${open}${state}${current}${expanded}${title}><span class="cb-rail-row__mark" aria-hidden="true">${mark}</span>${label}<span class="cb-rail-row__text"><span class="cb-rail-row__name">${escapeHtml(row.name)}</span>${notes}</span>${sub}</a>`,
	);
}

/** The list: the rows, in the order the shape gave them, under one name. */
export function railList(rows: readonly RailRow[], label: string): Html {
	return raw(`<nav class="cb-rail-list" aria-label="${escapeHtml(label)}">${rows.map(railRow).join("")}</nav>`);
}

/**
 * The rail's rules, as the page layer of whichever sheet serves it.
 *
 * Both drawings read one row and one head, so the rules travel with the components rather than
 * sitting in a page's own stylesheet: a rule beside the markup it draws cannot be forgotten by the
 * other page, and a page that wants a wider rail overrides the width, not the row.
 *
 * A row wears its state's paper and its mark's colour — the board's rule, in a list. The paper and
 * the mark are the two marks a state gets; a left rule was a third and is gone (#817).
 */
export const RAIL_CSS = `.cb-rail-list{display:flex;flex-direction:column;gap:var(--space-1)}
.cb-rail-row{--paper:var(--raised);--role:var(--muted);display:grid;grid-template-columns:16px minmax(0,1fr);gap:var(--space-2);align-items:start;padding:var(--space-2) var(--space-3);border:1px solid transparent;border-radius:var(--radius-md);background:var(--paper);color:var(--text);text-decoration:none}.cb-rail-row:hover{border-color:var(--border-strong);text-decoration:none}
.cb-rail-row[aria-current="true"]{background:var(--accent-soft);border-color:var(--accent)}
.cb-rail-row[data-state="commented"]{--paper:var(--search-soft);--role:var(--warn)}
.cb-rail-row[data-state="reviewed"]{--paper:var(--success-soft);--role:var(--success)}
.cb-rail-row__mark{font:var(--fw-semibold) var(--fs-xs)/1.7 var(--font-mono);color:var(--role)}
/* The name, its notes and the second line share the middle column: the name takes what is left and
   ellipsizes, the notes never wrap and never shrink, and the directory and the totals sit below them
   rather than competing with the name. */
.cb-rail-row__text{display:flex;flex-wrap:wrap;align-items:baseline;gap:var(--space-2);min-width:0}
.cb-rail-row__name{flex:1;min-width:0;font:var(--fw-semibold) var(--fs-sm)/1.4 var(--font-mono);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.cb-rail-row__notes{flex:none;white-space:nowrap;font:var(--fs-xs)/1.5 var(--font-ui);color:var(--role)}
/* A reviewed row keeps a non-colour cue: the tick rides the text row from the state attribute, so a
   reader who does not read the paper tint still sees the file is done. The title keeps the words. */
.cb-rail-row[data-state="reviewed"] .cb-rail-row__text::after{content:"\\2713";flex:none;color:var(--role);font:var(--fw-semibold) var(--fs-xs)/1.5 var(--font-ui)}
/* The second line: the directory, and the totals pinned to its end. The directory keeps its leaf in
   view — an rtl line box puts the ellipsis at the start, and the bdi isolates the path as the LTR
   text it is, so its own slashes stay where they were. */
.cb-rail-row__sub{display:flex;align-items:baseline;gap:var(--space-2);flex-basis:100%;min-width:0}
.cb-rail-row__dir{flex:1 1 auto;min-width:0;direction:rtl;text-align:left;font:var(--fs-xs)/1.5 var(--font-mono);color:var(--dim);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.cb-rail-row__meta{display:flex;gap:5px;margin-left:auto;font:var(--fs-xs)/1.5 var(--font-mono);font-variant-numeric:tabular-nums}
.cb-rail-row__add{color:var(--success)}
.cb-rail-row__del{color:var(--danger)}
/* The head's two facts share one line: a count every rail states, and the progress only a diff has. */
.cb-rail-head__facts{display:flex;align-items:baseline;flex-wrap:wrap;gap:var(--space-3)}
.cb-rail-head__progress{font-family:var(--font-mono);text-transform:none;letter-spacing:0}`;

/** A segment a rail's filter offers: every entry, the changed ones, the commented ones. */
export type RailSegment = "all" | "changed" | "commented";

/** The rail's head: the filter field, the filter's strip, and the count. */
export interface RailHeadOptions {
	/** The word the count prints: the diff's "3 of 7 files", the tree's "24 entries". */
	count: string;
	/** The selected filter. */
	selected?: RailSegment;
	/** Which segments this rail can answer; absent means all three. A diff hides `changed`, because
	 * every file in it is changed, and a control that does nothing is worse than no control. */
	segments?: readonly RailSegment[];
	/** A second fact beside the count — the diff's progress; absent on the tree. */
	progress?: string;
}

/**
 * One head for both rails: a field, one strip, and the count every rail states.
 *
 * The strip is the kit's filter mode, so All | Changed | Commented is one component rather than two
 * pairs of buttons; a view that cannot answer a filter hides it rather than drawing a control that
 * does nothing.
 */
export function railHead(options: RailHeadOptions): Html {
	const strip = tabStrip({
		mode: "filter",
		// The field is `#cb-filter`; the strip's items derive from this id, so the two do not collide.
		id: "cb-filter-mode",
		label: "Filter",
		selected: options.selected ?? "all",
		items: (options.segments ?? ["all", "changed", "commented"]).map((value) => ({
			label: value === "all" ? "All" : value === "changed" ? "Changed" : "Commented",
			value,
		})),
	});
	const progress =
		options.progress === undefined
			? ""
			: `<span class="cb-rail-head__progress" id="cb-progress" aria-live="polite">${escapeHtml(options.progress)}</span>`;
	const facts = `<span class="cb-rail-head__facts">${progress}<span class="cb-rail-head__count" id="cb-count">${escapeHtml(options.count)}</span></span>`;
	return raw(
		`<label class="bf-field bf-field--filter"><span class="bf-field__prompt" aria-hidden="true"></span><span class="sr-only">Filter</span><input class="bf-input" id="cb-filter" type="search" placeholder="filter" autocomplete="off"></label>${strip}${facts}`,
	);
}
