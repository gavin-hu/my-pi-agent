/**
 * The review page's drafts: one record per draft, the text a composer holds, and what comes back
 * after a reload.
 *
 * A record is keyed by an id the page mints, because the anchor is a *field*: a line moves when the
 * diff does, and a draft named by where it was cannot be deleted by the composer it became.
 *
 * What a draft *is* (its span, its record, where it comes back) is one capability, while the thread
 * it becomes belongs to the comments module. The cursor, the row lookup, and the composer the
 * restore reopens arrive through the deps interface, so every rule here is driven by a unit suite
 * with in-memory storage and a plain node tree.
 */

import { pageSource } from "@gavin-hu/pi-bytefly/lib/base/page-source.ts";
import { pathRef as pathRefImpl, plural as pluralImpl } from "@gavin-hu/pi-bytefly/lib/base/text.ts";
import {
	clearStoredDraft as clearStoredDraftImpl,
	mintDraftId as mintDraftIdImpl,
	readStoredDraft as readStoredDraftImpl,
	writeStoredDraft as writeStoredDraftImpl,
} from "@gavin-hu/pi-bytefly/lib/surface/page/note/draft.ts";
import {
	commentBody as commentBodyImpl,
	nodeList as nodeListImpl,
	numberedRows as numberedRowsImpl,
	rowAnchor as rowAnchorImpl,
	rowFor as rowForImpl,
	sectionFor as sectionForImpl,
	type ComposerOptions,
	type ComposerSpan,
	type DraftRecord,
	type ReviewData,
	type ReviewDocument,
	type ReviewEvent,
	type ReviewNode,
	type ReviewWindow,
	type UnplaceableDraft,
} from "./client-state.ts";

// Page-scope bindings for spliced bodies: the host's transpiler rewrites imported call sites to
// namespaces the page never defines, while a local binding stays bare.
const clearStoredDraft = clearStoredDraftImpl;
const commentBody = commentBodyImpl;
const mintDraftId = mintDraftIdImpl;
const nodeList = nodeListImpl;
const numberedRows = numberedRowsImpl;
const pathRef = pathRefImpl;
const plural = pluralImpl;
const readStoredDraft = readStoredDraftImpl;
const rowAnchor = rowAnchorImpl;
const rowFor = rowForImpl;
const sectionFor = sectionForImpl;
const writeStoredDraft = writeStoredDraftImpl;

export interface DraftsDeps {
	doc: ReviewDocument;
	win: ReviewWindow;
	data: ReviewData;
	rev: string;
	DRAFT_KEY: string;
	unplaceableDrafts: UnplaceableDraft[];
	composer(path: string, line: number, side: string, opts: ComposerOptions): void;
	paintSend(): void;
	paintOrphans(): void;
	liveFlush(): void;
	toast(message: string): void;
	now(): number;
	random(): number;
}

export type DraftAll = Record<string, DraftRecord>;

export function storedDrafts(deps: Pick<DraftsDeps, "win" | "DRAFT_KEY">): DraftAll {
	const kept = readStoredDraft(deps.win.sessionStorage, deps.DRAFT_KEY);
	return kept && typeof kept === "object" ? (kept as DraftAll) : {};
}

export function writeDrafts(deps: Pick<DraftsDeps, "win" | "DRAFT_KEY">, all: DraftAll): void {
	if (Object.keys(all).length === 0) clearStoredDraft(deps.win.sessionStorage, deps.DRAFT_KEY);
	else writeStoredDraft(deps.win.sessionStorage, deps.DRAFT_KEY, all);
}

/**
 * A draft's identity, unique against the store it is written into rather than against the clock.
 *
 * The clock and the random suffix make a collision unlikely; the loop against the store makes it
 * impossible for the drafts this page is holding, which is the whole set a reload can confuse — a
 * collision brings one reviewer's text back under another draft's name.
 */
export function newDraftId(deps: Pick<DraftsDeps, "now" | "random">, all: DraftAll): string {
	return mintDraftId(deps.now(), deps.random(), (id) => !!(all && all[id]));
}

export function keepDraft(
	deps: Pick<DraftsDeps, "win" | "DRAFT_KEY" | "rev" | "now" | "random">,
	span: ComposerSpan,
): void {
	const all = storedDrafts(deps);
	const id = span.id || newDraftId(deps, all);
	if (span.text === "") delete all[id];
	else {
		all[id] = {
			id: id,
			rev: deps.rev,
			path: span.path,
			line: span.line,
			side: span.side,
			endLine: span.endLine,
			quote: span.quote,
			parent: span.parent,
			text: span.text,
		};
	}
	writeDrafts(deps, all);
}

/**
 * The span a composer stands for: its anchor, the reply it answers, the lines it covers, what it
 * quotes, and the text typed in it. One reader, so the draft record, the flush and the write cannot
 * disagree about what the box names.
 */
export function composerSpan(wrap: ReviewNode): ComposerSpan {
	const areaNode = wrap.querySelector(".bf-textarea");
	const endLine = Number(wrap.getAttribute("data-end-line"));
	return {
		id: wrap.getAttribute("data-draft-id"),
		path: wrap.getAttribute("data-path") ?? "",
		line: Number(wrap.getAttribute("data-line")),
		side: wrap.getAttribute("data-side") ?? "",
		endLine: endLine > 0 ? endLine : undefined,
		quote: wrap.getAttribute("data-quote") || undefined,
		parent: wrap.getAttribute("data-parent") || undefined,
		text: areaNode ? areaNode.value : "",
	};
}

export function forgetDraft(deps: Pick<DraftsDeps, "win" | "DRAFT_KEY">, id: string): void {
	const all = storedDrafts(deps);
	delete all[id];
	writeDrafts(deps, all);
}

/** Save the text of the composer the keystroke landed in — not of whichever composer is first. */
export function keepTyping(
	deps: Pick<DraftsDeps, "win" | "DRAFT_KEY" | "rev" | "now" | "random" | "paintSend">,
	event: ReviewEvent,
): void {
	const wrap = event && event.target && event.target.closest ? event.target.closest(".rv-compose") : null;
	if (!wrap) return;
	keepDraft(deps, composerSpan(wrap));
	deps.paintSend();
}

/** The composer standing on one anchor, or null: one per line, which is what the page is. */
export function composerAt(doc: ReviewDocument, path: string, line: number, side: string): ReviewNode | null {
	return (
		nodeList(doc, ".rv-compose").filter(function (wrap) {
			return (
				wrap.getAttribute("data-path") === path &&
				wrap.getAttribute("data-line") === String(line) &&
				wrap.getAttribute("data-side") === side
			);
		})[0] || null
	);
}

/** Let one unplaceable draft go: it is the reviewer's text, so only they can decide that. */
export function discardDraft(
	deps: Pick<DraftsDeps, "win" | "DRAFT_KEY" | "unplaceableDrafts" | "paintOrphans" | "toast">,
	id: string,
): void {
	deps.unplaceableDrafts = deps.unplaceableDrafts.filter(function (draft) {
		return draft.id !== id;
	});
	const all = storedDrafts(deps);
	delete all[id];
	writeDrafts(deps, all);
	deps.paintOrphans();
	deps.toast("Unsent comment discarded");
}

export function closeComposer(deps: Pick<DraftsDeps, "liveFlush">, wrap: ReviewNode | null): void {
	if (wrap && wrap.parentNode) wrap.parentNode.removeChild(wrap);
	// A frame that arrived while the reader was typing was held rather than applied; the box is
	// gone now, so it lands. This is what makes that drop a delay and not a loss.
	deps.liveFlush();
}

/** Throw away one composer and its record; the others are not this one's business. */
export function cancelComposer(
	deps: Pick<DraftsDeps, "win" | "DRAFT_KEY" | "liveFlush" | "paintSend">,
	wrap: ReviewNode | null,
): void {
	if (!wrap) return;
	forgetDraft(deps, wrap.getAttribute("data-draft-id") ?? "");
	closeComposer(deps, wrap);
	deps.paintSend();
}

/**
 * Every record onto the id it is deleted by, once, on first load.
 *
 * A record written before drafts had identities is keyed by its anchor. Migrating it is what makes
 * this change safe for a reviewer who is mid-review: their text comes back where it was standing,
 * and from then on it is deletable by the composer it became.
 */
export function migrateDrafts(deps: Pick<DraftsDeps, "now" | "random">, all: DraftAll): void {
	Object.keys(all).forEach(function (key) {
		const kept = all[key];
		if (!kept || typeof kept !== "object") {
			delete all[key];
			return;
		}
		if (kept.id === key) return;
		const id = kept.id && all[kept.id] === undefined ? kept.id : newDraftId(deps, all);
		kept.id = id;
		delete all[key];
		all[id] = kept;
	});
}

/** Every draft comes back where it can: at its line, on a drawn line with the old one named, or listed. */
export function restoreDrafts(deps: DraftsDeps): void {
	const all = storedDrafts(deps);
	migrateDrafts(deps, all);
	const back: string[] = [];
	const moved: string[] = [];
	deps.unplaceableDrafts = [];
	Object.keys(all).forEach(function (id) {
		const kept = all[id];
		if (!kept || typeof kept.text !== "string" || kept.text === "") {
			delete all[id];
			return;
		}
		const drawn = rowFor(deps.doc, kept.path, kept.line, kept.side);
		const rows = drawn ? [] : numberedRows(sectionFor(deps.doc, kept.path));
		// Where this record would land: its own line, or — when that line is gone from this render — its
		// file's first drawn row, which is where a relocated draft opens so nothing moves silently.
		const at = drawn ? { line: kept.line, side: kept.side } : rows.length > 0 ? rowAnchor(rows[0] ?? null) : null;
		// Two records can want one line, and the box already there is the identity: it holds the text its
		// reader is typing in, so this record goes rather than surviving beside it as a second record for
		// one composer — which is a save that forgets the wrong one and a draft that comes back.
		if (at !== null && composerAt(deps.doc, kept.path, at.line, at.side)) {
			delete all[id];
			return;
		}
		if (drawn) {
			const parent =
				kept.parent &&
				(deps.data.comments || []).some(function (comment) {
					return comment.id === kept.parent;
				})
					? kept.parent
					: undefined;
			deps.composer(kept.path, kept.line, kept.side, {
				id: id,
				seed: kept.text,
				moved: kept.rev !== deps.rev,
				focus: false,
				parent: parent,
				parentText: parent === undefined ? undefined : commentBody(deps.data, parent),
				endLine: kept.endLine,
				quote: kept.quote,
			});
			back.push(pathRef(kept.path, kept.line));
			return;
		}
		if (at !== null) {
			const was = pathRef(kept.path, kept.line);
			// The record moves with the composer: the anchor is a field now, so the next load starts where
			// the draft lives instead of trying a line this diff no longer draws.
			kept.line = at.line;
			kept.side = at.side;
			deps.composer(kept.path, at.line, at.side, { id: id, seed: kept.text, moved: true, was: was, focus: false });
			moved.push(was);
			return;
		}
		// Neither is drawn: it is listed above the diff and stays stored until its reviewer lets it go.
		deps.unplaceableDrafts.push({ id: id, path: kept.path, line: kept.line, side: kept.side, text: kept.text });
	});
	writeDrafts(deps, all);
	const said: string[] = [];
	if (back.length > 0) said.push("Unsent " + plural(back.length, "comment") + " restored — " + back.join(", "));
	if (moved.length > 0) said.push(plural(moved.length, "comment") + " moved to a line this diff draws");
	if (said.length > 0) deps.toast(said.join("; "));
	deps.paintOrphans();
	deps.paintSend();
}

export const REVIEW_DRAFTS_JS = [
	storedDrafts,
	writeDrafts,
	newDraftId,
	keepDraft,
	composerSpan,
	forgetDraft,
	keepTyping,
	composerAt,
	discardDraft,
	closeComposer,
	cancelComposer,
	migrateDrafts,
	restoreDrafts,
]
	.map(pageSource)
	.join("\n\n");
