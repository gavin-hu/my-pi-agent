/**
 * The sentences a refusal prints: one wording, so a field that is too long, a list that names
 * too many paths, and a path outside the repository read the same wherever they are refused.
 *
 * Only the sentence is shared. A caller keeps its own reading of the value and its own cap,
 * which is why the two that carry a number are functions and the fixed one is a constant.
 */

/**
 * A field a card cannot keep because it is too long: the length it arrived at, the cap, and what
 * to trim.
 *
 * One body, because "must be at most 1000 characters" sent a caller back to guess at the number it
 * sent, and the guess is a whole turn: the sentence a refusal prints is where the edit is made.
 */
export function overLimit(what: string, length: number, limit: number): string {
	return `${what} is ${length} characters; the limit is ${limit} — trim ${length - limit}.`;
}

/**
 * The three refusals a path list earns, in the one wording both normalizers print.
 *
 * Only the sentence is shared: a caller keeps its own reading of the path — a claim resolves it
 * against the repository, a card's hint compares it lexically — and its own cap, which is why the
 * two that carry a value are functions and the fixed one is a constant.
 */
export function tooManyPaths(limit: number): string {
	// Both readings are prefixes — a card's hint in the write gate, a claim in the bus's overlap rule —
	// so the route a reader needs past the cap is the same for each: the directory, not its files.
	return `at most ${limit} paths are allowed. A path is a prefix, so name the directory its files share.`;
}

/** A path entry that cleans to nothing, or that its caller treats as empty. */
export const EMPTY_PATH = "every path must be a non-empty string.";

/** A path outside the repository, in the spelling the caller gave it. */
export function outsideRepository(path: string): string {
	return `path "${path}" is outside the repository.`;
}
