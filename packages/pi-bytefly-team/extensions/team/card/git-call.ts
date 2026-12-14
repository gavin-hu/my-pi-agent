/**
 * One git command's answer as a landing folds it, and the two ways a refusal spells one.
 *
 * `lib/host/git/runner.ts` is the seam a caller *executes* through: it answers stdout, stderr and a code.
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

/** The first line of git's output, for a refusal that quotes the tool rather than the transcript. */
export function firstLine(text: string): string {
	const line = text.split("\n").find((entry) => entry.trim() !== "");
	return (line ?? "").trim();
}

/** One numstat row, as the proof reports it. */
export interface LandRow {
	/** The path git names, which a rename spells `old => new`. */
	path: string;
	/** Lines the merge added. */
	added: number;
	/** Lines it removed. */
	deleted: number;
}

/**
 * One numstat's rows, in git's order.
 *
 * A binary file reports `-` for both counts; it is read as zero rather than a number, because the
 * count is the thing a reader acts on and "-" is how git says it cannot give one. A rename's
 * `old => new` spelling is kept whole: the path is what a hotspot check needs, and no hotspot is
 * ever renamed by hand.
 */
export function parseNumstat(text: string): LandRow[] {
	const rows: LandRow[] = [];
	for (const line of text.split("\n")) {
		if (line.trim() === "") continue;
		const [added = "", deleted = "", ...rest] = line.split("\t");
		const path = rest.join("\t").trim();
		if (path === "") continue;
		rows.push({ path, added: numstatCount(added), deleted: numstatCount(deleted) });
	}
	return rows;
}

/** `-` is git saying it cannot count; anything else is a count. */
function numstatCount(raw: string): number {
	const value = Number.parseInt(raw, 10);
	return Number.isFinite(value) ? value : 0;
}
