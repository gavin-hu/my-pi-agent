/**
 * The review page's composer lifecycle: closing it, reopening the one a reload interrupted,
 * and opening it on the block the keyboard is on.
 *
 * The sixth capability out of the review client's template literal, and the first that
 * needs a bundle rather than a list of arguments: closing touches the page, the status
 * line, the sentence that names a half-written comment, and the draft store — so those
 * arrive as one `ComposerDeps` the client builds where the state already exists. What
 * `openComposer` does with the block stays in `web-comments.ts`, which owns the form.
 */

import { pageSource } from "../../../lib/base/text.ts";
import type { ClientNode } from "../../../lib/surface/page/client/dom.ts";
import { blockAtLine, blockElements, type IslandBlock, setActive } from "./web-blocks.ts";

/** What opening a composer takes: the block the note is about, a quote, and any draft. */
export interface ComposerTarget {
	/** The block the card is placed over. */
	wrap: ClientNode;
	/** The block it is about, which is also the section the note is filed under. */
	block: IslandBlock;
	/** Where the draft's selection sat, when a reload is putting the card back. */
	offset?: { start: number; end: number };
}

/** What the intent row had chosen, restored with a draft. */
export interface ComposerChoice {
	intent?: string;
	scope?: string;
}

/** What opening a composer takes: the block, its island entry, a quote, and any draft. */
export type OpenComposer = (
	target: ComposerTarget,
	quote: string,
	initial?: string,
	chosen?: ComposerChoice,
) => void;

/** What the lifecycle reads of the page. Built where the state lives, once per call. */
export interface ComposerDeps {
	planEl: ClientNode | null;
	statusEl: ClientNode | null;
	/** The sentence that names a half-written comment, so a stale one can be cleared. */
	refusal: string;
	/** Whether the review has ended, so a key opens no composer for it. */
	settled?(): boolean;
	/** The block a live selection starts in, when the reader has selected something. */
	selected?(): ComposerTarget | null;
	/** The block at the reading line, when the page can measure one. */
	reading?(): ComposerTarget | null;
	/** The reader's selection inside one block, as the page reads a quote. */
	quoteIn?(wrap: ClientNode): string;
	setStatus(text: string, kind?: string): void;
	saveDraft(): void;
	open: OpenComposer;
}

/**
 * Close the composer, and drop the text it was holding.
 *
 * A close is the reader's Cancel or Esc, or the commit that turned the text into a
 * comment: either way the composer is not somewhere to resume from, so the draft does not
 * keep it. What protects a half-written comment is the guards on the ways out — a repaint
 * that would close a composer asks first (`guardDraft`), the view control included — not
 * this function. A close with nothing open must not rewrite, and so drop, a draft a reload
 * restored.
 */
export function closeComposer(deps: ComposerDeps): void {
	// The document, because the composer's box can be drawn in the notes column as well as in the
	// pane: a guard that looked only inside `#plan` would leave an open field behind a repaint.
	const scope = deps.planEl ? (deps.planEl.ownerDocument ?? deps.planEl) : null;
	const open = scope ? scope.querySelector(".bf-composer") : null;
	if (open) open.remove();
	const composing = deps.planEl ? deps.planEl.querySelectorAll(".bf-block--composing") : [];
	for (let i = 0; i < composing.length; i++) composing[i]?.classList.remove("bf-block--composing");
	// The only status a composer leaves behind is the refusal to leave it; once the draft is
	// gone that sentence is stale.
	if (deps.statusEl && deps.statusEl.textContent === deps.refusal) deps.setStatus("");
	// The composer is gone, so recomputing the draft now is what forgets the text it held —
	// a close is not a pause — while the comments this writer added stay in it.
	if (open) deps.saveDraft();
}

/**
 * Reopen the composer a reload or a repaint interrupted, once its block has rendered.
 *
 * A review that has settled, been approved, or been closed has no draft to restore: the
 * text belonged to a page that is no longer asking.
 */
export function reopenComposer(
	deps: ComposerDeps,
	typing:
		| {
				anchor?: number;
				quote?: string;
				text?: string;
				caret?: number;
				intent?: string;
				scope?: string;
				/** The selection's character range in that block, so the card lands on the same words. */
				offset?: [number, number];
		  }
		| undefined,
	settled: { saved: boolean; approved: boolean; closed: boolean },
	blocks: readonly IslandBlock[],
): void {
	if (!typing || settled.saved || settled.approved || settled.closed) return;
	// The quote a note carries, read once for the branch below.
	const quote = typing.quote || "";
	if (typing.anchor === undefined) return;
	const target = blockAtLine(deps.planEl, blocks, typing.anchor);
	if (!target) return;
	deps.open(
		{
			wrap: target.wrap,
			block: target.block,
			...(typing.offset === undefined ? {} : { offset: { start: typing.offset[0], end: typing.offset[1] } }),
		},
		quote,
		typing.text,
		{
			...(typing.intent === undefined ? {} : { intent: typing.intent }),
			...(typing.scope === undefined ? {} : { scope: typing.scope }),
		},
	);
	// A composer reopened at its first character reads as a different sentence, so the caret goes
	// back where the reader left it — once the block exists again, which is after the open above.
	if (typing.caret === undefined) return;
	// The document, because the composer's box can sit in the notes column: the caret must find it
	// wherever the page drew it.
	const scope = deps.planEl ? (deps.planEl.ownerDocument ?? deps.planEl) : null;
	const area = scope
		? (scope.querySelector(".bf-composer textarea") as unknown as {
				setSelectionRange?(start: number, end: number): void;
			} | null)
		: null;
	area?.setSelectionRange?.(typing.caret, typing.caret);
}

/**
 * Open the composer where the reader is: on the selected words, else at the reading line.
 *
 * The keyboard cursor is not a target — `activeIndex` only moves when a block's control takes focus,
 * so a reader who never touched one has no cursor at all, and the old rule opened the composer on the
 * plan's H1. The pointer decides: a selection names its block, and with nothing selected the block at a
 * third of the way down the plan does. `activeIndex` is left as the last resort for a page that can
 * measure nothing, which is a stand-in rather than a review.
 *
 * The index is returned so the client keeps its one `activeIndex`: opening a composer is a
 * navigation, and the block the reader lands on is the block they are commenting on.
 */
export function commentOnActive(deps: ComposerDeps, activeIndex: number, blocks: readonly IslandBlock[]): number {
	// A settled review takes no new comment, so the key opens nothing rather than a
	// composer whose note could never be saved.
	if (deps.settled?.() === true) return activeIndex;
	if (blockElements(deps.planEl).length === 0) return activeIndex;
	const chosen = deps.selected?.() ?? deps.reading?.() ?? null;
	if (chosen) {
		deps.open(chosen, deps.quoteIn?.(chosen.wrap) ?? "");
		const at = blockElements(deps.planEl).indexOf(chosen.wrap);
		return at < 0 ? activeIndex : (setActive(deps.planEl, at) ?? activeIndex);
	}
	const index = activeIndex < 0 ? (setActive(deps.planEl, 0) ?? activeIndex) : activeIndex;
	const wrap = blockElements(deps.planEl)[Math.max(0, index)];
	if (!wrap) return index;
	const target = blockAtLine(deps.planEl, blocks, Number(wrap.getAttribute("data-line")));
	if (target) deps.open({ wrap: target.wrap, block: target.block }, "");
	return index;
}

/** The composer lifecycle as source, for the client bundle. */
export const WEB_COMPOSER_JS = [closeComposer, reopenComposer, commentOnActive].map(pageSource).join("\n\n");
