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
 * What a view-file link carries beyond the path: the line it lands on, and where the reader left.
 *
 * `back` is one field naming the page to return to — `"focus"` for a focused page, else that
 * section's index — rather than two flags restating what the linking page looked like. It rides
 * the address the way a comparison does, so the file view rebuilds its way back from what it was
 * given instead of from a page path a server would then have to trust.
 */
export interface FileLink {
	/** The line the view lands on. */
	line?: number;
	/** Where the reader left: `"focus"` or a section index. */
	back?: string;
}

/**
 * One listed file's whole text, as the view that draws it.
 *
 * The token is the page's, and the view carries it so the page can hold its own stream: a file
 * view is the same review in the same tab, and a document that attaches nothing would look to
 * the mount like a tab that left. A link with no token still reads the file; it just holds no
 * page, which is what a pasted or stale address deserves.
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
