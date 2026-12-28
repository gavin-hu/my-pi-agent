/**
 * The review page's threads, chrome and writes: the thread under the line a comment names, the
 * orphan list, the rail's states and counts, and the four writes to the page's server.
 *
 * The composer and the send dialog live beside it in `client-composer.ts`, because the one
 * capability splits naturally at the seam between what is drawn and what is typed. Every mutable
 * value — the island, the token, the snapshot, the unplaceable lists — is read through the deps
 * interface, and the place/composer/live rules are reached through callbacks the composition root
 * builds, so this module is driven by a unit suite with plain node stands and an in-memory write.
 */

import { pageSource } from "@gavin-hu/pi-bytefly/lib/base/page-source.ts";
import { pathRef as pathRefImpl, plural as pluralImpl } from "@gavin-hu/pi-bytefly/lib/base/text.ts";
import { composerSpan as composerSpanImpl } from "./client-drafts.ts";
import {
	byId as byIdImpl,
	commentsFor as commentsForImpl,
	draftsOf as draftsOfImpl,
	excerpt as excerptImpl,
	nodeList as nodeListImpl,
	pageStateOf as pageStateOfImpl,
	railFor as railForImpl,
	railNote as railNoteImpl,
	reviewedSet as reviewedSetImpl,
	rowFor as rowForImpl,
	sectionFor as sectionForImpl,
	stateWord as stateWordImpl,
	type ComposerOptions,
	type PostAnswer,
	type ReviewComment,
	type ReviewData,
	type ReviewDocument,
	type ReviewElementFactory,
	type ReviewNode,
	type ReviewWindow,
	type UnplaceableDraft,
} from "./client-state.ts";

// Page-scope bindings for spliced bodies: the host's transpiler rewrites imported call sites to
// namespaces the page never defines, while a local binding stays bare.
const byId = byIdImpl;
const commentsFor = commentsForImpl;
const composerSpan = composerSpanImpl;
const draftsOf = draftsOfImpl;
const excerpt = excerptImpl;
const nodeList = nodeListImpl;
const pageStateOf = pageStateOfImpl;
const pathRef = pathRefImpl;
const plural = pluralImpl;
const railFor = railForImpl;
const railNote = railNoteImpl;
const reviewedSet = reviewedSetImpl;
const rowFor = rowForImpl;
const sectionFor = sectionForImpl;
const stateWord = stateWordImpl;

export interface CommentsDeps {
	doc: ReviewDocument;
	win: ReviewWindow;
	data: ReviewData;
	token: string;
	rev: string;
	base: string;
	unplaceableComments: ReviewComment[];
	unplaceableDrafts: UnplaceableDraft[];
	el: ReviewElementFactory;
	postJson(url: string, payload: unknown): Promise<PostAnswer>;
	focusCursor(): void;
	filtered(): void;
	measureHeads(): void;
	paintProgress(): void;
	pressComposer(path: string, line: number, side: string, opts: ComposerOptions): void;
	discardDraft(id: string): void;
	forgetDraft(id: string): void;
	closeComposer(wrap: ReviewNode): void;
	revealReload(): void;
	toast(message: string): void;
}

export function threadNode(deps: CommentsDeps, comment: ReviewComment, isReply: boolean): ReviewNode {
	const wrap = deps.el("span", "rv-thread");
	wrap.setAttribute("data-thread", comment.id);
	wrap.setAttribute("data-state", comment.state);
	if (isReply) wrap.setAttribute("data-parent", comment.parent ?? "");
	const card = deps.el("span", "bf-comment");
	const label = deps.el("span", "bf-comment__label", comment.state === "sent" ? "sent to the session" : "draft");
	card.appendChild(label);
	if (comment.quote) card.appendChild(deps.el("span", "bf-comment__quote", comment.quote));
	card.appendChild(deps.el("span", "bf-comment__body", comment.body));
	const acts = deps.el("span", "bf-comment__row");
	const where = pathRef(comment.rel, comment.line, comment.endLine, comment.side === "old" ? "old" : undefined);
	// No reply on a reply: the store holds one level, so offering the verb would promise a 400 the
	// reviewer would only meet after typing. A reply's one action is to remove itself.
	if (!isReply) {
		const reply = deps.el("button", "bf-btn bf-btn--ghost", "reply");
		reply.type = "button";
		reply.setAttribute("aria-label", "Reply to the comment on " + where + ' — "' + excerpt(comment.body) + '"');
		reply.addEventListener("click", function () {
			deps.pressComposer(comment.rel, comment.line, comment.side, { parent: comment.id, parentText: comment.body });
		});
		acts.appendChild(reply);
	}
	const drop = deps.el("button", "bf-btn bf-btn--ghost", "delete");
	drop.type = "button";
	drop.setAttribute("aria-label", "Delete the comment on " + where + ' — "' + excerpt(comment.body) + '"');
	drop.addEventListener("click", function () {
		dropComment(deps, comment.id);
	});
	acts.appendChild(drop);
	card.appendChild(acts);
	wrap.appendChild(card);
	return wrap;
}

/**
 * One row's threads in the order they are read: its roots as the review stores them, each followed
 * by the replies it answers, in that same order.
 *
 * Never sorted. The review's array is arrival order, so two comments written in the same
 * millisecond keep it, and the case that reads them is determined rather than lucky. A reply whose
 * parent is not in this list — deleted, since the store only accepts a parent it holds — is a root:
 * a comment that lost its parent is still a comment to read and delete, and hiding it would be the
 * orphan shape #837 closed.
 */
export function rowThreads(comments: ReviewComment[]): { comment: ReviewComment; reply: boolean }[] {
	const known: Record<string, boolean> = {};
	comments.forEach(function (comment) {
		known[comment.id] = true;
	});
	const out: { comment: ReviewComment; reply: boolean }[] = [];
	comments
		.filter(function (comment) {
			return comment.parent === undefined || !known[comment.parent];
		})
		.forEach(function (root) {
			out.push({ comment: root, reply: false });
			comments.forEach(function (comment) {
				if (comment.parent === root.id) out.push({ comment: comment, reply: true });
			});
		});
	return out;
}

export function paintThreads(deps: CommentsDeps): void {
	nodeList(deps.doc, ".rv-thread").forEach(function (node) {
		node.remove();
	});
	deps.unplaceableComments = [];
	const rows: { row: ReviewNode; comments: ReviewComment[] }[] = [];
	(deps.data.comments || []).forEach(function (comment) {
		const row = rowFor(deps.doc, comment.rel, comment.line, comment.side);
		if (!row) {
			// Only a comment on a file this page draws is unplaced: one on a file a focused page hides is
			// out of view by the reader's own request, and the page says so.
			if (sectionFor(deps.doc, comment.rel)) deps.unplaceableComments.push(comment);
			return;
		}
		let held = rows.filter(function (entry) {
			return entry.row === row;
		})[0];
		if (!held) {
			held = { row: row, comments: [] };
			rows.push(held);
		}
		held.comments.push(comment);
	});
	rows.forEach(function (held) {
		// After the row's own last thread, so the newest lands at the bottom of the thread it belongs
		// to rather than above everything written before it.
		let after = held.row;
		while (after.nextSibling && after.nextSibling.classList && after.nextSibling.classList.contains("rv-thread"))
			after = after.nextSibling;
		rowThreads(held.comments).forEach(function (entry) {
			const node = threadNode(deps, entry.comment, entry.reply);
			if (after.parentNode) after.parentNode.insertBefore(node, after.nextSibling);
			after = node;
		});
	});
	paintOrphans(deps);
}

/** One line above the diff: a reference, the text, and the one action that removes it. */
function orphanItem(
	deps: Pick<CommentsDeps, "el">,
	ref: string,
	body: string,
	action: string,
	aria: string,
	press: () => void,
): ReviewNode {
	const item = deps.el("span", "rv-orphans__item");
	item.appendChild(deps.el("span", "rv-orphans__ref", ref));
	item.appendChild(deps.el("span", "rv-orphans__body", body));
	const button = deps.el("button", "bf-btn bf-btn--ghost", action);
	button.type = "button";
	button.setAttribute("aria-label", aria);
	button.addEventListener("click", press);
	item.appendChild(button);
	return item;
}

/**
 * The comments and the unsent drafts this render has no line for: the diff moved under the line
 * they named, so neither a thread can be drawn nor a composer stood up. The list is the only
 * place they can be read and let go — a stored comment's delete, a draft's discard — and a draft
 * nobody can remove is what keeps the page from closing.
 */
export function paintOrphans(deps: CommentsDeps): void {
	const box = byId(deps.doc, "rv-orphans");
	const list = byId(deps.doc, "rv-orphans-list");
	if (!box || !list) return;
	list.replaceChildren();
	const total = deps.unplaceableComments.length + deps.unplaceableDrafts.length;
	box.hidden = total === 0;
	if (total === 0) return;
	const head = byId(deps.doc, "rv-orphans-head");
	if (head) {
		head.textContent =
			"Not on a line this page draws — the diff moved since " + (total === 1 ? "it was" : "they were") + " written";
	}
	deps.unplaceableComments.forEach(function (comment) {
		// The one ref body, as a thread and the dialog already build it: a comment on a deleted line keeps
		// its "(old)", which hand-joining rel and line loses exactly where the reader copies it.
		const ref = pathRef(comment.rel, comment.line, comment.endLine, comment.side === "old" ? "old" : undefined);
		list.appendChild(
			orphanItem(deps, ref, comment.body, "delete", "Delete the comment on " + ref, function () {
				dropComment(deps, comment.id);
			}),
		);
	});
	deps.unplaceableDrafts.forEach(function (draft) {
		const ref = pathRef(draft.path, draft.line, undefined, draft.side === "old" ? "old" : undefined);
		list.appendChild(
			orphanItem(deps, ref + " · unsent", draft.text, "discard", "Discard the unsent comment on " + ref, function () {
				deps.discardDraft(draft.id);
			}),
		);
	});
}

export function paintStates(deps: CommentsDeps): void {
	sectionsOf(deps).forEach(function (section) {
		const path = section.getAttribute("data-path") ?? "";
		const state = pageStateOf(deps.data, path);
		section.setAttribute("data-state", state);
		const rail = railFor(deps.doc, path);
		if (rail) {
			rail.setAttribute("data-state", state);
			// The count keeps the name's line; the state word is the title's now, because a row that
			// spends a line on its state is a row fewer in a rail that is capped and scrolls (#817).
			const notes = rail.querySelector(".cb-rail-row__notes");
			const count = commentsFor(deps.data, path).length;
			if (notes) {
				notes.textContent = count === 0 ? "" : plural(count, "comment");
				notes.hidden = count === 0;
			}
			rail.setAttribute("title", path + " — " + railNote(deps.data, path));
			const mark = rail.querySelector(".cb-rail-row__mark");
			if (mark) mark.setAttribute("data-state", state);
		}
		const tag = section.querySelector("[data-count]");
		if (tag) {
			const comments = commentsFor(deps.data, path).length;
			// A count, never a verdict: a file with nothing said about it says nothing, and the paper's colour
			// is what carries its state (#1640).
			tag.textContent = comments === 0 ? "" : plural(comments, "comment");
		}
		const box = section.querySelector("[data-reviewed]");
		if (box) box.checked = reviewedSet(deps.data).has(path);
	});
}

function sectionsOf(deps: Pick<CommentsDeps, "doc">): ReviewNode[] {
	return nodeList(deps.doc, ".rv-file");
}

/** The composers holding text, as what a write would need to save each of them. */
export function typedComposers(deps: Pick<CommentsDeps, "doc">): ReturnType<typeof composerSpan>[] {
	return nodeList(deps.doc, ".rv-compose")
		.map(function (wrap) {
			const span = composerSpan(wrap);
			span.wrap = wrap;
			span.text = span.text.trim();
			return span;
		})
		.filter(function (entry) {
			return entry.text !== "";
		});
}

/**
 * What Send will do, in one number: the drafts the session holds and the text still in a composer.
 *
 * The button is a promise, so it counts the typing too — a label that says 3 while the press
 * sends 4 is the defect, not the count. Loose drafts the page cannot draw are excluded on
 * purpose: they are not a composer's, and Send cannot reach them.
 */
export function pendingCount(deps: Pick<CommentsDeps, "doc" | "data">): number {
	return draftsOf(deps.data).length + typedComposers(deps).length;
}

export function paintSend(deps: Pick<CommentsDeps, "doc" | "data">): void {
	const send = byId(deps.doc, "rv-send");
	if (!send) return;
	const pending = pendingCount(deps);
	send.disabled = pending === 0;
	send.setAttribute("data-count", String(pending));
	send.textContent = "Send feedback " + pending;
}

export function paintChrome(deps: CommentsDeps): void {
	paintSend(deps);
	// An empty Commented view is the rail's note to explain, not a control to disable: the note
	// says there is nothing to narrow to, and the press that hid the rows is one press back.
	paintStates(deps);
	deps.paintProgress();
	deps.filtered();
	deps.measureHeads();
}

export function adopt(deps: Pick<CommentsDeps, "data" | "win" | "base" | "token">, answer: PostAnswer): void {
	if (answer.body && answer.body.review) {
		deps.data.comments = answer.body.review.comments;
		deps.data.reviewed = answer.body.review.reviewed;
	}
	if (answer.body && answer.body.id && !deps.data.id) {
		deps.data.id = answer.body.id;
		try {
			const url = new URL(deps.win.location.href);
			url.pathname = deps.base + "/" + deps.data.id;
			url.searchParams.set("token", deps.token);
			deps.win.history.replaceState(null, "", url.toString());
		} catch (error) {
			// A replaced URL is a convenience, not the page.
		}
	}
}

export function post(
	deps: CommentsDeps,
	path: string,
	payload: Record<string, unknown>,
	done?: () => void,
): Promise<PostAnswer> {
	payload.token = deps.token;
	payload.rev = deps.rev;
	return deps.postJson(deps.base + path, payload).then(
		function (answer) {
			if (answer.ok) {
				adopt(deps, answer);
				if (done) done();
			} else {
				const message = answer.body?.message || answer.body?.error || "the write was refused";
				deps.toast(message);
				// A refused write changed nothing, so every control goes back to the state the page was
				// rendered with: a checkbox the reviewer just toggled is the one that would otherwise lie.
				paintChrome(deps);
				// The tree moved under this page: the chip is the way out, and the draft survives the reload.
				if (answer.status === 409) deps.revealReload();
			}
			return answer;
		},
		function () {
			deps.toast("the page could not reach the session's server");
			return { ok: false, status: 0, body: null };
		},
	);
}

export function addComment(deps: CommentsDeps, wrap: ReviewNode, text: string): Promise<PostAnswer> {
	const span = composerSpan(wrap);
	const comment: Record<string, unknown> = { rel: span.path, line: span.line, side: span.side, body: text };
	if (span.endLine !== undefined) comment.endLine = span.endLine;
	if (span.quote !== undefined) comment.quote = span.quote;
	if (span.parent !== undefined) comment.parent = span.parent;
	return post(deps, "/api/comment", { comment: comment }, function () {
		if (span.id) deps.forgetDraft(span.id);
		deps.closeComposer(wrap);
		deps.focusCursor();
		paintThreads(deps);
		paintChrome(deps);
		deps.toast("Comment saved — a draft until you send it");
	});
}

export function dropComment(deps: CommentsDeps, id: string): Promise<PostAnswer> {
	return post(deps, "/api/drop", { id: id }, function () {
		paintThreads(deps);
		paintChrome(deps);
		deps.toast("Comment deleted");
	});
}

export function markReviewed(deps: CommentsDeps, path: string, reviewed: boolean): Promise<PostAnswer> {
	return post(deps, "/api/reviewed", { rel: path, reviewed: reviewed }, function () {
		paintChrome(deps);
		// The toast names the state the action left, read from the page rather than faked: post adopts the
		// write's response before this callback runs, so pageStateOf is the state the file is in now — and
		// stateWord reads it the way the chip does ("no comment" for anything not marked reviewed).
		const count = commentsFor(deps.data, path).length;
		const left = reviewed
			? "Marked reviewed"
			: count === 0
				? stateWord(pageStateOf(deps.data, path))
				: "Back to commented";
		deps.toast(left + " — " + path);
	});
}

export const REVIEW_COMMENTS_JS = [
	threadNode,
	rowThreads,
	paintThreads,
	orphanItem,
	paintOrphans,
	paintStates,
	sectionsOf,
	typedComposers,
	pendingCount,
	paintSend,
	paintChrome,
	adopt,
	post,
	addComment,
	dropComment,
	markReviewed,
]
	.map(pageSource)
	.join("\n\n");
