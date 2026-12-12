/**
 * The review page's block navigation: which block is active, and how a key walks them.
 *
 * The fourth capability out of the review client's template literal. Each function takes
 * the document it reads and returns the index it computed, so the client keeps the one
 * variable (`activeIndex`) and these own the rules: clamp to the blocks that exist, start
 * at the first or last when nothing is active, and land beside the reader rather than
 * jumping to the middle of the page.
 *
 * `el` comes from the runtime, declared here because this source is spliced into the same
 * bundle; the declaration emits nothing.
 */

import { pageSource } from "@gavin-hu/pi-bytefly/lib/base/text.ts";
import type { ClientNode } from "@gavin-hu/pi-bytefly/lib/surface/page/client/dom.ts";

/** The island's view of one block, as far as navigation needs it. */
export interface IslandBlock {
	start: number;
	kind?: string;
	/** The block's source lines, for the rail control's accessible name. */
	lines?: readonly string[];
	/** A heading's own text, when the block is one. */
	text?: string;
	/** The section a note on this block is filed under: the heading above it, as the ledger keys it. */
	section?: string;
	/** How the block's section is drawn, when it is a required section. */
	primitive?: string;
	/** The cells a single-line block already spells: a claim and its proof, a mark and its path. */
	rowCells?: readonly string[];
	/** The head this row opens, when it is the first of a file group: the mark, its word and its count. */
	group?: { mark: string; label: string; count: number };
	/**
	 * The blocks this one replaced, as the last review drew them.
	 *
	 * Whole blocks, because the page renders them with the same markdown half that draws the plan: a
	 * fragment of HTML here would be a second renderer and the one thing this page never parses.
	 */
	before?: readonly OldBlock[];
}

/** One block the previous review showed: the shape `renderBlock` already takes. */
export interface OldBlock {
	start: number;
	end: number;
	kind: string;
	lines: readonly string[];
}

/**
 * The rendered blocks.
 *
 * A rebuild replaces them, so this is read fresh rather than remembered: the array a
 * caller holds goes stale the moment `renderPlan` throws the DOM away.
 */
export function blockElements(planEl: ClientNode | null): ClientNode[] {
	if (!planEl) return [];
	const nodes = planEl.querySelectorAll(".bf-block");
	const blocks: ClientNode[] = [];
	for (let i = 0; i < nodes.length; i++) {
		const block = nodes[i];
		if (block) blocks.push(block);
	}
	return blocks;
}

/**
 * Make one block active and bring it into view, or say nothing when there are no blocks.
 *
 * `null` means "nothing changed": a page with no blocks has no active block, and the
 * caller keeps the index it had rather than being reset to zero.
 */
export function setActive(planEl: ClientNode | null, index: number): number | null {
	const blocks = blockElements(planEl);
	if (blocks.length === 0) return null;
	const next = Math.max(0, Math.min(blocks.length - 1, index));
	for (let i = 0; i < blocks.length; i++) {
		const block = blocks[i];
		if (block) block.classList.toggle("bf-block--active", i === next);
	}
	const current = blocks[next];
	if (current && current.scrollIntoView) current.scrollIntoView({ block: "nearest" });
	return next;
}

/**
 * The index one step from `activeIndex`, or `null` when there is nothing to walk.
 *
 * With nothing active yet, `j` starts at the top and `k` at the bottom, which is what a
 * reader pressing either key on a fresh page expects. A view can hide blocks, and a
 * hidden block is not a place the reader can be sent: the step lands on the next block
 * they can actually see, or nowhere when the filter left none.
 */
export function moveActive(planEl: ClientNode | null, activeIndex: number, delta: number): number | null {
	const blocks = blockElements(planEl);
	if (blocks.length === 0) return null;
	const step = delta < 0 ? -1 : 1;
	const first =
		activeIndex < 0 ? (step < 0 ? blocks.length - 1 : 0) : Math.min(Math.max(activeIndex + step, 0), blocks.length - 1);
	for (let index = first; index >= 0 && index < blocks.length; index += step) {
		if (blocks[index]?.hidden !== true) return setActive(planEl, index);
	}
	return null;
}

/**
 * The rendered block and its island block for a source line, when both exist.
 *
 * Both halves are required: a rendered block with no island entry has nothing to comment
 * on, and an island entry with no rendered block is a comment the page cannot place.
 */
export function blockAtLine(
	planEl: ClientNode | null,
	blocks: readonly IslandBlock[],
	line: number,
): { wrap: ClientNode; block: IslandBlock } | null {
	const wrap = planEl ? planEl.querySelector('.bf-block[data-line="' + line + '"]') : null;
	let block: IslandBlock | undefined;
	for (const candidate of blocks) if (candidate.start === line) block = candidate;
	return wrap && block ? { wrap, block } : null;
}

/**
 * The box a node is drawn in: the one piece of geometry these rules read out of the page.
 *
 * Exported for the bundle scan: `blockAtReading` is spliced and calls it, and a helper a spliced body
 * names without the splice declaration is a `ReferenceError` on the page's first paint.
 */
export function rectOf(node: ClientNode): { top: number; bottom: number } {
	return (node as unknown as { getBoundingClientRect(): { top: number; bottom: number } }).getBoundingClientRect();
}

/**
 * The block at the reader's reading line, or the nearest one above it.
 *
 * The reading line is a third of the way down the plan's own box: the place a reader's eye sits while
 * the words under it are the ones in hand. It is the target `+ note` and a `c` with nothing selected
 * use, so the composer opens where the reader is rather than on a cursor they cannot see. A block above
 * the plan's first section is skipped: a note is filed under a section, and one that names none could
 * never be saved.
 */
export function blockAtReading(planEl: ClientNode | null, blocks: readonly IslandBlock[]): ClientNode | null {
	if (!planEl) return null;
	const box = rectOf(planEl);
	const line = box.top + (box.bottom - box.top) * 0.35;
	const candidates = blockElements(planEl).filter((wrap) => {
		const start = Number(wrap.getAttribute("data-line"));
		return blocks.some((block) => block.start === start && block.section !== undefined);
	});
	let best: ClientNode | null = candidates[0] ?? null;
	let bestGap = Number.POSITIVE_INFINITY;
	for (const wrap of candidates) {
		const rect = rectOf(wrap);
		if (rect.top <= line && rect.bottom >= line) return wrap;
		// Above the line by preference: a reader reading down has met it already.
		const gap = Math.min(Math.abs(rect.top - line), Math.abs(rect.bottom - line));
		if (gap < bestGap) {
			bestGap = gap;
			best = wrap;
		}
	}
	return best;
}

/** What the reader asked the plan to show. */
export type ReviewView = "all" | "changed" | "comments";

/** How much of the plan a view kept, so the page can say what it is hiding. */
/** Why a view has nothing of its own to show: not that it matched nothing, but which nothing. */
export type ReviewEmpty = "nothing" | "headings";

/** How much of the plan a view kept, so the page can say what it is hiding. */
export interface ViewCounts {
	shown: number;
	hidden: number;
	/**
	 * Present when the view is not `all` and matched no prose of its own, so the whole
	 * document stands in its place. The page cannot read this off the other two: `shown` is
	 * the whole document and `hidden` is zero, which is exactly what `all` reports. The reason
	 * is carried because "nothing matched" and "only headings matched" want different words:
	 * a sentence saying nothing changed would sit over a heading that visibly did.
	 */
	empty?: ReviewEmpty;
}

/** Whether a block's rail carries a comment, which is what the Comments view keeps. */
export function commented(block: ClientNode): boolean {
	return (block.className || "").split(" ").indexOf("bf-block--commented") >= 0;
}

/**
 * Keep the blocks a view asks for, and hide the rest.
 *
 * A view is a filter over what is drawn, not a second document: `All` restores every
 * block, so the reader is one click from the whole plan, and the page counts what it hid
 * beside the switch so a filtered document never reads as a short one. Headings stay in
 * every view — a paragraph without its section is a sentence without a subject — and a
 * view with nothing to show keeps the document whole rather than blanking it, saying so
 * in `empty`. A comment thread is hidden with the block it hangs under: a note with no
 * text it refers to reads as a comment on whatever happens to be above it.
 */
export function applyView(planEl: ClientNode | null, view: ReviewView, threadsRoot?: ClientNode | null): ViewCounts {
	if (!planEl) return { shown: 0, hidden: 0 };
	const blocks = blockElements(planEl);
	// One walk decides both what is hidden and what the view matched. A heading is kept by
	// every view, so it cannot be what a filter matched: `matched` counts the prose the view
	// wanted, and a heading it wanted is remembered apart, as the reason a document can be all
	// heading and no prose.
	const kept: boolean[] = [];
	let matched = 0;
	let headingMatched = false;
	for (const block of blocks) {
		const heading = block.getAttribute("data-kind") === "heading";
		const wanted =
			view === "changed" ? block.getAttribute("data-changed") === "1" : view === "comments" ? commented(block) : true;
		kept.push(view === "all" || heading || wanted);
		if (view === "all" || !wanted) continue;
		if (heading) headingMatched = true;
		else matched += 1;
	}
	// A filter that matches no prose is not a view of the plan: showing an empty page is worse
	// than showing the whole document beside the note that says which nothing it found.
	const empty: ReviewEmpty | undefined =
		view !== "all" && blocks.length > 0 && matched === 0 ? (headingMatched ? "headings" : "nothing") : undefined;
	const visible: Record<string, boolean> = {};
	// The half a moved block replaced belongs to the Changed view: `All` is the whole plan, and
	// doubling every edited block's height is not what a reader who has not asked came for. It is
	// hidden here rather than by a rule, so the one walk that decides what a view shows decides this.
	const showHalf = view === "changed";
	for (let index = 0; index < blocks.length; index++) {
		const block = blocks[index];
		if (!block) continue;
		block.hidden = !empty && kept[index] !== true;
		if (!block.hidden) visible[block.getAttribute("data-line") ?? ""] = true;
	}
	const halves = planEl.querySelectorAll("[data-diff]");
	for (let half = 0; half < halves.length; half++) {
		const node = halves[half];
		if (node !== undefined) node.hidden = !showHalf;
	}
	const threads = (threadsRoot ?? planEl).querySelectorAll(".bf-comments");
	for (let i = 0; i < threads.length; i++) {
		const thread = threads[i];
		if (!thread) continue;
		const line = thread.getAttribute("data-line");
		if (line !== null) thread.hidden = visible[line] !== true;
	}
	const shown = empty === undefined ? kept.filter((own) => own).length : blocks.length;
	return { shown, hidden: blocks.length - shown, ...(empty === undefined ? {} : { empty }) };
}

/**
 * The block rules as source, for the client bundle.
 *
 * `applyView` travels with them because the page's view control calls it on every render:
 * a name the bundle does not carry is a `ReferenceError` at the first repaint, which
 * aborts the boot before the composer and the progress bar are wired.
 */
export const WEB_BLOCKS_JS = [
	blockElements,
	setActive,
	moveActive,
	blockAtLine,
	blockAtReading,
	rectOf,
	commented,
	applyView,
]
	.map(pageSource)
	.join("\n\n");
