/**
 * The review page's shapes: what a comment, a review, a page, a write, and a send record are.
 *
 * Types only, so the page contract and the store can both read them without depending on an
 * implementation module.
 */

import type { ReviewPreset, ReviewScope } from "../diff/scope.ts";

/** One comment a reviewer wrote on a line. */
export interface ReviewComment {
	id: string;
	/** Root-relative path the comment anchors to. */
	rel: string;
	/** The line number on `side`: the anchor, and the span's start when it has one. */
	line: number;
	/** The last line of the span, on the same side; absent for a comment on one line. */
	endLine?: number;
	/** Which side of the diff the number counts: the new file or the old. */
	side: "new" | "old";
	/** The comment this one answers, when it is a reply. One level: a reply never answers a reply. */
	parent?: string;
	/** Text the reviewer selected, for the thread's head. */
	quote?: string;
	/** What the reviewer wrote, one block, already trimmed. */
	body: string;
	/** `draft` until the reviewer sends it; `sent` once the session was told. */
	state: "draft" | "sent";
	at: number;
}

/** One page's review. */
export interface Review {
	id: string;
	/** The comparison the comments were written on, fixed for the review's life. */
	scope: ReviewScope;
	/** The preset that names it, when one does; a pair a reader typed has none. */
	preset?: ReviewPreset;
	comments: ReviewComment[];
	/** Paths the reviewer marked read. */
	reviewed: string[];
	createdAt: number;
	updatedAt: number;
	/** When the drafts were last sent. */
	sentAt?: number;
	/** The snapshot the page rendered, so a page can say the tree moved since. */
	rev: string;
}

/** One session's page, as the router reads it. */
export interface ReviewPageState {
	scope: ReviewScope;
	/** The preset the page was opened by, when it was opened by one. */
	preset?: ReviewPreset;
	/** The page's write credential, minted when the page opened. */
	token: string;
	review?: Review;
}

/** A write the page may make. */
export type WriteOp =
	| {
			kind: "comment";
			rel: string;
			line: number;
			side: "new" | "old";
			quote?: string;
			/** The span's last line, on the same side: absent for a comment on one line. */
			endLine?: number;
			/** The comment this one answers, for the reply a thread reads under its parent. */
			parent?: string;
			body: string;
	  }
	| { kind: "drop"; id: string }
	| { kind: "reviewed"; rel: string; reviewed: boolean }
	| { kind: "send" };

/** What a write answered: the page's id, or the refusal that left the state alone. */
export type WriteOutcome =
	| { ok: true; id: string; sent: ReviewComment[]; review: Review }
	| { ok: false; status: number; message: string };

export interface ReviewStore {
	/** The session's page, or undefined when none is open. */
	current(): ReviewPageState | undefined;
	/** Start a page for a scope, replacing whatever the session held. */
	open(scope: ReviewScope, preset?: ReviewPreset): ReviewPageState;
	/** The page a review id and token name, or undefined when they do not. */
	resume(id: string, token: string): ReviewPageState | undefined;
	/**
	 * Apply one write. A comment names a line, so its `rev` must be the `current` snapshot
	 * the page rendered — otherwise it is refused and nothing changes. A delete, a mark and
	 * a send name no line, so they land whatever the tree did since.
	 */
	write(token: string, rev: string, current: string, op: WriteOp): WriteOutcome;
	/**
	 * Drop the marks naming a file the diff no longer holds, against the paths this diff lists.
	 *
	 * Called wherever a snapshot is read: the marks a page prints and the marks a scope-change
	 * refusal names are then the ones that diff made. Nothing is pruned when the review holds no
	 * marks, so a session that never marked a file pays a filter over an empty array.
	 */
	keep(rels: readonly string[]): void;
	/** End the page; idempotent. */
	close(): void;
}

/** One send's comments, as the notice and the tool read them. */
export interface ReviewSend {
	/** The review the comments belong to. */
	id: string;
	/** `side` is absent on a record written before it existed, which reads as the new side. */
	comments: ReadonlyArray<{ rel: string; line: number; endLine?: number; side?: "new" | "old"; body: string }>;
	/** When the send was written. */
	at: number;
}
