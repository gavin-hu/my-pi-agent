/**
 * The review's event frames: what an open page is told, and what tells it there is nothing to fetch.
 *
 * A frame used to carry a bare kind, so every frame meant "refetch the whole island and repaint".
 * It now carries the one fact that decides whether there is anything to fetch — the revision for a
 * plan, the comment count for a comment — so a page that already holds it does nothing. That
 * idempotence is the whole reason the frame stays small: a busy session must not become a refetch
 * storm, and a page must not repaint under a reader who is looking at it.
 *
 * One codec for both halves. The server encodes with {@link frameText}, the page parses with
 * {@link parseFrame}, and the shape is declared once, in `types.ts`, because a frame the page
 * cannot read is a page that stops updating in silence.
 *
 * **A bare kind is still read as that kind.** A page loaded from a cached response, or a tab from
 * before this build, must refetch rather than throw: the old behaviour is never a broken one.
 *
 * The two functions below are spliced into a page's bundle, so they are JavaScript on their own:
 * no imports, no helper they do not carry, and — the trap — no type cast, which `String(fn)` would
 * emit into the page as syntax the browser cannot parse.
 */

import { pageSource } from "../../../lib/kernel/core/text.ts";
import type { ReviewFrame } from "../types.ts";

/** One frame, as the bytes an event stream carries. A payload is one line, so this must not wrap. */
export function frameText(frame: ReviewFrame): string {
	return JSON.stringify(frame);
}

/**
 * A frame as the page reads it, from the payload an event carried.
 *
 * Answers `undefined` for anything this build does not know — an empty payload, another event
 * name's data, a kind a later build added — and the page then does nothing, which is the one safe
 * answer for a frame it cannot act on. A field it cannot trust is dropped rather than passed on:
 * the caller compares these values, so a revision that is not a string or a count that is not a
 * number leaves the frame saying "something changed" without a claim it cannot keep.
 */
export function parseFrame(data: string | undefined): ReviewFrame | undefined {
	if (typeof data !== "string") return undefined;
	const text = data.trim();
	if (text === "") return undefined;
	if (text.charAt(0) !== "{") {
		// The bare kind an older server sent, and the only thing a page can still act on.
		if (text !== "plan" && text !== "comment" && text !== "closed") return undefined;
		return { kind: text };
	}
	let parsed: unknown;
	try {
		parsed = JSON.parse(text);
	} catch {
		return undefined;
	}
	if (!parsed || typeof parsed !== "object" || !("kind" in parsed)) return undefined;
	const kind = parsed.kind;
	if (kind !== "plan" && kind !== "comment" && kind !== "closed") return undefined;
	const frame: ReviewFrame = { kind };
	if ("rev" in parsed && typeof parsed.rev === "string" && parsed.rev !== "") frame.rev = parsed.rev;
	if ("count" in parsed && typeof parsed.count === "number" && Number.isFinite(parsed.count) && parsed.count >= 0) {
		frame.count = parsed.count;
	}
	return frame;
}

/**
 * Whether a frame tells this page anything it does not already hold.
 *
 * The one rule about a frame that has to be true on both sides of the wire: a plan frame is news
 * unless the page already renders that revision, and a comment frame is news unless the page
 * already lists that many comments. A frame that omits its fact cannot say the page is current, so
 * it is news. A close is always news — it is the page's last frame.
 *
 * A note another tab settles changes no comment's number and no word of the plan, so a page that
 * already lists the count is not re-read for it; the tab that settled it is the one that asked.
 */
export function frameIsNews(frame: ReviewFrame, held: { rev: string; count: number }): boolean {
	if (frame.kind === "closed") return true;
	if (frame.kind === "plan") return frame.rev === undefined || frame.rev !== held.rev;
	return frame.count === undefined || frame.count !== held.count;
}

/** The codec as source, for the client bundle: a page parses the frame it is sent, and reads it. */
export const WEB_FRAMES_JS = [parseFrame, frameIsNews].map(pageSource).join("\n\n");
