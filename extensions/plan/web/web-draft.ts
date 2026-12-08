/**
 * The review page's draft guard and its carry: a field holding comment text the page has not
 * committed, and what happens to it when the plan is rewritten under the page.
 *
 * The fifth capability out of the review client's template literal. `draftTextarea` is pure —
 * hand it the plan element and it answers the open composer's or comment editor's textarea, or
 * nothing. `guardDraft` is the rule built on it: the ways off the page refuse while a draft
 * exists, say why in the status line, and leave the cursor where the text is, so the reader is
 * not told about a draft they then have to hunt for.
 *
 * `captureComposer` is the same field as data, and `carryNotes` is the one rule that keeps it —
 * and every unsaved comment beside it — through a revision the reader did not ask for. Both
 * islands are in the page's hands, so this is a lookup over two block lists and nothing is posted.
 */

import { pageSource } from "../../../lib/kernel/core/text.ts";
import type { ClientNode } from "../../../lib/surface/page/client/dom.ts";
import type { IslandBlock } from "./web-blocks.ts";

/**
 * The open composer's or comment editor's textarea, when it holds anything a reader would lose.
 *
 * One selector for both fields: the composer hangs under a block, the editor replaces a card,
 * and either is text the page has not committed. A draft is one field at a time — opening
 * one refuses while the other holds text — so the first match is the one that matters.
 */
export function draftTextarea(planEl: ClientNode | null): { value: string; focus(): void } | null {
	const area = planEl
		? (planEl.querySelector(".bf-composer textarea, .bf-comment textarea") as {
				value: string;
				focus(): void;
			} | null)
		: null;
	return area && area.value.trim() ? area : null;
}

/**
 * Whether an action must stop because a comment is half-written, and say so if it must.
 *
 * The refusal is the status line's own sentence rather than an alert: every way off the
 * page runs this, and a modal on each of them would be four dialogs for one fact.
 */
export function guardDraft(
	planEl: ClientNode | null,
	statusEl: ClientNode | null,
	refusal: string,
	paint: (node: ClientNode, text: string, kind?: string) => void,
): boolean {
	const area = draftTextarea(planEl);
	if (!area) return false;
	if (statusEl) paint(statusEl, refusal, "error");
	area.focus();
	return true;
}

/**
 * Whether a comment card is being edited, which is the one open field a repaint cannot carry.
 *
 * A composer's text is invisible to the island, so the page can reopen it wherever its block went.
 * An edit's text is not: the card it replaces is drawn from the annotation it edits, and the
 * half-written words would be replaced by the saved ones. So the ways that repaint ask here first
 * and let the reader finish, which is the refusal the draft guard always made.
 */
export function editingCard(planEl: ClientNode | null): boolean {
	return planEl ? planEl.querySelector(".bf-comment textarea") !== null : false;
}

/** An open composer, as data a repaint can put back: where it is, what it says, and where the caret is. */
export interface ComposerCapture {
	/** The block it hangs under, when it comments on prose. */
	anchor?: number;
	/** The promise row's field and item, when it is about one of those instead. */
	field?: string;
	index?: number;
	/** The selection it quotes, which is half of what the comment will say. */
	quote: string;
	text: string;
	/** The caret's offset, so a field resumes mid-sentence rather than at its end. */
	caret: number;
}

/**
 * The open composer as data, or nothing when no field is open.
 *
 * Read at the moment a repaint is about to throw the DOM away — a frame, a conflict, a view
 * switch — so the composer can be reopened where it was rather than lost. The composer hangs
 * under its block's thread box, or under a promise row's, so that box is what says which.
 */
export function captureComposer(planEl: ClientNode | null): ComposerCapture | undefined {
	const composer = planEl ? planEl.querySelector(".bf-composer") : null;
	if (!composer) return undefined;
	const area = composer.querySelector("textarea") as {
		value?: string;
		selectionStart?: number;
		closest?(selector: string): ClientNode | null;
	} | null;
	const text = area && typeof area.value === "string" ? area.value : "";
	const caret = area && typeof area.selectionStart === "number" ? area.selectionStart : text.length;
	const quote = composer.getAttribute("data-quote") ?? "";
	const box = area && area.closest ? area.closest(".bf-comments") : null;
	if (!box) return { quote, text, caret };
	const field = box.getAttribute("data-field");
	if (field !== null && field !== "") {
		const at = box.getAttribute("data-index");
		const capture: ComposerCapture = { field, quote, text, caret };
		if (at !== null) capture.index = Number(at);
		return capture;
	}
	const anchor = Number(box.getAttribute("data-line"));
	return anchor >= 0 ? { anchor, quote, text, caret } : { quote, text, caret };
}

/**
 * Where each of `notes` belongs in `next`, carried from the blocks it was written on in `previous`.
 *
 * The evidence is the block's own text, which both islands carry: a note keeps its block exactly
 * when that block survived, and two identical blocks are matched in document order so a comment on
 * the second of them does not jump to the first. A note whose text is gone lands on the nearest
 * content block at or above its old line — a comment on a paragraph the model deleted still sits
 * where the reader left it rather than vanishing — and every note whose block is not the one it
 * named is marked `moved`, which is the card's own word for a placement this page guessed.
 */
export function carryNotes<T extends { anchor: number; moved?: boolean }>(
	previous: readonly IslandBlock[],
	next: readonly IslandBlock[],
	notes: readonly T[],
): T[] {
	const textOf = (block: IslandBlock): string => (block.lines ?? []).join("\n");
	// Identical blocks queue up in document order, so the first unclaimed one takes the next note.
	const queues = new Map<string, number[]>();
	for (const block of next) {
		if (block.kind === "blank") continue;
		const key = textOf(block);
		const queue = queues.get(key);
		if (queue) queue.push(block.start);
		else queues.set(key, [block.start]);
	}
	const content = next.filter((block) => block.kind !== "blank");
	/** The words of the block a line opens, or nothing when the line is not a block's start. */
	const textAt = (anchor: number): string => {
		const block = previous.find((candidate) => candidate.start === anchor && candidate.kind !== "blank");
		return block === undefined ? "" : textOf(block);
	};
	/** The nearest content block at or above a line, which is where a lost note goes. */
	const nearest = (anchor: number): number => {
		let found: number | undefined;
		for (const block of content) {
			if (block.start > anchor) break;
			found = block.start;
		}
		return found ?? content[0]?.start ?? anchor;
	};
	return notes.map((note) => {
		const was = textAt(note.anchor);
		const claimed = was === "" ? undefined : queues.get(was)?.shift();
		const anchor = claimed === undefined ? nearest(note.anchor) : claimed;
		const carried = { ...note, anchor };
		// Found by its own words and nothing else: a block the carry had to look for is one the reader
		// is about to read differently, whether it moved a line or only had its words changed.
		if (note.moved === true || claimed === undefined) carried.moved = true;
		return carried;
	});
}

/** The draft's rules as source, for the client bundle. */
export const WEB_DRAFT_JS = [draftTextarea, guardDraft, editingCard, captureComposer, carryNotes]
	.map(pageSource)
	.join("\n\n");
