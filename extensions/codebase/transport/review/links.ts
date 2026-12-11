/**
 * The review's own addresses, and the prefix they answer under.
 *
 * One page, one prefix: the review links only into itself, so this is the whole vocabulary a
 * bookmark, a redirect or the file view needs. A comparison rides the query as the preset's
 * word when one names it, else as its two sides, so a link round-trips through the same
 * parser the tool uses. `URLSearchParams` does the encoding once, because a path can hold a
 * `+` or a `#` that hand-built text would put into the query as themselves and the router
 * would read back as something else.
 *
 * No imports beyond the scope's own words: the leaf the routes and the views both read.
 */

import type { DiffSide } from "../../../../lib/surface/diff/modes.ts";
import { type ReviewPreset, type ReviewScope, wireSide } from "../../diff/scope.ts";
import { REVIEW, viewHref } from "../../shell/views.ts";

/**
 * Where the diff's pages answer: the page's own address, not the prefix it used to be mounted on.
 *
 * Every link the diff draws is built from this, so a reader follows one hop — to the page — rather
 * than being redirected into it. There is no other prefix to reach: the page mounts one address
 * and keeps no alias, so this is where a review is read.
 */
export const REVIEW_BASE = viewHref(REVIEW);

/** The query a comparison rides: its word when one names it, else the two sides it compares. */
export function scopeQuery(scope: ReviewScope, preset?: ReviewPreset): Record<string, string> {
	if (preset !== undefined) return { scope: preset };
	return { from: wireSide(scope.from), to: wireSide(scope.to) };
}

/** The page for a comparison named by a preset word, which needs no sides spelled out. */
export function presetHref(preset: ReviewPreset, file?: string): string {
	const query = new URLSearchParams({ scope: preset });
	if (file !== undefined) query.set("file", file);
	return `${REVIEW_BASE}/new?${query.toString()}`;
}

/** The page's own address under a base: the comparison it draws, and the file when one is drawn. */
export function reviewHref(base: string, scope: ReviewScope, preset?: ReviewPreset, file?: string): string {
	const query = new URLSearchParams(scopeQuery(scope, preset));
	if (file !== undefined) query.set("file", file);
	return `${base}/new?${query.toString()}`;
}

/** The review page for a comparison and, when a link names one, one file. */
export function newHref(scope: ReviewScope, preset?: ReviewPreset, file?: string): string {
	return reviewHref(REVIEW_BASE, scope, preset, file);
}

/**
 * What a whole-file address carries beyond the path: the side it asks for, and the line it lands on.
 *
 * A side is how a reader asks for the other end of a comparison — a deleted file's own text is on the
 * `from` side — and it is only ever a side the comparison names. The line is the row the mode lands on,
 * so a whole file opens where the diff was being read.
 */
export interface WholeLink {
	/** The side to draw, when it is not the comparison's `to`. */
	side?: DiffSide;
	/** The line the mode lands on. */
	line?: number;
}

/**
 * One listed file's whole text, as the review page's own third mode.
 *
 * The mode rides the page's address rather than a document of its own: `file` names the selection and
 * `whole` the mode, so the comparison, the rail and the pane stay the ones the reader was on. No token:
 * this link is a query on the page that drew it, not a passer of credentials between pages.
 */
export function wholeHref(rel: string, scope: ReviewScope, preset?: ReviewPreset, link: WholeLink = {}): string {
	const query = new URLSearchParams({ ...scopeQuery(scope, preset), file: rel, whole: "1" });
	if (link.side !== undefined) query.set("side", wireSide(link.side));
	if (link.line !== undefined) query.set("line", String(link.line));
	return `${REVIEW_BASE}/new?${query.toString()}`;
}

/**
 * What a view-file link carries beyond the path: the line it lands on, and where the reader left.
 *
 * `back` is one field naming the page to return to — `"focus"` for a focused page, else that
 * section's index — rather than two flags restating what the linking page looked like.
 */
export interface FileLink {
	/** The line the view lands on. */
	line?: number;
	/** Where the reader left: `"focus"` or a section index. */
	back?: string;
}

/**
 * One listed file's whole text, as the document that draws it.
 *
 * Still served while the pane's own mode arrives: the two doors are one behaviour apart, and this one is
 * the head's until the mode takes it over, which is what the card's last step does. The token is the
 * page's, so a document that attaches nothing looks to the mount like a tab that left.
 */
export function fileHref(
	rel: string,
	scope: ReviewScope,
	preset?: ReviewPreset,
	token?: string,
	link: FileLink = {},
): string {
	const query = new URLSearchParams({ ...scopeQuery(scope, preset), path: rel });
	if (token !== undefined) query.set("token", token);
	if (link.back !== undefined) query.set("back", link.back);
	if (link.line !== undefined) query.set("line", String(link.line));
	return `${REVIEW_BASE}/file?${query.toString()}`;
}
