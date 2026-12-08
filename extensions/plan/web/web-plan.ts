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

import { pageSource } from "../../../lib/kernel/core/text.ts";
import type { ClientNode } from "../../../lib/surface/page/client/dom.ts";
import type { ComposerDeps } from "./web-composer.ts";
import type { BandLine } from "../doc/contract.ts";
import { blockElements, type IslandBlock, setActive } from "./web-blocks.ts";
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
	outlineList: ClientNode | null;
	/** The element that had focus before this frame, or null when nothing did. */
	focused: ClientNode | null;
	blocks(): readonly IslandBlock[];
	/** Whether this block is new or edited since the previous review; absent means no marks. */
	changed?(line: number): boolean;
	annotations(): readonly { anchor: number }[];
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
	/** The composer lifecycle, for the close a repaint begins with. */
	composer(): ComposerDeps;
	/** The block's content, from the Markdown half. */
	renderBlock(wrap: ClientNode, block: IslandBlock): void;
	/**
	 * The promise, as the bands drawn above the plan: the island's `bands()` lines, the same ones
	 * the terminal review renders, so the two surfaces cannot word it differently.
	 */
	promise?(): readonly BandLine[];
	/** The field notes the plan carries, so the band draws them after every repaint. */
	fieldNotes?(): readonly unknown[];
	/** Draw each row's notes and its "+" control, on the band this frame just built. */
	renderFieldNotes?(band: ClientNode): void;
	/** Open the composer on a promise row: the pointer's way into a field note. */
	openField?(from: ClientNode): void;
	/** The cards under one block, and the loose ones that lost their anchor. */
	renderComments(scope: ClientNode, line: number, label: string): void;
	renderCommentCards(scope: ClientNode, list: readonly unknown[]): void;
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
		exclusion: "p-not-doing",
		alternative: "p-considered",
	};
	// The names a reader sees, in the order the groups are drawn: one list with the rail's ids, so
	// a jump lands on a group the page has named.
	const groups: ReadonlyArray<{ kind: BandLine["kind"]; label: string }> = [
		{ kind: "outcome", label: "Promise" },
		{ kind: "check", label: "Checks" },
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
			// Every row a reader can see is a row a note can name: the page anchors a composer here,
			// and the store refuses a field or an item the plan draws no line for.
			run.setAttribute("data-field", line.kind);
			if (line.index !== undefined) run.setAttribute("data-index", String(line.index));
			band.appendChild(run);
			continue;
		}
		if (line.kind === "over" || line.kind === "because") {
			const sub = el("div", "bf-promise__sub");
			sub.textContent = `${line.kind}: ${line.text}`;
			sub.setAttribute("data-field", line.kind);
			if (line.index !== undefined) sub.setAttribute("data-index", String(line.index));
			band.appendChild(sub);
			continue;
		}
		const group = groups.find((entry) => entry.kind === line.kind);
		if (group !== undefined && group.kind !== shown) {
			const label = el("div", "bf-promise__label");
			label.textContent = group.label;
			band.appendChild(label);
			shown = group.kind;
		}
		const row = el("div", "bf-promise__row");
		row.setAttribute("data-kind", line.kind);
		// The field a note names, and the item within it: the same pair the store checks a note
		// against, so the page cannot offer a row the plan would refuse.
		row.setAttribute("data-field", line.kind);
		if (line.index !== undefined) row.setAttribute("data-index", String(line.index));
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
	closePlan: () => void,
	watch: (planEl: ClientNode | null, list: ClientNode | null, previous: SectionWatch | null) => SectionWatch | null,
	previousWatch: SectionWatch | null,
): SectionWatch | null {
	const { planEl } = deps;
	if (!planEl) return previousWatch;
	// Focus is only put back when it was inside this document to begin with.
	const keepFocus = !!(deps.focused && deps.focused !== planEl && planEl.contains(deps.focused));
	closePlan();
	const scrollTop = planEl.scrollTop;
	planEl.replaceChildren();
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
	if (promise.length > 0) {
		const band = promiseBand(promise);
		planEl.appendChild(band);
		// The notes on those rows, and the control that writes one: drawn from the page's list, so
		// this frame and the next agree about what a reader has already written.
		deps.renderFieldNotes?.(band);
	}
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
		const mine = deps.annotations().filter((annotation) => annotation.anchor === block.start);
		if (mine.length > 0) wrap.classList.add("bf-block--commented");
		const rail = el("div", "bf-block__rail");
		// A settled review takes no new comment, and neither does a page that cannot write one:
		// this control would open a composer whose note could never be saved, so it is not drawn
		// rather than drawn and refused.
		if (deps.settled?.() !== true && deps.canComment?.() !== false) {
			const add = el("button", "bf-block__add");
			add.type = "button";
			add.textContent = "+";
			add.setAttribute("aria-label", "Comment on \u201c" + label + "\u201d");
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
			badge.title = mine.length === 1 ? "1 review comment" : mine.length + " review comments";
			badge.setAttribute("role", "img");
			// A fact beside the thread, not a status: aria-live would announce the count on every
			// frame and talk over the comment being written.
			badge.setAttribute("aria-label", badge.title);
			rail.appendChild(badge);
		}
		wrap.appendChild(rail);
		wrap.addEventListener("focusin", function () {
			const next = setActive(planEl, blockElements(planEl).indexOf(wrap));
			if (next !== null) deps.setActiveIndex(next);
		});
		planEl.appendChild(wrap);
		deps.renderComments(planEl, block.start, label);
	}
	const orphans = deps.annotations().filter((annotation) => !anchored[annotation.anchor]);
	if (orphans.length > 0) {
		const box = el("div", "bf-comments bf-comments--orphans");
		box.setAttribute("role", "list");
		box.setAttribute("aria-label", "Comments not attached to a current block");
		const note = el("p");
		note.textContent = "Comments not attached to a current block";
		box.appendChild(note);
		deps.renderCommentCards(box, orphans);
		planEl.appendChild(box);
	}
	planEl.scrollTop = scrollTop;
	// The DOM was rebuilt, so the active block's class is gone; restore it in place rather
	// than scrolling, so the keyboard resumes where the reviewer was.
	const activeIndex = deps.activeIndex();
	const active = activeIndex >= 0 ? blockElements(planEl)[activeIndex] : null;
	if (active) active.classList.add("bf-block--active");
	// A write asks for the card it changed; a stream frame asks for nothing, so the old tab
	// stop falls back to the block's control. An empty thread has no card to take it.
	const hint = deps.focusAfter ? deps.focusAfter() : null;
	let wanted: ClientNode | null = null;
	if (hint) {
		const thread = planEl.querySelector('.bf-comments[data-line="' + hint.line + '"]');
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

/** The block renderer as source, for the client bundle. */
export const WEB_PLAN_JS = [promiseBand, renderPlanFrame].map(pageSource).join("\n\n");
