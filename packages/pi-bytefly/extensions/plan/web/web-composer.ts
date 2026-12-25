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

import { pageSource } from "@gavin-hu/pi-bytefly/lib/base/text.ts";
import type { ClientNode } from "@gavin-hu/pi-bytefly/lib/surface/page/client/dom.ts";
import { NOTE_KINDS, NOTE_SCOPES } from "../doc/notes.ts";
import type { IslandBlock } from "./web-blocks.ts";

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
export type OpenComposer = (target: ComposerTarget, quote: string, initial?: string, chosen?: ComposerChoice) => void;

/** What the lifecycle reads of the page. Built where the state lives, once per call. */
export interface ComposerDeps {
	planEl: ClientNode | null;
	/** The page's block helpers, spliced beside this lifecycle in the same client scope. */
	blockAtLine(
		planEl: ClientNode | null,
		blocks: readonly IslandBlock[],
		line: number,
	): { wrap: ClientNode; block: IslandBlock } | null;
	blockElements(planEl: ClientNode | null): ClientNode[];
	setActive(planEl: ClientNode | null, index: number): number | null;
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
	const target = deps.blockAtLine(deps.planEl, blocks, typing.anchor);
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
	if (deps.blockElements(deps.planEl).length === 0) return activeIndex;
	const chosen = deps.selected?.() ?? deps.reading?.() ?? null;
	if (chosen) {
		deps.open(chosen, deps.quoteIn?.(chosen.wrap) ?? "");
		const at = deps.blockElements(deps.planEl).indexOf(chosen.wrap);
		return at < 0 ? activeIndex : (deps.setActive(deps.planEl, at) ?? activeIndex);
	}
	const index = activeIndex < 0 ? (deps.setActive(deps.planEl, 0) ?? activeIndex) : activeIndex;
	const wrap = deps.blockElements(deps.planEl)[Math.max(0, index)];
	if (!wrap) return index;
	const target = deps.blockAtLine(deps.planEl, blocks, Number(wrap.getAttribute("data-line")));
	if (target) deps.open({ wrap: target.wrap, block: target.block }, "");
	return index;
}

/**
 * Where the card goes, in the browser's own voices.
 *
 * The anchor is a range over nodes a frame throws away, so it is read as offsets into the block's words
 * and rebuilt from them; the layer is a sibling of the document, because a card among the blocks would
 * die with them; and the mark is the Highlight API's, because the page is inert and a wrapped `<mark>`
 * would have to be unwrapped out of rendered markdown on every frame. Raw JS rather than spliced
 * functions: every one of these reads `document`, `window` or `CSS`, which the page's TypeScript does
 * not carry types for, and the fragment is spliced into the one bundle scope that holds them.
 */
const WEB_ANCHOR_JS = String.raw`  /** The reader's selection inside this block, or null when there is none or it starts elsewhere. */
  function selectionRangeIn(wrap) {
    var selection = window.getSelection && window.getSelection();
    if (!selection || selection.isCollapsed || !selection.rangeCount) return null;
    var range = selection.getRangeAt(0);
    return wrap.contains(range.commonAncestorContainer) ? range : null;
  }

  function selectionIn(wrap) {
    var range = selectionRangeIn(wrap);
    if (!range) return "";
    return clipQuote(range.toString().replace(/\s+/g, " ").trim(), limits.quote).quote;
  }

  /**
   * The block's words as one string, and the text nodes they are drawn in.
   *
   * A selection is a range over nodes a frame threw away; a note is anchored to a place in the block's
   * words, so the anchor is read as offsets into this walk and rebuilt from it. Two selections on one
   * line are two anchors, which "data-line" alone cannot say.
   */
  function textRunOf(wrap) {
    var run = { nodes: [], text: "" };
    var walker = document.createTreeWalker(wrap, NodeFilter.SHOW_TEXT, null);
    var node = walker.nextNode();
    while (node) {
      run.nodes.push({ node: node, start: run.text.length });
      run.text += node.nodeValue || "";
      node = walker.nextNode();
    }
    return run;
  }

  /** Where a range sits in this block's words, or null when it is not this block's. */
  function offsetIn(wrap, range) {
    if (!range || !wrap.contains(range.commonAncestorContainer)) return null;
    var run = textRunOf(wrap);
    var start = -1;
    var end = -1;
    for (var i = 0; i < run.nodes.length; i++) {
      var entry = run.nodes[i];
      if (start < 0 && entry.node === range.startContainer) start = entry.start + range.startOffset;
      if (entry.node === range.endContainer) { end = entry.start + range.endOffset; break; }
    }
    if (start < 0 || end < 0) return null;
    return end > start ? { start: start, end: end } : { start: end, end: start };
  }

  /** The range those offsets name in the block as it is drawn now, or null when the words went. */
  function rangeAt(wrap, offsets) {
    if (!offsets) return null;
    var run = textRunOf(wrap);
    if (offsets.start < 0 || offsets.end > run.text.length || offsets.end <= offsets.start) return null;
    var range = document.createRange();
    var opened = false;
    for (var i = 0; i < run.nodes.length; i++) {
      var entry = run.nodes[i];
      var length = (entry.node.nodeValue || "").length;
      if (!opened && offsets.start >= entry.start && offsets.start <= entry.start + length) {
        range.setStart(entry.node, offsets.start - entry.start);
        opened = true;
      }
      if (opened && offsets.end >= entry.start && offsets.end <= entry.start + length) {
        range.setEnd(entry.node, offsets.end - entry.start);
        break;
      }
    }
    return opened ? range : null;
  }

  // The words the card is about, painted with the CSS Highlight API and not wrapped in a mark: the
  // page is inert, and a mark wrapped into rendered markdown would have to be unwrapped out of it on
  // every frame. A browser without the API paints nothing and loses a cue, never the note.
  var ANCHOR_MARK = "review-anchor";

  function paintAnchorMark(range) {
    try {
      if (!window.CSS || !CSS.highlights || typeof Highlight !== "function") return;
      CSS.highlights.set(ANCHOR_MARK, new Highlight(range));
    } catch (error) {}
  }

  function clearAnchorMark() {
    try {
      if (window.CSS && CSS.highlights) CSS.highlights.delete(ANCHOR_MARK);
    } catch (error) {}
  }

  /**
   * The layer the card hangs in: a sibling of the document, made once and never replaced.
   *
   * The frame rebuilds every block of "#plan", so a card inside it would die with the nodes it was
   * pointing at. A page with no pane — a stand-in in a unit test — has no layer, and the card keeps
   * today's placement in the thread box.
   */
  function layerOf() {
    var pane = planEl && planEl.parentNode;
    if (!pane || !pane.appendChild) return null;
    var layer = pane.querySelector ? pane.querySelector(".bf-layer") : null;
    if (layer) return layer;
    layer = el("div", "bf-layer");
    pane.appendChild(layer);
    return layer;
  }

  /** The offset pair a card carries, or null when it was opened on a block and not on words. */
  function offsetsOf(card) {
    var raw = card.getAttribute("data-offset") || "";
    var pair = raw.split("-");
    if (pair.length !== 2) return null;
    var start = Number(pair[0]);
    var end = Number(pair[1]);
    if (isNaN(start) || isNaN(end) || end <= start) return null;
    return { start: start, end: end };
  }

  /** The rect a card is placed from: the words when they are still on the page, else the block. */
  function anchorRectOf(wrap, offsets) {
    var range = rangeAt(wrap, offsets);
    if (!range) return wrap.getBoundingClientRect();
    paintAnchorMark(range);
    return range.getBoundingClientRect();
  }

  /**
   * Mark the card with the edge its words left, or clear the mark while they are on the pane.
   *
   * The line is the card's own: pinned, it sits over the pane's first or last lines, and without a
   * word about why it would read as a comment on them.
   */
  function pinCard(card, rect, box) {
    var side = rect.bottom < box.top ? "above" : rect.top > box.bottom ? "below" : "";
    var line = card.querySelector ? card.querySelector(".bf-composer__pin") : null;
    if (!side) {
      if (line) line.remove();
      card.removeAttribute("data-pinned");
      return "";
    }
    if (!line) {
      line = el("p", "bf-composer__pin");
      card.appendChild(line);
    }
    line.textContent = side === "above"
      ? "The words this note is about are above."
      : "The words this note is about are below.";
    card.setAttribute("data-pinned", side);
    return side;
  }

  /**
   * Place the card under the words it is about: 8px below the last line of the selection, flipped
   * above when the card would leave the pane, and clamped to the pane's width so a selection at the
   * right edge still reads. "data-flip", "data-offset" and "data-pinned" are the facts a reader (and
   * a suite) can see.
   *
   * The words can scroll out of the pane while the card is open. Pinned to the edge they left by, the
   * card is still the reader's and still over nothing it is about, so it says which way they went:
   * closing instead would be closeComposer, which drops the text being written. The line is written
   * before the card is measured, because a pinned card is taller and the clamp must include it.
   */
  function placeCard(layer, card, rect) {
    if (!rect) return;
    var box = layer.getBoundingClientRect();
    var side = pinCard(card, rect, box);
    var width = card.offsetWidth || 0;
    var height = card.offsetHeight || 0;
    var left = Math.max(0, Math.min(rect.left - box.left, box.width - width));
    var below = rect.bottom - box.top + 8;
    var above = rect.top - box.top - 8 - height;
    // The side a card was placed on is the side it keeps while its words are on the pane: a card that
    // jumped from above them to below them mid-scroll would be the same bug in a new coat. It leaves
    // that side only when the room for it is gone.
    var was = card.getAttribute("data-flip");
    var flip = was === "above" ? above >= 0 : below + height > box.height && above >= 0;
    var top = flip ? above : below;
    if (side === "above") top = 8;
    else if (side === "below") top = Math.max(0, box.height - height - 8);
    card.style.left = left + "px";
    card.style.top = top + "px";
    card.setAttribute("data-flip", flip ? "above" : "below");
  }

  /**
   * Put the open card back over the words it was opened on, after a frame rebuilt every block.
   *
   * A frame replaces the nodes the card was placed from, so the anchor is re-read from the offsets it
   * kept. A block the plan has lost is nothing to be under, so the card closes rather than hanging
   * over a document it no longer describes.
   */
  function repositionComposer() {
    var layer = layerOf();
    if (!layer) return;
    var card = layer.querySelector(".bf-composer");
    if (!card) return;
    var wrap = planEl ? planEl.querySelector('.bf-block[data-line="' + (card.getAttribute("data-line") || "") + '"]') : null;
    if (!wrap) { clearAnchorMark(); closeOpenComposer(); return; }
    placeCard(layer, card, anchorRectOf(wrap, offsetsOf(card)));
  }
`;

/** The vocabulary as the page reads it: the kinds a note may wear, which are the record's two.
 *
 * `refine` is the record's third kind and stays there — a stored ledger note reads, and the
 * terminal's composer still offers it — but it is not a kind the page hands a reader: a direction is
 * the page's own door (#1685), so a note here is an argument or a question.
 */
const PAGE_KINDS = NOTE_KINDS.filter((kind) => kind.id !== "refine");
const INTENT_IDS = JSON.stringify(PAGE_KINDS.map((kind) => kind.id));
const INTENT_KINDS = JSON.stringify(
	Object.fromEntries(
		PAGE_KINDS.map((kind) => [kind.id, { obligation: kind.obligation, add: kind.add, hint: kind.hint }]),
	),
);
const INTENT_SCOPES = JSON.stringify(NOTE_SCOPES);
/**
 * The row that says what a note is, and how far a refine reaches.
 *
 * It is the fifth reader of the kinds table in `doc/notes.ts` and the only one in the page: the pills,
 * the gloss under them, the composer's own button and its placeholder are the table's words, inlined
 * here so the page can never name a kind the ledger does not have.
 */
const WEB_ROW_JS = String.raw`  // The record's vocabulary, read from the table that owns it (doc/notes.ts) when this bundle is
  // written: an id the page knew and the ledger did not would be a save refused after the reader
  // pressed Add. The page keeps no list of its own.
  var INTENTS = ${INTENT_IDS};
  var INTENT_KINDS = ${INTENT_KINDS};
  var SCOPES = ${INTENT_SCOPES};

  /** What a kind puts on the composer: the button it adds with, and the hint in the field. */
  function intentCopy(intent) {
    return INTENT_KINDS[intent] || INTENT_KINDS.note;
  }

  /**
   * The answers a note can carry, as one radio row with the gloss under it.
   *
   * The page offers the record's two: a note and an ask. A refine is the page's own door (#1685), not
   * a kind a reader picks here, so the reach chip a refine used to draw is gone with it — the record
   * still reads a stored refine's scope, and the card renders it.
   *
   * One row, built twice: the composer that writes a note and the editor that reopens one share the
   * vocabulary. onChange runs on the reader's press and not on the first paint, so opening an editor
   * marks nothing dirty.
   *
   * The gloss answers "what does this word mean" where the choice is made: the table's own clause,
   * under the pills, following the press — a reader who never opens the docs still meets it.
   */
  function intentRow(initialIntent, initialScope, onChange) {
    var state = {
      intent: INTENT_KINDS[initialIntent] ? initialIntent : "note",
      scope: initialScope || "section"
    };
    var wrap = el("div", "bf-intents");
    var row = el("div", "bf-intents__row");
    var kinds = el("div", "bf-intents__kinds");
    // One answer out of two, so this is a radio group and not two switches: a screen reader says
    // which is chosen and how many there are, and the arrow keys move the choice as a group does.
    kinds.setAttribute("role", "radiogroup");
    kinds.setAttribute("aria-label", "What this note is");
    var gloss = el("p", "bf-intents__gloss");
    var buttons = [];
    var show = function (changed) {
      wrap.setAttribute("data-intent", state.intent);
      wrap.setAttribute("data-scope", state.scope);
      buttons.forEach(function (button) {
        var on = button.getAttribute("data-intent") === state.intent;
        button.setAttribute("aria-checked", on ? "true" : "false");
        // A radio group is one tab stop: the chosen answer holds the key, its neighbour a click.
        button.setAttribute("tabindex", on ? "0" : "-1");
      });
      gloss.textContent = intentCopy(state.intent).obligation + ".";
      if (changed && onChange) onChange(state.intent, state.scope);
    };
    INTENTS.forEach(function (name) {
      var button = el("button");
      button.type = "button";
      button.className = "bf-btn bf-intent";
      button.setAttribute("role", "radio");
      button.setAttribute("data-intent", name);
      button.textContent = name.charAt(0).toUpperCase() + name.slice(1);
      button.addEventListener("click", function () {
        state.intent = name;
        show(true);
      });
      // Arrow keys are the group's own: they move the choice and the focus together, which is what a
      // radio group promises and what the tab key alone cannot give.
      button.addEventListener("keydown", function (event) {
        var step = event.key === "ArrowRight" || event.key === "ArrowDown" ? 1
          : event.key === "ArrowLeft" || event.key === "ArrowUp" ? -1 : 0;
        if (step === 0) return;
        event.preventDefault();
        var at = (INTENTS.indexOf(state.intent) + step + INTENTS.length) % INTENTS.length;
        state.intent = INTENTS[at];
        show(true);
        buttons[at].focus();
      });
      buttons.push(button);
      kinds.appendChild(button);
    });
    row.appendChild(kinds);
    wrap.appendChild(row);
    wrap.appendChild(gloss);
    show(false);
    return { el: wrap, state: state };
  }`;

/**
 * The composer lifecycle as source, for the client bundle.
 *
 * The lifecycle is spliced from the functions above; the anchor block and the row that says what a
 * note is are appended as the raw JS they are — the row travels here because the composer and the
 * card's editor both build it, and neither owns the vocabulary it draws.
 */
export const WEB_COMPOSER_JS =
	[closeComposer, reopenComposer, commentOnActive].map(pageSource).join("\n\n") +
	"\n\n" +
	WEB_ANCHOR_JS +
	"\n\n" +
	WEB_ROW_JS;
