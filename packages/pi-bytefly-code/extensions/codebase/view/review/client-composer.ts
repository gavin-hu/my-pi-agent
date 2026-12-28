/**
 * The review page's composer and send dialog: opening one on a line or a selected span, saving
 * every composer holding text, and the confirmation sheet the Send button opens.
 *
 * The rules are split from the threads and writes in `client-comments.ts` at the seam between
 * what is drawn and what is typed. Every page value — the island, the row lookup, the draft
 * store, and the other capabilities' rules — arrives through `ComposerDeps`, so the one composer
 * path is driven by a unit suite with plain nodes and an in-memory write instead of a browser.
 */

import { pageSource } from "@gavin-hu/pi-bytefly/lib/base/page-source.ts";
import { pathRef as pathRefImpl, plural as pluralImpl } from "@gavin-hu/pi-bytefly/lib/base/text.ts";
import {
	checkComposerText as checkComposerTextImpl,
	submitOnModEnter as submitOnModEnterImpl,
} from "@gavin-hu/pi-bytefly/lib/surface/page/note/composer.ts";
import { composerAt as composerAtImpl, composerSpan as composerSpanImpl, type DraftAll } from "./client-drafts.ts";
import {
	byId as byIdImpl,
	draftsOf as draftsOfImpl,
	excerpt as excerptImpl,
	rowFor as rowForImpl,
	splitPath as splitPathImpl,
	type ComposerOptions,
	type ComposerSpan,
	type PostAnswer,
	type ReviewData,
	type ReviewDocument,
	type ReviewElementFactory,
	type ReviewEvent,
	type ReviewNode,
	type ReviewWindow,
	type SelectionResult,
} from "./client-state.ts";

// Page-scope bindings for spliced bodies: the host's transpiler rewrites imported call sites to
// namespaces the page never defines, while a local binding stays bare.
const byId = byIdImpl;
const checkComposerText = checkComposerTextImpl;
const composerAt = composerAtImpl;
const composerSpan = composerSpanImpl;
const draftsOf = draftsOfImpl;
const excerpt = excerptImpl;
const pathRef = pathRefImpl;
const plural = pluralImpl;
const rowFor = rowForImpl;
const splitPath = splitPathImpl;
const submitOnModEnter = submitOnModEnterImpl;

export interface ComposerDeps {
	doc: ReviewDocument;
	win: ReviewWindow;
	data: ReviewData;
	el: ReviewElementFactory;
	addComment(wrap: ReviewNode, text: string): void;
	post(path: string, payload: Record<string, unknown>, done?: () => void): Promise<PostAnswer>;
	staleCheck(done: (stale: boolean) => void): void;
	revealReload(): void;
	toast(message: string): void;
	focusCursor(): void;
	paintThreads(): void;
	paintChrome(): void;
	paintSend(): void;
	selectionSpan(): SelectionResult;
	typedComposers(): ComposerSpan[];
	storedDrafts(): DraftAll;
	newDraftId(all: DraftAll): string;
	keepDraft(span: ComposerSpan): void;
	forgetDraft(id: string): void;
	closeComposer(wrap: ReviewNode): void;
	cancelComposer(wrap: ReviewNode): void;
	keepTyping(event: ReviewEvent): void;
}

/**
 * Comment on what the selection names: one line, or the span it covers. The page refuses a span
 * whose ends are on different sides — a rectangle across a removed and an added row names two
 * anchors — rather than comment on a subset of what the reviewer highlighted.
 */
export function commentOnSelection(deps: ComposerDeps): void {
	const picked = deps.selectionSpan();
	if (picked.refusal) {
		deps.toast(picked.refusal);
		return;
	}
	if (!picked.span) return;
	pressComposer(deps, picked.span.path, picked.span.line, picked.span.side, picked.span);
}

/**
 * The press that opens a composer: ask whether the tree moved, and open one only on a page that
 * still draws the line.
 *
 * A reader's intent comes through here — the c key, the comment button, and a reply — while a
 * restored draft does not: text that came back is not a press, and a reload must not cost a
 * request per box. A press is a moment, so the check runs on it and nothing polls.
 */
export function pressComposer(
	deps: ComposerDeps,
	path: string,
	line: number,
	side: string,
	opts: ComposerOptions,
): void {
	deps.staleCheck(function (stale) {
		if (!stale) {
			composer(deps, path, line, side, opts);
			return;
		}
		// The tree moved under this page: the chip is the way out, and the draft survives the reload.
		deps.revealReload();
		deps.toast("the diff moved since this page rendered — reload the page, then comment on the line again");
	});
}

/**
 * Open the composer standing on one anchor, or return to the one already there.
 *
 * One per line: pressing comment on a line that already has one puts the cursor back in its text
 * rather than starting a second and losing the first. The options are the text to restore, the
 * note a draft typed on an earlier diff carries, the anchor a relocated one came from, and
 * whether to take the cursor — a restored composer does not.
 */
export function composer(deps: ComposerDeps, path: string, line: number, side: string, opts?: ComposerOptions): void {
	const o = opts || {};
	const row = rowFor(deps.doc, path, line, side);
	if (!row) {
		deps.toast("Select a line that is in the diff, then comment");
		return;
	}
	const open = composerAt(deps.doc, path, line, side);
	if (open) {
		// One composer per line, and the line is what owns its text: pressing reply on a line whose
		// composer is already open answers with that text rather than starting a second — the text is
		// still a draft, so adopting the parent asserts nothing and the press is not ignored.
		const openArea = open.querySelector(".bf-textarea");
		if (o.seed !== undefined && openArea) openArea.value = o.seed;
		if (o.parent && open.getAttribute("data-parent") !== o.parent) {
			open.setAttribute("data-parent", o.parent);
			const openHead = open.querySelector(".bf-composer__head");
			if (openHead) {
				openHead.textContent = "reply on " + splitPath(path).name + ":" + line;
				if (o.parentText) {
					openHead.appendChild(deps.el("span", "bf-composer__note", "“" + excerpt(o.parentText) + "”"));
				}
			}
			if (openArea) openArea.setAttribute("aria-label", "Reply on " + path + ":" + line);
		}
		// A press that names one line takes a span away: the box is one per line, and the reader's
		// newest pick is what Save comments on, so a rectangle it was opened for cannot outlive it.
		if (o.endLine === undefined && open.getAttribute("data-end-line") !== null) {
			open.removeAttribute("data-end-line");
			open.removeAttribute("data-quote");
			const openHead = open.querySelector(".bf-composer__head");
			if (openHead) {
				openHead.textContent =
					(open.getAttribute("data-parent") ? "reply on " : "comment on ") + splitPath(path).name + ":" + line;
			}
		}
		if (o.endLine !== undefined && open.getAttribute("data-end-line") !== String(o.endLine)) {
			open.setAttribute("data-end-line", String(o.endLine));
			if (o.quote !== undefined) open.setAttribute("data-quote", o.quote);
			const openHead = open.querySelector(".bf-composer__head");
			if (openHead) {
				openHead.textContent =
					(open.getAttribute("data-parent") ? "reply on " : "comment on ") +
					splitPath(path).name +
					":" +
					line +
					"-" +
					o.endLine;
			}
		}
		deps.keepDraft(composerSpan(open));
		if (openArea && o.focus !== false) openArea.focus();
		return;
	}
	const wrap = deps.el("span", "rv-compose bf-composer");
	wrap.setAttribute("data-draft-id", o.id === undefined ? deps.newDraftId(deps.storedDrafts()) : o.id);
	wrap.setAttribute("data-path", path);
	wrap.setAttribute("data-line", String(line));
	wrap.setAttribute("data-side", side);
	if (o.parent) wrap.setAttribute("data-parent", o.parent);
	if (o.endLine !== undefined) wrap.setAttribute("data-end-line", String(o.endLine));
	if (o.quote !== undefined) wrap.setAttribute("data-quote", o.quote);
	const span = o.endLine === undefined ? String(line) : line + "-" + o.endLine;
	const head = deps.el(
		"span",
		"bf-composer__head",
		(o.parent ? "reply on " : "comment on ") + splitPath(path).name + ":" + span,
	);
	if (o.parentText) head.appendChild(deps.el("span", "bf-composer__note", "“" + excerpt(o.parentText) + "”"));
	if (o.clipped) {
		head.appendChild(
			deps.el("span", "bf-composer__note", "the quote stops at " + deps.data.limits.quote + " characters"),
		);
	}
	if (o.was) {
		head.appendChild(deps.el("span", "bf-composer__note", "was " + o.was + " — the diff moved"));
	} else if (o.moved) {
		head.appendChild(deps.el("span", "bf-composer__note", "typed on the earlier diff — check the line"));
	}
	const area = deps.el("textarea", "bf-textarea");
	area.placeholder = "What is wrong, and what would you do instead?";
	area.setAttribute("aria-label", (o.parent ? "Reply on " : "Comment on ") + path + ":" + line);
	if (o.seed !== undefined) area.value = o.seed;
	const acts = deps.el("span", "bf-composer__row");
	const save = deps.el("button", "bf-btn bf-btn--primary", "Save comment");
	save.type = "button";
	const cancel = deps.el("button", "bf-btn bf-btn--ghost", "Cancel");
	cancel.type = "button";
	const hint = deps.el("span", "bf-dialog__hint", "Ctrl+Enter saves");
	acts.appendChild(save);
	acts.appendChild(cancel);
	acts.appendChild(hint);
	wrap.appendChild(head);
	wrap.appendChild(area);
	wrap.appendChild(acts);
	if (row.parentNode) row.parentNode.insertBefore(wrap, row.nextSibling);
	if (o.focus !== false) area.focus();
	const submit = function () {
		const checked = checkComposerText(area.value, deps.data.limits.body);
		if (!checked.ok) {
			if (checked.reason === "empty") area.focus();
			else deps.toast("A comment holds at most " + deps.data.limits.body + " characters");
			return;
		}
		deps.addComment(wrap, checked.text);
	};
	save.addEventListener("click", submit);
	cancel.addEventListener("click", function () {
		deps.cancelComposer(wrap);
	});
	area.addEventListener("input", function (event) {
		deps.keepTyping(event);
	});
	submitOnModEnter(area, submit);
	area.addEventListener("keydown", function (event) {
		if (event.key === "Escape") {
			event.stopPropagation();
			deps.cancelComposer(wrap);
		}
	});
}

/**
 * Save every composer holding text, in order, and stop at the first refusal.
 *
 * A flush can stop halfway — one save lands, the next is refused — so what it leaves is the state
 * the page shows: what landed is a draft the session holds, what did not is still in its composer
 * with its record. Its writes carry the page's rev like any save, which is why a draft restored
 * onto a moved tree still lands when its line is drawn.
 */
export function flushComposers(deps: ComposerDeps): Promise<boolean> {
	return deps.typedComposers().reduce(function (chain: Promise<boolean>, entry) {
		return chain.then(function (ok) {
			if (!ok) return false;
			const comment: Record<string, unknown> = {
				rel: entry.path,
				line: entry.line,
				side: entry.side,
				...(entry.endLine === undefined ? {} : { endLine: entry.endLine }),
				...(entry.quote === undefined ? {} : { quote: entry.quote }),
				...(entry.parent === undefined ? {} : { parent: entry.parent }),
				body: entry.text,
			};
			return deps
				.post("/api/comment", { comment: comment }, function () {
					if (entry.id) deps.forgetDraft(entry.id);
					if (entry.wrap) deps.closeComposer(entry.wrap);
					deps.paintThreads();
					deps.paintSend();
				})
				.then(function (answer) {
					return answer.ok;
				});
		});
	}, Promise.resolve(true));
}

/** The dialog's title and list, from the drafts the press would send: one writer for both. */
export function paintSendList(deps: ComposerDeps): number {
	const pending = draftsOf(deps.data);
	const title = byId(deps.doc, "rv-send-title");
	if (title) {
		title.textContent =
			pending.length === 0 ? "Nothing left to send" : "Send " + plural(pending.length, "comment") + " to the session";
	}
	const list = byId(deps.doc, "rv-send-list");
	if (list) {
		list.replaceChildren();
		pending.forEach(function (comment) {
			const item = deps.el("div", "bf-option bf-option--stack");
			item.appendChild(
				deps.el(
					"p",
					"bf-option__ref",
					pathRef(comment.rel, comment.line, comment.endLine, comment.side === "old" ? "old" : undefined),
				),
			);
			item.appendChild(deps.el("p", "bf-option__text", comment.body));
			list.appendChild(item);
		});
	}
	const confirm = byId(deps.doc, "rv-send-confirm");
	if (confirm) confirm.disabled = pending.length === 0;
	return pending.length;
}

export function openSend(deps: ComposerDeps): Promise<void> {
	return flushComposers(deps).then(function (ok) {
		// A refused save leaves the dialog shut: its own toast said which line, and the text is
		// where the reviewer left it rather than queued for a send that would not carry it.
		if (!ok) return;
		if (paintSendList(deps) === 0) return;
		// The kit records the opener and restores it at close; setting hidden before open() made it
		// a no-op, which is why every exit used to strand focus in the hidden panel.
		if (deps.win.rvSend) deps.win.rvSend.open();
		const confirm = byId(deps.doc, "rv-send-confirm");
		if (confirm) confirm.focus();
	});
}

export function closeSend(deps: Pick<ComposerDeps, "win">): void {
	if (deps.win.rvSend) deps.win.rvSend.close();
}

export function sendNow(deps: ComposerDeps): Promise<PostAnswer> {
	return deps.post("/api/send", {}, function () {
		closeSend(deps);
		deps.paintThreads();
		deps.paintChrome();
		// paintChrome disabled the Send button this dialog came from, and a disabled control cannot
		// take focus; the diff is where the reader's next key acts.
		const main = byId(deps.doc, "rv-main");
		if (main) main.focus();
		deps.toast("Comments sent — the session reads them at its next turn");
	});
}

export const REVIEW_COMPOSER_JS = [
	commentOnSelection,
	pressComposer,
	composer,
	flushComposers,
	paintSendList,
	openSend,
	closeSend,
	sendNow,
]
	.map(pageSource)
	.join("\n\n");
