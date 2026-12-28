/**
 * The review page's draft guard: a field holding note text the page has not committed, and what
 * happens to it when the plan is rewritten under the page.
 *
 * The fifth capability out of the review client's template literal. `draftTextarea` is pure —
 * hand it the plan element and it answers the open composer's or comment editor's textarea, or
 * nothing. `guardDraft` is the rule built on it: the ways off the page refuse while a draft
 * exists, say why in the status line, and leave the cursor where the text is, so the reader is
 * not told about a draft they then have to hunt for.
 *
 * `captureComposer` is the same field as data, so a repaint or a conflict can put the composer
 * back where it was. What a note is *about* is a section and a quote, which a rewrite cannot move,
 * so nothing here re-anchors a note: the word-share carry and its `moved` flag are gone.
 */

import { pageSource } from "@gavin-hu/pi-bytefly/lib/base/page-source.ts";
import type { ClientNode } from "@gavin-hu/pi-bytefly/lib/surface/page/client/dom.ts";

/**
 * The open composer's or comment editor's textarea, when it holds anything a reader would lose.
 *
 * One selector for both fields: the composer hangs under a block, the editor replaces a card,
 * and either is text the page has not committed. A draft is one field at a time — opening
 * one refuses while the other holds text — so the first match is the one that matters.
 */
export function draftTextarea(planEl: ClientNode | null): { value: string; focus(): void } | null {
	// The document, not the pane: a note card is drawn in the notes column beside the document, so a
	// guard that looked only inside `#plan` would find no editor there and let a repaint overwrite
	// half-written words. A node with no document — a test's stand-in — is its own scope.
	const scope = planEl ? (planEl.ownerDocument ?? planEl) : null;
	const area = scope
		? (scope.querySelector(".bf-composer textarea, .bf-comment textarea") as {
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
 * Whether a note card is being edited, which is the one open field a repaint cannot carry.
 *
 * A composer's text is invisible to the island, so the page can reopen it wherever its block went.
 * An edit's text is not: the card it replaces is drawn from the annotation it edits, and the
 * half-written words would be replaced by the saved ones. So the ways that repaint ask here first
 * and let the reader finish, which is the refusal the draft guard always made.
 */
export function editingCard(planEl: ClientNode | null): boolean {
	const scope = planEl ? (planEl.ownerDocument ?? planEl) : null;
	return scope ? scope.querySelector(".bf-comment textarea") !== null : false;
}

/** An open composer, as data a repaint can put back: where it is, what it says, and where the caret is. */
export interface ComposerCapture {
	/** The block it hangs under: 0-based source line. */
	anchor?: number;
	/** The selection it quotes, which is half of what the note will say. */
	quote: string;
	text: string;
	/** The caret's offset, so a composer resumes mid-sentence rather than at its end. */
	caret: number;
	/** What the reader had chosen: a restore that dropped this would file a refine as a note. */
	intent?: string;
	scope?: string;
	/** The selection's character range in the block, so the card lands on the same words again. */
	offset?: [number, number];
}

/** The selection's range in the block, as the card carries it: "start-end", or nothing. */
export function offsetOf(composer: ClientNode): [number, number] | undefined {
	const raw = composer.getAttribute("data-offset") ?? "";
	const pair = raw.split("-");
	if (pair.length !== 2) return undefined;
	const start = Number(pair[0]);
	const end = Number(pair[1]);
	if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return undefined;
	return [start, end];
}

/**
 * What the composer's intent row has chosen, as the draft keeps it.
 *
 * Exported because `captureComposer` names it and a spliced body may only call what this module's
 * declaration carries: an unlisted helper throws at boot with nothing red.
 */
export function chosenOf(composer: ClientNode): { intent?: string; scope?: string } {
	const intent = composer.getAttribute("data-intent");
	const scope = composer.getAttribute("data-scope");
	return {
		...(intent === null || intent === "" ? {} : { intent }),
		...(scope === null || scope === "" ? {} : { scope }),
	};
}

/**
 * The open composer as data, or nothing when no field is open.
 *
 * Read at the moment a repaint is about to throw the DOM away — a frame, a conflict, a view
 * switch — so the composer can be reopened where it was rather than lost. The composer hangs
 * under its block's thread box, so that box is what says which block it is about.
 */
export function captureComposer(planEl: ClientNode | null): ComposerCapture | undefined {
	const scope = planEl ? (planEl.ownerDocument ?? planEl) : null;
	const composer = scope ? scope.querySelector(".bf-composer") : null;
	if (!composer) return undefined;
	const area = composer.querySelector("textarea") as {
		value?: string;
		selectionStart?: number;
		closest?(selector: string): ClientNode | null;
	} | null;
	const text = area && typeof area.value === "string" ? area.value : "";
	const caret = area && typeof area.selectionStart === "number" ? area.selectionStart : text.length;
	const quote = composer.getAttribute("data-quote") ?? "";
	const chosen = chosenOf(composer);
	const offset = offsetOf(composer);
	const box = area && area.closest ? area.closest(".bf-comments") : null;
	const line = box ? Number(box.getAttribute("data-line")) : Number(composer.getAttribute("data-line"));
	const anchor = Number.isFinite(line) && line >= 0 ? line : undefined;
	const rest = { quote, text, caret, ...chosen, ...(offset === undefined ? {} : { offset }) };
	return anchor === undefined ? rest : { anchor, ...rest };
}

/** What storing a draft reads of the page: who may write, and where the write goes. */
export interface DraftStoreDeps {
	/** Whether this page may write at all: a viewer writes nothing, and a settled review writes nothing. */
	writable(): boolean;
	/** The review's mount on the session's server, e.g. `/plan/3f9c21aa`. */
	base(): string;
	/** The page's own credential, which every write echoes. */
	token(): string;
	setStatus(text: string, kind?: string): void;
	post(url: string, body: unknown): Promise<{ ok: boolean; body: unknown }>;
}

/**
 * Store one draft note on the server, so the plan carries it before any round does.
 *
 * A draft is written when the reader makes it rather than when they send it: the other surface reads
 * the same plan, a reload restores what this tab has not sent, and the round's save is what promotes
 * it. One write per add — never per keystroke — and a refusal is not a loss: the note is still in this
 * tab's list and rides the round when the reader sends it, so the status says what is true rather than
 * taking the note away.
 */
export function storeDraft(deps: DraftStoreDeps, note: Record<string, unknown>): void {
	if (!deps.writable()) return;
	deps
		.post(`${deps.base()}/api/draft?token=${encodeURIComponent(deps.token())}`, { note })
		.then((result) => {
			if (result.ok) return;
			const body = result.body as { error?: unknown } | null;
			const why = body && typeof body.error === "string" ? body.error : "the review server refused it";
			deps.setStatus(`The note is in this tab only: ${why}`, "error");
		})
		.catch(() => {
			deps.setStatus("The note is in this tab only: the review server did not answer.", "error");
		});
}

/** The draft's rules as source, for the client bundle. */
export const WEB_DRAFT_JS = [draftTextarea, guardDraft, editingCard, chosenOf, offsetOf, captureComposer, storeDraft]
	.map(pageSource)
	.join("\n\n");
