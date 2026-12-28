/**
 * The review handoff recorded on the session branch: the comments a reviewer sent, and the sends
 * the pending drain still owes.
 *
 * The live page's state — its drafts, marks, token and snapshot — belongs to one mounted browser
 * tab and is not branch state. What the model reads back is: the `code_review` tool's `comments`
 * and `status`, and the pending notice a send raises. Both must survive `/resume`, `/tree` and a
 * fork, so the door records each send and each settle as a custom entry and folds the branch back
 * into the ledger on every session start and tree jump.
 *
 * A branch can be tampered with, migrated, or written by another build, so every entry is
 * re-validated on read and an unreadable payload changes nothing. Value-only: all state lives in
 * the closure `createReviewLedger` returns; the append seam is handed in by the door that holds
 * the extension API.
 */

import { MAX_COMMENT_LENGTH, MAX_PATH_LENGTH, MAX_QUOTE_LENGTH } from "./store.ts";
import type { ReviewComment, ReviewSend } from "./types.ts";

/** Custom-entry type the review handoff is recorded under. */
export const CODE_REVIEW_ENTRY = "code-review";

/** One entry this ledger writes and folds. */
export type ReviewLedgerEntry =
	| { kind: "send"; id: string; comments: readonly ReviewComment[]; at: number }
	| { kind: "settle"; ids: readonly string[] };

/** The branch seam: the ledger reads entries by fold and writes one custom entry at a time. */
export interface ReviewLedgerOptions {
	/** Record one entry on the branch; absent keeps the ledger in memory only (suites). */
	append?: (customType: string, data?: unknown) => void;
}

/** The session's review handoff, as the door and the tool read it. */
export interface ReviewLedger {
	/** Replace the state with the fold of one branch. */
	rebuild(branch: readonly unknown[]): void;
	/** Record one send: its comments join `sent` and its slim notice joins `pending`. */
	recordSend(id: string, comments: ReadonlyArray<ReviewComment>, at: number): void;
	/** Drop the sends a drain settled, recording the settle when it removed something. */
	settle(ids: readonly string[]): void;
	/** Every comment sent on this branch, oldest first. */
	sent(): ReadonlyArray<ReviewComment>;
	/** The sends still waiting for a turn to be read in, oldest first. */
	pending(): ReadonlyArray<ReviewSend>;
}

/** Whether a payload is an object this reader can question. */
function isRecord(data: unknown): boolean {
	return data !== null && typeof data === "object";
}

/** A whole comment, within the caps a comment write accepts, marked sent. */
function isSentComment(value: unknown): value is ReviewComment {
	if (!isRecord(value)) return false;
	const comment = value as Record<string, unknown>;
	if (typeof comment.id !== "string" || comment.id === "") return false;
	if (typeof comment.rel !== "string" || comment.rel === "" || comment.rel.length > MAX_PATH_LENGTH) return false;
	if (typeof comment.line !== "number" || !Number.isInteger(comment.line) || comment.line < 1) return false;
	if (comment.endLine !== undefined) {
		if (typeof comment.endLine !== "number" || !Number.isInteger(comment.endLine)) return false;
		if (comment.endLine <= comment.line) return false;
	}
	if (comment.side !== "new" && comment.side !== "old") return false;
	if (comment.parent !== undefined && (typeof comment.parent !== "string" || comment.parent === "")) return false;
	if (comment.quote !== undefined) {
		if (typeof comment.quote !== "string" || comment.quote.length > MAX_QUOTE_LENGTH) return false;
	}
	if (typeof comment.body !== "string" || comment.body === "" || comment.body.length > MAX_COMMENT_LENGTH) return false;
	if (comment.state !== "sent") return false;
	if (typeof comment.at !== "number" || !Number.isFinite(comment.at)) return false;
	return true;
}

/** One send entry, re-validated: its id, the clock, and every comment. */
function readSend(data: unknown): { id: string; comments: ReviewComment[]; at: number } | undefined {
	if (!isRecord(data)) return undefined;
	const entry = data as Record<string, unknown>;
	if (entry.kind !== "send") return undefined;
	if (typeof entry.id !== "string" || entry.id === "") return undefined;
	if (typeof entry.at !== "number" || !Number.isFinite(entry.at)) return undefined;
	if (!Array.isArray(entry.comments) || entry.comments.length === 0) return undefined;
	if (!entry.comments.every(isSentComment)) return undefined;
	return { id: entry.id, comments: entry.comments, at: entry.at };
}

/** One settle entry, re-validated: every id is a non-empty string. */
function readSettle(data: unknown): string[] | undefined {
	if (!isRecord(data)) return undefined;
	const entry = data as Record<string, unknown>;
	if (entry.kind !== "settle") return undefined;
	if (!Array.isArray(entry.ids) || entry.ids.length === 0) return undefined;
	if (!entry.ids.every((id) => typeof id === "string" && id !== "")) return undefined;
	return entry.ids;
}

/** The notice's slim view of one sent comment. */
function slimOf(comment: ReviewComment): ReviewSend["comments"][number] {
	return {
		rel: comment.rel,
		line: comment.line,
		...(comment.endLine === undefined ? {} : { endLine: comment.endLine }),
		side: comment.side,
		body: comment.body,
	};
}

/** One custom branch entry as this ledger reads it, or `undefined` when it is not ours. */
function entryData(entry: unknown): unknown {
	if (!isRecord(entry)) return undefined;
	const candidate = entry as { type?: unknown; customType?: unknown; data?: unknown };
	if (candidate.type !== "custom" || candidate.customType !== CODE_REVIEW_ENTRY) return undefined;
	return candidate.data;
}

/** Fold a branch into the sent comments and still-pending sends it records. */
function foldBranch(branch: readonly unknown[]): { sent: ReviewComment[]; pending: ReviewSend[] } {
	const sent: ReviewComment[] = [];
	let pending: ReviewSend[] = [];
	for (const entry of branch) {
		const data = entryData(entry);
		if (data === undefined) continue;
		const send = readSend(data);
		if (send !== undefined) {
			sent.push(...send.comments);
			pending.push({ id: send.id, comments: send.comments.map(slimOf), at: send.at });
			continue;
		}
		const ids = readSettle(data);
		if (ids !== undefined) {
			const settled = new Set(ids);
			pending = pending.filter((send) => !settled.has(send.id));
		}
	}
	return { sent, pending };
}

/** One session's ledger: the branch fold, plus the writes that extend it. */
export function createReviewLedger(options: ReviewLedgerOptions = {}): ReviewLedger {
	let sent: ReviewComment[] = [];
	let pending: ReviewSend[] = [];
	const append = (entry: ReviewLedgerEntry): void => options.append?.(CODE_REVIEW_ENTRY, entry);

	return {
		rebuild(branch) {
			const folded = foldBranch(branch);
			sent = folded.sent;
			pending = folded.pending;
		},
		recordSend(id, comments, at) {
			if (typeof id !== "string" || id === "") return;
			if (comments.length === 0 || !comments.every(isSentComment)) return;
			if (typeof at !== "number" || !Number.isFinite(at)) return;
			const recorded = comments.map((comment) => ({ ...comment }));
			sent = [...sent, ...recorded];
			pending = [...pending, { id, comments: recorded.map(slimOf), at }];
			append({ kind: "send", id, comments: recorded, at });
		},
		settle(ids) {
			const wanted = new Set(ids.filter((id) => typeof id === "string" && id !== ""));
			const removed = pending.filter((send) => wanted.has(send.id)).map((send) => send.id);
			if (removed.length === 0) return;
			const settled = new Set(removed);
			pending = pending.filter((send) => !settled.has(send.id));
			append({ kind: "settle", ids: [...new Set(removed)] });
		},
		sent: () => sent,
		pending: () => pending,
	};
}
