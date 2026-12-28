/**
 * The review page's label rules, shared by the server renderer and the spliced client.
 *
 * Import-free bodies: `pageSource` hands a function's text to the browser bundle as written, so a
 * rule that references an imported binding would arrive naming a module the page never defines.
 * Callers pass their own `plural` where a count is worded.
 */

/** The word a file's state says, where the visible line no longer spends one on it. */
export function stateWord(state: string): string {
	// A file without a comment is not "unread": the page cannot know that.
	return state === "reviewed" ? "marked reviewed" : "no comment";
}

/** A path split for the rail: its directory and its name. */
export function splitPath(rel: string): { dir: string; name: string } {
	const cut = rel.lastIndexOf("/");
	return cut < 0 ? { dir: "", name: rel } : { dir: rel.slice(0, cut), name: rel.slice(cut + 1) };
}

/** The state a file wears in the rail and on its head. */
export function fileState(
	rel: string,
	comments: readonly { rel: string }[],
	reviewed: ReadonlySet<string>,
): string {
	if (reviewed.has(rel)) return "reviewed";
	return comments.some((comment) => comment.rel === rel) ? "commented" : "new";
}

/** What a row says about itself on its title: the count first, then the state where the count leaves it unsaid. */
export function railNoteText(
	state: string,
	count: number,
	plural: (count: number, word: string) => string,
): string {
	if (count === 0) return stateWord(state);
	const words = plural(count, "comment");
	return state === "reviewed" ? `${words}, marked reviewed` : words;
}
