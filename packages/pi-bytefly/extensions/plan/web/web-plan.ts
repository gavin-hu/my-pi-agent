/**
 * The review page's plan renderer: the DOM a frame draws, thrown away and rebuilt.
 *
 * The seventh capability out of the review client's template literal, and the one with the
 * most to read: it builds every block, its comment rail, and the cards under it, then puts
 * the reader back where they were. Reads arrive through getters and mutations leave through
 * callbacks, so the client keeps every variable it owns — `activeIndex`, the quote a click
 * is waiting for, the section watch — and this function holds only the shape of one frame.
 *
 * Three rules it owns, all about a repaint not stealing the reader's place:
 *
 * - focus is restored only when it was inside the plan to begin with, so a frame the stream
 *   caused cannot pull the keyboard out of the page the reviewer is working in;
 * - a write names the card it changed, and the frame puts the tab stop there; a frame no
 *   write asked for keeps the old fallback, the block's control;
 * - the active block's class is put back in place rather than by scrolling, so the arrow
 *   keys resume where they were instead of jumping to the top.
 */

import { pageSource } from "@gavin-hu/pi-bytefly/lib/base/text.ts";
import type { ClientNode } from "@gavin-hu/pi-bytefly/lib/surface/page/client/dom.ts";
import type { BandLine } from "../doc/contract.ts";
import type { IslandBlock } from "./web-blocks.ts";
import type { SectionWatch } from "./web-outline.ts";

/** What `el` has to answer for a frame. Spliced beside it; declared for the checker. */
type Build = (tag: string, className?: string, text?: string | null) => ClientNode;
declare const el: Build;

/** The quote a click on a block's control is waiting for: the reader's selection. */
export interface PendingQuote {
	wrap: ClientNode;
	quote: string;
}

/** What a repaint reads, and the callbacks it changes the client's state through. */
export interface PlanRenderDeps {
	planEl: ClientNode | null;
	/**
	 * The notes column's list, where a thread is drawn beside its block instead of under it.
	 * Absent keeps the thread in the pane, which is what a page with no aside gets.
	 */
	threadsEl?: ClientNode | null;
	outlineList: ClientNode | null;
	/** The element that had focus before this frame, or null when nothing did. */
	focused: ClientNode | null;
	blocks(): readonly IslandBlock[];
	/** The page's block helpers, spliced beside this frame in the same client scope. */
	blockElements(planEl: ClientNode | null): ClientNode[];
	setActive(planEl: ClientNode | null, index: number): number | null;
	/** Whether this block is new or edited since the previous review; absent means no marks. */
	changed?(line: number): boolean;
	/** The notes this page holds, each with the line it is drawn under. */
	notes(): readonly { line?: number }[];
	activeIndex(): number;
	setActiveIndex(index: number): void;
	pendingQuote(): PendingQuote | null;
	clearPendingQuote(): void;
	/** Whether the review has ended, so the rail offers no new comment. */
	settled?(): boolean;
	/**
	 * Whether this page may add a comment at all; absent means it may. A viewer's page has no
	 * composer and no route to send one, so its rail carries the count and no button.
	 */
	canComment?(): boolean;
	/** The block's content, from the Markdown half. */
	renderBlock(wrap: ClientNode, block: IslandBlock): void;
	/**
	 * The gaps a review names, as the band drawn above the plan: the same lines the terminal review
	 * renders, so the two surfaces cannot word them differently. Nothing is written there — a note
	 * is filed under a section, so it hangs on a block like every other one.
	 */
	promise?(): readonly BandLine[];
	/** The notes under one block's line, drawn from the page's list rather than kept in the DOM. */
	renderComments(scope: ClientNode, line: number, label: string): void;
	/** The notes this plan can no longer place, drawn in one box at the end. */
	renderUnplaced(scope: ClientNode, list: readonly unknown[]): void;
	/** The text a reader selected inside a block, used as the next comment's quote. */
	selectionIn(wrap: ClientNode): string;
	open(wrap: ClientNode, block: IslandBlock, quote: string): void;
	/** The facts and the header chip, repainted after the blocks. */
	facts(): void;
	updateState(): void;
	/** The card a write wants focused after this frame, or null; read and cleared once. */
	focusAfter?(): { line: number; index: number } | null;
	clearFocusAfter?(): void;
}

/**
 * Draw the plan, and put the reader back. Returns the section watch it installed.
 *
 * The client's own zero-argument entry is `renderAll()`: it builds the frame's deps and
 * hands them here, which is how the fragments keep calling a name that takes nothing.
 */
/**
 * The promise, as one band above the body: a labelled group per field, each check with the
 * command that would prove it, then what the plan excludes and what it rejected.
 *
 * A check with no command is marked `?` rather than `✓`, because a person judges it at the close;
 * the words are `record.bands()`'s, so the terminal and the page say the same thing.
 */
export function promiseBand(lines: readonly BandLine[]): ClientNode {
	const band = el("div", "bf-promise");
	// Where each kind starts, as the rail names it: the map lives in the fragment because the
	// bundle carries functions, not the module's constants.
	const groupIds: Partial<Record<BandLine["kind"], string>> = {
		outcome: "p-outcome",
		check: "p-checks",
		surface: "p-surfaces",
		exclusion: "p-not-doing",
		alternative: "p-considered",
	};
	// The names a reader sees, in the order the groups are drawn: one list with the rail's ids, so
	// a jump lands on a group the page has named.
	const groups: ReadonlyArray<{ kind: BandLine["kind"]; label: string }> = [
		{ kind: "outcome", label: "Promise" },
		{ kind: "check", label: "Checks" },
		{ kind: "surface", label: "Surfaces" },
		{ kind: "exclusion", label: "Not doing" },
		{ kind: "alternative", label: "Considered" },
		{ kind: "gap", label: "Gaps" },
	];
	const proven = new Set(lines.filter((line) => line.kind === "run").map((line) => line.index));
	let numbered = 0;
	let shown: BandLine["kind"] | undefined;
	for (const line of lines) {
		if (line.kind === "run") {
			const run = el("div", "bf-promise__run");
			run.textContent = `$ ${line.text}`;
			band.appendChild(run);
			continue;
		}
		if (line.kind === "over" || line.kind === "because") {
			const sub = el("div", "bf-promise__sub");
			sub.textContent = `${line.kind}: ${line.text}`;
			band.appendChild(sub);
			continue;
		}
		const groupKind = line.kind === "readings" ? "outcome" : line.kind;
		const group = groups.find((entry) => entry.kind === groupKind);
		if (group !== undefined && group.kind !== shown) {
			const label = el("div", "bf-promise__label");
			label.textContent = group.label;
			band.appendChild(label);
			shown = group.kind;
		}
		const row = el("div", "bf-promise__row");
		row.setAttribute("data-kind", line.kind);
		// The first row of each kind is where the rail's entry lands: a group of checks is one
		// place to jump to, not four.
		const anchor = groupIds[line.kind];
		if (anchor !== undefined && band.querySelector("#" + anchor) === null) row.id = anchor;
		const mark = el("span", "bf-promise__mark");
		mark.textContent =
			line.kind === "check"
				? proven.has(line.index)
					? "✓"
					: "?"
				: line.kind === "exclusion"
					? "✕"
					: line.kind === "gap"
						? "!"
						: "";
		const text = el("span", "bf-promise__text");
		text.textContent = line.kind === "check" ? `${++numbered}. ${line.text}` : line.text;
		row.appendChild(mark);
		row.appendChild(text);
		band.appendChild(row);
	}
	return band;
}

export function renderPlanFrame(
	deps: PlanRenderDeps,
	watch: (planEl: ClientNode | null, list: ClientNode | null, previous: SectionWatch | null) => SectionWatch | null,
	previousWatch: SectionWatch | null,
): SectionWatch | null {
	const { planEl } = deps;
	if (!planEl) return previousWatch;
	// The threads are drawn in the notes column when the page has one, and under their block when it
	// does not. One name, so the frame clears, scrolls and focuses the same list it fills.
	const threadsEl = deps.threadsEl ?? planEl;
	// Focus is only put back when it was inside this document to begin with — the document or the
	// notes beside it, since a card's tab stop lives in the column.
	const keepFocus = !!(
		deps.focused &&
		deps.focused !== planEl &&
		(planEl.contains(deps.focused) || (threadsEl !== planEl && threadsEl.contains(deps.focused)))
	);
	// Nothing is closed here: the composer is a layer beside the document, so a frame replaces the
	// blocks and leaves the card that is being written in alone. The client re-places it afterwards.
	const scrollTop = planEl.scrollTop;
	planEl.replaceChildren();
	if (threadsEl !== planEl) threadsEl.replaceChildren();
	/**
	 * The block's own words, short enough to name the control beside it: a heading's text, else
	 * its first line that is not a fence, with list, quote, emphasis and code markers
	 * stripped. A block with no words falls back to "this block".
	 */
	const blockLabel = (block: IslandBlock): string => {
		const clean = (line: string): string =>
			line
				.replace(/^\s*(?:[-*+]|\d+[.)])\s+/, "")
				.replace(/[`#>*_~]/g, "")
				.replace(/\s+/g, " ")
				.trim();
		if (block.kind === "heading" && block.text) return clean(block.text).slice(0, 40) || "this block";
		for (const line of block.lines ?? []) {
			if (/^\s*(?:```|~~~)/.test(line)) continue;
			const text = clean(line);
			if (text) return text.slice(0, 40);
		}
		return "this block";
	};
	const anchored: Record<number, boolean> = {};
	const blocks = deps.blocks();
	// Whether the block after this one continues a run of items. A blank block draws nothing, so a
	// spaced list still reads one run; anything but another item ends it.
	function nextIsList(index: number): boolean {
		for (let next = index + 1; next < blocks.length; next++) {
			const block = blocks[next];
			if (block === undefined || block.kind === "blank") continue;
			return block.kind === "list";
		}
		return false;
	}
	// The promise first: what the plan delivers, what would prove it, and what it leaves out. It is
	// not a block, so it carries no comment anchor and no `data-line` — a reader meets it before the
	// work, which is the order the decision is made in.
	const promise = deps.promise?.() ?? [];
	if (promise.length > 0) planEl.appendChild(promiseBand(promise));
	for (let index = 0; index < blocks.length; index++) {
		const block = blocks[index];
		if (block === undefined || block.kind === "blank") continue;
		anchored[block.start] = true;
		const label = blockLabel(block);
		const wrap = el("div", "bf-block");
		wrap.setAttribute("data-line", String(block.start));
		wrap.setAttribute("data-kind", String(block.kind));
		// The one mark that says "read this line again": a block the last review did not have.
		if (deps.changed?.(block.start) === true) wrap.setAttribute("data-changed", "1");
		if (block.kind === "heading") wrap.id = "s-" + block.start;
		// The last item of a run is the one that keeps the kit's gap below a list: the items before
		// it sit flush, which is how one list drawn block by block still reads as one.
		if (block.kind === "list" && !nextIsList(index)) wrap.setAttribute("data-run-end", "1");
		// The group this row opens, when the island named one: a child of the row rather than a block
		// beside it, so a view that hides the row hides its head with it and no second walk is owed.
		// The count is the island's, not this frame's: a filtered view cannot make the head disagree
		// with the section it summarises.
		const group = block.group;
		if (group !== undefined) {
			const head = el("div", "bf-filegroup");
			head.setAttribute("data-mark", group.mark);
			head.appendChild(el("span", "bf-filegroup__label", group.label));
			head.appendChild(el("span", "bf-filegroup__count", String(group.count)));
			wrap.appendChild(head);
		}
		// What this block replaced, drawn first and by the same renderer that draws the plan: the old
		// half is the product's own markdown, never a fragment, and the block stays one anchor for a
		// comment — the halves are its children, not blocks of their own.
		const replaced = block.before ?? [];
		for (let stale = 0; stale < replaced.length; stale++) {
			const old = replaced[stale];
			if (old === undefined) continue;
			const half = el("div", "bf-diff bf-diff--old");
			half.setAttribute("data-diff", "old");
			half.appendChild(el("span", "bf-diff__label", "before"));
			const body = el("div", "bf-diff__body");
			deps.renderBlock(body, old);
			half.appendChild(body);
			wrap.appendChild(half);
		}
		deps.renderBlock(wrap, block);
		const mine = deps.notes().filter((note) => note.line === block.start);
		if (mine.length > 0) wrap.classList.add("bf-block--commented");
		const rail = el("div", "bf-block__rail");
		// A settled review takes no new comment, and neither does a page that cannot write one:
		// this control would open a composer whose note could never be saved, so it is not drawn
		// rather than drawn and refused.
		// A note is filed under a section, so a block above the first one — the plan's H1 and its
		// preamble — offers no control at all: the composer would have nothing to file it under.
		if (deps.settled?.() !== true && deps.canComment?.() !== false && block.section !== undefined) {
			const add = el("button", "bf-block__add");
			add.type = "button";
			add.textContent = "+";
			add.setAttribute("aria-label", "Note on \u201c" + label + "\u201d");
			add.addEventListener("click", function () {
				// Read at click time, not at render time: a selection made after this frame is
				// the quote the reader means.
				const waiting = deps.pendingQuote();
				const quoted = waiting && waiting.wrap === wrap ? waiting.quote : deps.selectionIn(wrap);
				deps.clearPendingQuote();
				deps.open(wrap, block, quoted);
			});
			rail.appendChild(add);
		}
		if (mine.length > 0) {
			const badge = el("span", "bf-block__count");
			badge.textContent = String(mine.length);
			badge.title = mine.length === 1 ? "1 note" : mine.length + " notes";
			badge.setAttribute("role", "img");
			// A fact beside the thread, not a status: aria-live would announce the count on every
			// frame and talk over the comment being written.
			badge.setAttribute("aria-label", badge.title);
			rail.appendChild(badge);
		}
		wrap.appendChild(rail);
		wrap.addEventListener("focusin", function () {
			const next = deps.setActive(planEl, deps.blockElements(planEl).indexOf(wrap));
			if (next !== null) deps.setActiveIndex(next);
		});
		planEl.appendChild(wrap);
		deps.renderComments(threadsEl, block.start, label);
	}
	// A note whose section the plan no longer holds has no line to hang on, so it is drawn once,
	// at the end, rather than dropped: the record is the reader's, and only its place is gone.
	deps.renderUnplaced(
		threadsEl,
		deps.notes().filter((note) => note.line === undefined || anchored[note.line] !== true),
	);
	// The column's slack: the room measurePads' pass needs to bring its deepest thread to the top,
	// sized there rather than here because it depends on where the cards landed.
	if (threadsEl !== planEl) threadsEl.appendChild(el("div", "bf-notes__tail"));
	planEl.scrollTop = scrollTop;
	// The column's scroll is not restored here: it is driven from this box after the frame, so a
	// restore would be a second owner of the same number (see measurePads and syncColumn).
	// The DOM was rebuilt, so the active block's class is gone; restore it in place rather
	// than scrolling, so the keyboard resumes where the reviewer was.
	const activeIndex = deps.activeIndex();
	const active = activeIndex >= 0 ? deps.blockElements(planEl)[activeIndex] : null;
	if (active) active.classList.add("bf-block--active");
	// A write asks for the card it changed; a stream frame asks for nothing, so the old tab
	// stop falls back to the block's control. An empty thread has no card to take it.
	const hint = deps.focusAfter ? deps.focusAfter() : null;
	let wanted: ClientNode | null = null;
	if (hint) {
		const thread = threadsEl.querySelector('.bf-comments[data-line="' + hint.line + '"]');
		const cards = thread ? thread.querySelectorAll(".bf-comment") : [];
		wanted = cards[Math.max(0, Math.min(hint.index, cards.length - 1))] ?? null;
		if (!wanted) {
			// The thread empties on the last delete: the block's control is the only place left
			// for the tab stop, even when no block was active before the click.
			const wrap = planEl.querySelector('.bf-block[data-line="' + hint.line + '"]');
			wanted = wrap ? wrap.querySelector(".bf-block__add") : null;
		}
		if (deps.clearFocusAfter) deps.clearFocusAfter();
	}
	if (wanted && wanted.focus) {
		wanted.focus();
	} else if (keepFocus && active) {
		const stop = active.querySelector(".bf-block__add");
		if (stop) stop.focus();
	}
	deps.facts();
	const installed = watch(planEl, deps.outlineList, previousWatch);
	deps.updateState();
	return installed;
}

/** A box as a distance read needs it: the rect, the height it shows, and the content it scrolls. */
interface ScrollBox {
	getBoundingClientRect(): { top: number; left: number };
	clientHeight: number;
	scrollHeight: number;
	scrollTop: number;
}

/** What a pad writes: the one inline property that sets a distance. */
interface Sized {
	style: { height: string };
	previousElementSibling: ClientNode | null;
}

/**
 * A node's place in its own box's content: the viewport distance folded back through that box's
 * scroll, so neither a viewport origin nor either box's scroll can leak into a distance.
 */
function contentTop(node: ClientNode, box: ScrollBox): number {
	const rect = (node as unknown as ScrollBox).getBoundingClientRect();
	return rect.top - box.getBoundingClientRect().top + box.scrollTop;
}

/** Whether the column is beside the pane, which is the layout its pads belong to. */
function besidePane(planEl: ScrollBox, notesList: ScrollBox): boolean {
	return notesList.getBoundingClientRect().left > planEl.getBoundingClientRect().left + 1;
}

/**
 * The distance the column must put before each thread, measured in content space.
 *
 * The two boxes are laid out at different heights — the column's head row sits between its top and its
 * content — so a pad is a content distance with that layout offset taken out: its block's top in the
 * plan's content, minus the difference between the boxes' own tops, minus the thread's top in the
 * column's content. Both boxes' tops are viewport positions that scroll cannot move, so neither
 * `scrollTop` enters the arithmetic, and the same heights come out at every scroll position: a measure
 * is owed by a repaint or a resize and never by a scroll.
 *
 * The tail carries the slack the drive needs: the column follows the plan one pixel for one, so it must
 * be able to scroll as far as the plan can. Both are cleared when the column is stacked, where it is a
 * row of its own that scrolls itself and there are no rows to line up — the predicate is the layout's
 * own, not a probe of who is scrolling.
 */
function measurePads(planEl: ClientNode | null, notesList: ClientNode | null): void {
	if (!planEl || !notesList) return;
	const pane = planEl as unknown as ScrollBox;
	const column = notesList as unknown as ScrollBox;
	if (column.clientHeight === 0) return;
	const pads = notesList.querySelectorAll(".bf-notes__pad");
	const tail = notesList.querySelector(".bf-notes__tail") as unknown as Sized | null;
	if (!besidePane(pane, column)) {
		for (let flush = 0; flush < pads.length; flush += 1) {
			const pad = pads[flush];
			if (pad) (pad as unknown as Sized).style.height = "";
		}
		if (tail) tail.style.height = "";
		return;
	}
	const offset = column.getBoundingClientRect().top - pane.getBoundingClientRect().top;
	const boxes = notesList.querySelectorAll(".bf-comments[data-line]");
	for (let index = 0; index < boxes.length; index += 1) {
		const box = boxes[index];
		if (!box) continue;
		const pad = (box as unknown as Sized).previousElementSibling;
		if (!pad || pad.className !== "bf-notes__pad") continue;
		// A thread the view hid draws nothing, so it holds no distance: a pad carried over from a
		// measure of the unfiltered page would open a column of air under the plan's filtered rows.
		if ((box as unknown as { hidden?: boolean }).hidden === true) {
			(pad as unknown as Sized).style.height = "";
			continue;
		}
		const block = planEl.querySelector('.bf-block[data-line="' + box.getAttribute("data-line") + '"]');
		if (!block) continue;
		const padStyle = (pad as unknown as Sized).style;
		const was = Number.parseFloat(padStyle.height) || 0;
		const want = contentTop(block, pane) - offset;
		const now = contentTop(box, column);
		padStyle.height = `${Math.max(0, Math.round(was + (want - now)))}px`;
	}
	if (tail) {
		tail.style.height = "";
		const spare = pane.scrollHeight - pane.clientHeight - (column.scrollHeight - column.clientHeight);
		tail.style.height = `${Math.max(0, spare)}px`;
	}
}

/**
 * The plan's position picks the column's, one pixel for one.
 *
 * measurePads gives each thread its block's content y (less the layout offset between the boxes), so
 * the column's content is the plan's content on the same ruler and the map from one scroll to the
 * other is the identity,
 *
 *   columnTop = planTop   clamped to [0, scrollHeight - clientHeight]
 *
 * There are no anchors and no pieces: a card a pad clamped into place keeps the offset it was drawn
 * with, and every card moves by what the plan moves by. The clamp is the column's two ends, and the
 * tail measurePads writes is what lets the low end reach the plan's last line.
 *
 * A reader cannot fight it: the box has no scrollbar of its own beside the pane, so this is the only
 * writer of that number.
 */
function syncColumn(planEl: ClientNode | null, notesList: ClientNode | null): void {
	if (!planEl || !notesList) return;
	const pane = planEl as unknown as ScrollBox;
	const column = notesList as unknown as ScrollBox;
	if (column.clientHeight === 0) return;
	// Stacked, there is one box, and the reader scrolls it: nothing to drive.
	if (!besidePane(pane, column)) return;
	writeColumn(column, pane.scrollTop);
}

/** The one write: clamped to the box, and skipped when it would say what it already says. */
function writeColumn(column: ScrollBox, target: number): void {
	const range = Math.max(0, column.scrollHeight - column.clientHeight);
	const next = Math.max(0, Math.min(Math.round(target), range));
	if (next !== column.scrollTop) column.scrollTop = next;
}

/** The block renderer and the column's two passes, with the helpers they read, for the client bundle. */
export const WEB_PLAN_JS = [promiseBand, renderPlanFrame, contentTop, besidePane, measurePads, writeColumn, syncColumn]
	.map(pageSource)
	.join("\n\n");
