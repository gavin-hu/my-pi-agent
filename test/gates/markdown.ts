/**
 * A markdown link: the target inside its parentheses, the anchor after the `#`, and the path that
 * anchor names on the page it is rendered from.
 *
 * One rule, read by two surfaces that must not hold it twice. `test/gates/rules/doc-links.ts` holds every
 * doc's link to a target that exists; the landing door (`lib/record/workflow/land.ts`) tolerates the rewrite
 * of a link whose target a module move left behind. The second is honest only while it is the first's
 * judgement — "this target does not resolve" — so both read this module rather than a copy of it.
 *
 * Pure, and repo-relative: `from` is a directory path and the answer is a path from the repository's
 * root, because that is the form both callers hold their tree in. Whether the path *exists* is the
 * caller's question: the gate asks the checkout (`existsSync`), the door asks a git tree (`ls-tree`).
 */

import { posix } from "node:path";

/** One link as markdown spells it: `[label](./target.md#anchor)`. */
export interface MarkdownLink {
	/** The destination inside the parentheses, anchor included: `./target.md#anchor`. */
	link: string;
	/** The path before the `#`: `./target.md`, or `""` for an anchor on the page itself. */
	target: string;
	/** The text after the `#`, or `""`. */
	anchor: string;
	/** Where the destination starts, so a caller can rebuild the text around the link. */
	at: number;
}

/** The link grammar both readers resolve: a destination with no space and no closing parenthesis. */
const LINK = /\]\(([^)\s]+)\)/g;

/** Every link in `text`, in document order. */
export function linksIn(text: string): MarkdownLink[] {
	return [...text.matchAll(LINK)].map((match) => {
		const link = match[1] ?? "";
		const hash = link.indexOf("#");
		return {
			link,
			target: hash === -1 ? link : link.slice(0, hash),
			anchor: hash === -1 ? "" : link.slice(hash + 1),
			at: (match.index ?? 0) + 2,
		};
	});
}

/** `text` with each link's path replaced by the one `targetOf` answers, its anchor kept. */
function rebuilt(text: string, targetOf: (link: MarkdownLink) => string): string {
	let out = "";
	let cursor = 0;
	for (const link of linksIn(text)) {
		out += text.slice(cursor, link.at);
		out += targetOf(link) + (link.anchor === "" ? "" : `#${link.anchor}`);
		cursor = link.at + link.link.length;
	}
	return out + text.slice(cursor);
}

/**
 * `text` with every link's path blanked, so two files compare on their prose and their anchors.
 *
 * The landing door's tolerance is built on this: with the paths gone, two changelogs that differ only
 * in *which file* a link names are equal, and the anchor — the part a rewrite does not have to touch —
 * still has to match.
 */
export function withoutTargets(text: string): string {
	return rebuilt(text, () => "");
}

/** `text` with every link that named `from` now naming `to`, each anchor kept. */
export function rewrittenTarget(text: string, from: string, to: string): string {
	return rebuilt(text, (link) => (link.target === from ? to : link.target));
}

/**
 * The repo-relative path a link names, from the directory `from` holds, or `undefined`.
 *
 * `undefined` is every link this rule does not answer for: an absolute URL, a path that escapes the
 * repository's root, and an anchor on the page itself (`target` is `""`) — the caller knows which file
 * that is and this module does not.
 */
export function resolveDocLink(from: string, target: string): string | undefined {
	if (!target.startsWith("./") && !target.startsWith("../")) return undefined;
	const joined = posix.join(from === "" ? "." : from, target);
	const path = joined.startsWith("./") ? joined.slice(2) : joined;
	if (path === "." || path === "" || path.startsWith("../")) return undefined;
	return path;
}

/** GitHub's heading anchor: link text kept, emphasis dropped, punctuation gone, spaces hyphenated. */
export function headingAnchor(heading: string): string {
	return heading
		.replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
		.replace(/[`*]/g, "")
		.toLowerCase()
		.replace(/[^\p{L}\p{N} _-]/gu, "")
		.trim()
		.replace(/ /g, "-");
}

/** A fenced code block's fence, whose contents are not markdown at all. */
const FENCE = /^\s*(?:```|~~~)/;

/** A heading, as the anchor above is built from it. */
const HEADING = /^#{1,6}\s+(.+?)\s*$/;

/** The anchors a rendered page offers, including GitHub's `-1`, `-2` suffixes for a repeated heading. */
export function anchorsIn(text: string): Set<string> {
	const anchors = new Set<string>();
	const seen = new Map<string, number>();
	let fenced = false;
	for (const line of text.split("\n")) {
		if (FENCE.test(line)) {
			fenced = !fenced;
			continue;
		}
		const heading = fenced ? null : HEADING.exec(line)?.[1];
		if (heading === undefined || heading === null) continue;
		const base = headingAnchor(heading);
		const count = seen.get(base) ?? 0;
		seen.set(base, count + 1);
		anchors.add(count === 0 ? base : `${base}-${count}`);
	}
	return anchors;
}
