/**
 * The burst a review's send reaches the drain with, at the next turn.
 *
 * The reviewer's `Send feedback` is one burst: a counted headline, one
 * `path:line` row each with the comment clipped, and the action that reads the
 * rest. Nothing here wakes a turn, because the page's own dialog promises that the
 * notes arrive at the next one.
 */

import { clipText, pathRef, plural, sanitizeLine } from "@gavin-hu/pi-bytefly/lib/base/text.ts";
import type { PendingBurst } from "@gavin-hu/pi-bytefly/lib/host/events.ts";

/** One send's comments, as the notice and the tool read them. */
export interface ReviewSend {
	/** The review the comments belong to. */
	id: string;
	/** `side` is absent on a record written before it existed, which reads as the new side. */
	comments: ReadonlyArray<{ rel: string; line: number; endLine?: number; side?: "new" | "old"; body: string }>;
	/** When the send was written. */
	at: number;
}

/** Most rows a notice carries before it counts the rest. */
export const NOTICE_ROWS = 5;
/** Longest row's text, in characters. */
export const NOTICE_ROW_CHARS = 120;
/** The command that expands the notes, on the count line and on a failure's line alike. */
export const REVIEW_EXPAND = '`code_review` action "comments"';

/**
 * A comment's ref as the notice names it: the side only when it is the old one.
 *
 * The page anchors to the new side unless the line was deleted, so ` (new)` on every row is a word a
 * reader stops seeing while ` (old)` is the fact that no such line exists any more. The tool prints
 * both, from the same `pathRef`.
 */
function noticeRef(comment: ReviewSend["comments"][number]): string {
	return sanitizeLine(pathRef(comment.rel, comment.line, comment.endLine, comment.side === "old" ? "old" : undefined));
}

/**
 * The pending sends as one burst: a counted line for the model, a row per comment
 * for the drawer, capped so a long review cannot spend a turn's context.
 *
 * `count` is the comments, not the sends — a reader wants to know how many notes
 * came back — while `ids` are the sends, because those are what a settle removes.
 */
export function reviewBurst(sends: readonly ReviewSend[]): PendingBurst {
	const comments = sends.flatMap((send) => send.comments);
	return {
		source: "code-review",
		count: comments.length,
		headline: `${plural(comments.length, "review comment")} sent`,
		expand: REVIEW_EXPAND,
		ids: sends.map((send) => send.id),
		rows: comments.slice(0, NOTICE_ROWS).map((comment) => ({
			label: noticeRef(comment),
			detail: clipText(sanitizeLine(comment.body), NOTICE_ROW_CHARS),
		})),
		at: Math.min(...sends.map((send) => send.at)),
	};
}
