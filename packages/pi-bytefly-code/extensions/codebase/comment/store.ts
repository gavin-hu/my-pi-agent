/**
 * The session's one review page: its token, and the review its first write mints.
 *
 * A page is opened for a scope and mints a write token at once, because a write
 * cannot carry a credential the server has never handed out. The review itself —
 * the id, the comments, the marks — is minted by the first write, so opening a
 * page to look at a diff costs no identity; `/code/review/new` may be opened by a
 * hundred readers and only the one that comments creates a record.
 *
 * Every mutation is one call that reads the token and the snapshot the page
 * rendered, and answers either the new state or the refusal that changed
 * nothing. Value-only: all state lives in the returned closure.
 */

import { pathRef } from "@gavin-hu/pi-bytefly/lib/base/text.ts";
import { tokenMatches } from "@gavin-hu/pi-bytefly/lib/surface/http/token.ts";
import { mintToken as defaultMint } from "@gavin-hu/pi-bytefly/lib/surface/http/token.ts";
import type { Review, ReviewComment, ReviewPageState, ReviewStore, WriteOp } from "./types.ts";

export type {
	Review,
	ReviewComment,
	ReviewPageState,
	ReviewSend,
	ReviewStore,
	WriteOp,
	WriteOutcome,
} from "./types.ts";

/** Most comments one review holds. */
export const MAX_COMMENTS = 200;
/** Longest comment, after trimming. */
export const MAX_COMMENT_LENGTH = 2000;
/** Longest selection quote kept. */
export const MAX_QUOTE_LENGTH = 500;
/** Longest path a comment may name. */
export const MAX_PATH_LENGTH = 4096;

/** The refusal a write gets when the tree moved under the page. */
export const SNAPSHOT_MOVED =
	"the diff moved since this page rendered — reload the page, then comment on the line again";
/** The refusal a stale token gets. */
export const BAD_TOKEN = "this page's write token is not the one it was opened with — reload the page";
/** The refusal a page that was closed gets. */
export const NO_PAGE = "this session has no review page open — run /review first";

/** One write's step: success (with any comments it sent) or the refusal that changes nothing. */
type WriteStep = { ok: true; sent?: ReviewComment[] } | { ok: false; status: number; message: string };

/** The clock and id mint the per-op write steps share. */
interface WriteEnv {
	now: () => number;
	freshId: (taken: ReadonlySet<string>) => string;
}

/** Add one comment or reply to the candidate review. */
function addCommentStep(review: Review, op: Extract<WriteOp, { kind: "comment" }>, env: WriteEnv): WriteStep {
	if (review.comments.length >= MAX_COMMENTS) {
		return { ok: false, status: 400, message: `one review holds at most ${MAX_COMMENTS} comments` };
	}
	const text = bodyOf(op.body);
	if ("message" in text) return { ok: false, status: 400, message: text.message };
	const rel = typeof op.rel === "string" ? op.rel.trim() : "";
	if (rel === "" || rel.length > MAX_PATH_LENGTH) {
		return { ok: false, status: 400, message: "a comment names one file in the diff" };
	}
	if (!Number.isInteger(op.line) || op.line < 1) {
		return { ok: false, status: 400, message: "a comment names a line number" };
	}
	const side = op.side === "old" ? "old" : "new";
	if (op.endLine !== undefined && (!Number.isInteger(op.endLine) || op.endLine <= op.line)) {
		return { ok: false, status: 400, message: "a range ends after the line it starts on" };
	}
	if (op.endLine !== undefined && op.parent !== undefined) {
		return { ok: false, status: 400, message: "a reply answers one line" };
	}
	// A reply answers a comment the review holds, on the line it answers: the store is the only
	// place that has the review's own comments, so the check lives here and nowhere twice.
	const answering = op.parent === undefined ? [] : review.comments.filter((entry) => entry.id === op.parent);
	if (op.parent !== undefined && answering.length === 0) {
		return { ok: false, status: 400, message: "a reply answers a comment on this review" };
	}
	if (answering.length > 0) {
		const answered = answering[0];
		if (answered.rel !== rel || answered.line !== op.line || answered.side !== side) {
			return {
				ok: false,
				status: 400,
				message: `a reply answers a comment on its own line — ${pathRef(answered.rel, answered.line, undefined, answered.side)} is not ${pathRef(rel, op.line, undefined, side)}`,
			};
		}
		if (answered.parent !== undefined) {
			return { ok: false, status: 400, message: "a reply answers a comment, not another reply" };
		}
	}
	const comment: ReviewComment = {
		id: env.freshId(new Set(review.comments.map((entry) => entry.id))),
		rel,
		line: op.line,
		side,
		...(op.endLine === undefined ? {} : { endLine: op.endLine }),
		...(op.parent === undefined ? {} : { parent: op.parent }),
		...(typeof op.quote === "string" && op.quote.trim() !== ""
			? { quote: op.quote.trim().slice(0, MAX_QUOTE_LENGTH) }
			: {}),
		body: text.body,
		state: "draft",
		at: env.now(),
	};
	review.comments.push(comment);
	review.updatedAt = comment.at;
	return { ok: true };
}

/** Drop one comment by id. */
function dropStep(review: Review, op: Extract<WriteOp, { kind: "drop" }>, env: WriteEnv): WriteStep {
	const index = review.comments.findIndex((entry) => entry.id === op.id);
	if (index < 0) return { ok: false, status: 404, message: "that comment is not on this review" };
	review.comments.splice(index, 1);
	review.updatedAt = env.now();
	return { ok: true };
}

/** Mark a file reviewed or unmark it. */
function reviewedStep(review: Review, op: Extract<WriteOp, { kind: "reviewed" }>, env: WriteEnv): WriteStep {
	const rel = typeof op.rel === "string" ? op.rel.trim() : "";
	if (rel === "") return { ok: false, status: 400, message: "a mark names one file in the diff" };
	const marked = new Set(review.reviewed);
	if (op.reviewed) marked.add(rel);
	else marked.delete(rel);
	review.reviewed = [...marked];
	review.updatedAt = env.now();
	return { ok: true };
}

/** Turn every draft into a sent comment and answer those comments. */
function sendStep(review: Review, env: WriteEnv): WriteStep {
	const sent = review.comments.filter((entry) => entry.state === "draft");
	for (const comment of sent) comment.state = "sent";
	if (sent.length > 0) {
		review.sentAt = env.now();
		review.updatedAt = review.sentAt;
	}
	return { ok: true, sent };
}

/** Apply one operation to the candidate review. */
function applyWrite(review: Review, op: WriteOp, env: WriteEnv): WriteStep {
	if (op.kind === "comment") return addCommentStep(review, op, env);
	if (op.kind === "drop") return dropStep(review, op, env);
	if (op.kind === "reviewed") return reviewedStep(review, op, env);
	return sendStep(review, env);
}

export interface ReviewStoreOptions {
	/** The token and id generator; a case injects one. */
	mint?: () => string;
	/** Wall-clock seam. */
	now?: () => number;
}

/** A trimmed comment body, or the refusal it owes. */
function bodyOf(raw: unknown): { body: string } | { message: string } {
	const text = typeof raw === "string" ? raw.replace(/\r\n/g, "\n").trim() : "";
	if (text === "") return { message: "a comment needs something written in it" };
	if (text.length > MAX_COMMENT_LENGTH) {
		return { message: `a comment holds at most ${MAX_COMMENT_LENGTH} characters` };
	}
	return { body: text };
}

/** One review's state, and the page that holds it. */
export function createReviewStore(options: ReviewStoreOptions = {}): ReviewStore {
	const mint = options.mint ?? defaultMint;
	const now = options.now ?? (() => Date.now());
	let page: ReviewPageState | undefined;

	/** A fresh id, unique among the comments already stored. */
	const freshId = (taken: ReadonlySet<string>): string => {
		for (let attempt = 0; attempt < 8; attempt++) {
			const candidate = mint().slice(0, 8);
			if (!taken.has(candidate)) return candidate;
		}
		return `${mint().slice(0, 8)}-${taken.size}`;
	};

	/** The page a token names, or the refusal. */
	const byToken = (token: string): ReviewPageState | { message: string } => {
		if (!page) return { message: NO_PAGE };
		if (!tokenMatches(page.token, token)) return { message: BAD_TOKEN };
		return page;
	};

	return {
		current: () => page,
		open(scope, preset) {
			page = { scope, ...(preset === undefined ? {} : { preset }), token: mint() };
			return page;
		},
		resume(id, token) {
			if (!page?.review) return undefined;
			if (page.review.id !== id) return undefined;
			return tokenMatches(page.token, token) ? page : undefined;
		},
		/**
		 * Keep the marks that name a file this diff holds, and drop the ones it does not.
		 *
		 * A mark is a path, and a path stops naming this diff the moment the tree moves: a file that is
		 * committed away leaves a mark no section can show, so the page cannot print an honest count and
		 * no control can clear it — while the mark still counts as work that refuses a scope change. The
		 * snapshot the page or the refusal just read is the authority, and a caller that pruned nothing
		 * leaves the review's clock alone.
		 */
		keep(rels: readonly string[]): void {
			if (!page?.review) return;
			const held = new Set(rels);
			const kept = page.review.reviewed.filter((rel) => held.has(rel));
			if (kept.length === page.review.reviewed.length) return;
			page.review.reviewed = kept;
			page.review.updatedAt = now();
		},
		write(token, rev, current, op) {
			const held = byToken(token);
			if ("message" in held)
				return { ok: false, status: held.message === BAD_TOKEN ? 403 : 409, message: held.message };
			// Only a comment anchors to a line the render drew, so only a comment is refused by a
			// tree that moved under it; a delete, a mark and a send name their target exactly.
			if (op.kind === "comment" && rev !== current) return { ok: false, status: 409, message: SNAPSHOT_MOVED };

			// The review this op applies to: the page's, or a candidate the first *accepted*
			// write adopts. A refusal consumes no id and leaves the page with none — a page
			// nobody commented on leaves nothing behind.
			const review: Review = held.review ?? {
				id: "",
				scope: held.scope,
				...(held.preset === undefined ? {} : { preset: held.preset }),
				comments: [],
				reviewed: [],
				createdAt: now(),
				updatedAt: now(),
				// The snapshot the page rendered, not the one this write read: a stale page's first
				// write must not clear the banner that says the diff moved under it.
				rev,
			};
			const applied = applyWrite(review, op, { now, freshId });
			if (!applied.ok) return applied;
			if (held.review === undefined) review.id = freshId(new Set());
			held.review = review;
			return { ok: true, id: review.id, sent: applied.sent ?? [], review };
		},
		close() {
			page = undefined;
		},
	};
}
