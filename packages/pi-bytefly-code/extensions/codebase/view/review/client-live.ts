/**
 * The review's live frame: the stream's frames, the reload chip, and the stale check before a
 * composer opens.
 *
 * Two limits belong here rather than in a commit message, because a reader of the code meets
 * them as behaviour:
 *
 * - **A frame that lands while a composer is open is held, not applied.** Repainting threads
 *   under a box being typed into would close it, so the state waits in `livePending` and lands
 *   when the box closes — the tab is stale until then, which is the price of not eating the
 *   sentence. Held is not dropped: `closeComposer` calls `liveFlush`, so the frame arrives.
 * - **The page is never reloaded by a frame.** `moved` reveals the header's reload chip, which
 *   is the page's existing way out and keeps every draft; a reload that fires itself under a
 *   reader is how a page loses the place they were reading.
 *
 * The stream's own states — connecting, live, reconnecting, dead — are the kit's, so the chip's
 * words come from `paintLiveState` and this module adds nothing to them.
 */

import { pageSource } from "@gavin-hu/pi-bytefly/lib/base/text.ts";
import {
	byId,
	nodeList,
	type ReviewComment,
	type ReviewDocument,
	type ReviewEvent,
	type ReviewNode,
} from "./client-state.ts";

export interface ReviewFrame {
	comments?: ReviewComment[];
	reviewed?: string[];
}

export interface LiveStreamOptions {
	url: string;
	token: string;
	events: string[];
	words(state: string): void;
	frame(event: ReviewEvent): void;
}

export interface LiveDeps {
	doc: ReviewDocument;
	base: string;
	token: string;
	rev: string;
	liveChip: ReviewNode | null;
	livePending: ReviewFrame | null;
	liveSettled: boolean;
	adoptReview(review: ReviewFrame): void;
	paintThreads(): void;
	paintChrome(): void;
	paintSendList(): void;
	isSendOpen(): boolean;
	getJson(url: string): Promise<unknown>;
	liveStream(options: LiveStreamOptions): void;
	paintLive(node: ReviewNode, tone: string, label: string, title?: string): void;
	paintLiveState(node: ReviewNode, state: string): void;
}

/**
 * The page's one stale mark: the header's reload chip, which keeps every draft.
 *
 * Three things learn the tree moved — a pushed frame, a refused write, and the press that asked
 * first — and all three come through here, so the page cannot grow a second way of saying it.
 */
export function revealReload(deps: { doc: ReviewDocument }): void {
	const hint = byId(deps.doc, "reload-hint");
	if (hint) hint.hidden = false;
}

/**
 * Ask for the revision this page would render now, and hand done whether it moved.
 *
 * One GET on the press that opens a composer: nothing here polls, and only a valid answer that
 * differs counts as moved — a refused or unreachable check says "not moved" so the composer
 * opens as it always did, and the write's own 409 stays the guarantee behind the courtesy.
 *
 * The read is the kit's getJson, which resolves null for every way this cannot tell rather
 * than rejecting into a chain nothing awaits.
 */
export function staleCheck(
	deps: Pick<LiveDeps, "base" | "token" | "rev" | "getJson">,
	done: (stale: boolean) => void,
): void {
	deps.getJson(deps.base + "/rev?token=" + encodeURIComponent(deps.token)).then(function (body) {
		const answer = body as { rev?: unknown } | null;
		done(!!(answer && typeof answer.rev === "string" && answer.rev !== deps.rev));
	});
}

/** One sink for both a frame that could apply and one that had to wait. */
export function liveApply(deps: LiveDeps, review: ReviewFrame): void {
	deps.adoptReview(review);
	// The frame is a write another tab made, so it repaints what a write repaints. paintChrome
	// owns the count, the states, the progress and the filter; the threads are paintThreads', and a
	// frame that stopped at data.comments changed the count while drawing nothing (#843).
	deps.paintThreads();
	deps.paintChrome();
	// A confirmation must list what the press would send: the dialog's list is re-read while it is
	// open, rather than holding the frame until it closes.
	if (deps.isSendOpen()) deps.paintSendList();
}

/** A composer is open on this page: the reader is typing, and a repaint would close it. */
export function liveTyping(deps: Pick<LiveDeps, "doc">): boolean {
	return nodeList(deps.doc, ".rv-compose").length > 0;
}

/**
 * The box just closed, so whatever arrived while it was open can be applied now.
 *
 * Called by closeComposer, which is why a dropped frame is a delay and never a loss.
 */
export function liveFlush(deps: LiveDeps): void {
	if (deps.livePending === null) return;
	const review = deps.livePending;
	deps.livePending = null;
	liveApply(deps, review);
}

export function liveFrame(deps: LiveDeps, event: ReviewEvent): void {
	if (event && event.data === "closed") {
		// The review is over, so the stream is ended by the server and the chip stops pretending
		// it will come back. Nothing on the page is stale — it is the last state there was.
		deps.liveSettled = true;
		deps.livePending = null;
		if (deps.liveChip) {
			deps.paintLive(deps.liveChip, "muted", "review closed", "This review ended — run /review to open another");
		}
		return;
	}
	let frame: { moved?: boolean; review?: ReviewFrame } | null = null;
	try {
		frame = JSON.parse(event && event.data ? event.data : "") as { moved?: boolean; review?: ReviewFrame } | null;
	} catch (error) {
		return;
	}
	if (!frame) return;
	if (frame.moved) {
		// The tree moved under every tab. The way out is the header's reload, which keeps drafts.
		revealReload(deps);
		return;
	}
	if (frame.review) {
		if (liveTyping(deps)) {
			deps.livePending = frame.review;
			return;
		}
		liveApply(deps, frame.review);
	}
}

export function startLive(deps: LiveDeps): void {
	if (!deps.liveChip) return;
	deps.liveStream({
		url: deps.base + "/events",
		token: deps.token,
		// The page's stream carries both drawings, so a diff's news is named: the tree's status
		// frames are a different event, and a listener that took every frame would repaint on them.
		// The closing word stays unnamed, because it is the one frame that is nobody's view.
		events: ["review", "moved"],
		words: function (state) {
			// A closed review's word is the page's, not a stream state's, so the kit's table does
			// not get to overwrite it once the server has said the review is over.
			if (deps.liveSettled) return;
			if (deps.liveChip) deps.paintLiveState(deps.liveChip, state);
		},
		frame: function (event) {
			liveFrame(deps, event);
		},
	});
}

export const REVIEW_LIVE_JS = [revealReload, staleCheck, liveApply, liveTyping, liveFlush, liveFrame, startLive]
	.map(pageSource)
	.join("\n\n");
