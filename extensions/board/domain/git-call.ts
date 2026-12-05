/**
 * One git command's answer as a landing folds it, and the two ways a refusal spells one.
 *
 * `lib/shared/git/runner.ts` is the seam a caller *executes* through: it answers stdout, stderr and a code.
 * The landing folds all three into one flag and one string, because a refusal quotes the tool rather
 * than a transcript and a seam that threw is a failed command rather than a pass. The verb and the
 * changelog plan it delegates to quote the same answer, so the shape and its two spellings live here
 * rather than in either — a policy module cannot import the verb that calls it.
 */

/** One git command's answer: whether it succeeded, and the output a refusal quotes. */
export interface Call {
	ok: boolean;
	out: string;
}

/** The seam a caller hands a reader of its answers: one fixed argv, answered as {@link Call}. */
export type GitCall = (args: string[]) => Promise<Call>;

/** A sha as a sentence spells it. */
export function short(sha: string): string {
	return sha.slice(0, 8);
}

/** The first line of git's output, for a refusal that quotes the tool rather than the transcript. */
export function firstLine(text: string): string {
	const line = text.split("\n").find((entry) => entry.trim() !== "");
	return (line ?? "").trim();
}
