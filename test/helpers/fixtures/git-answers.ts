/**
 * A `pi` whose git answers are handed to it, so a suite can drive a reader without a repository.
 *
 * Two suites in `extensions/board/card/` read git through `pi.exec` — the tree's own facts, and the pair a
 * run records — and each had its own copy of this map until the shared-helper guard called it (#1623). The
 * shape is the seam's: the joined arguments, then the answer, with a miss answering `128` the way git
 * answers a revision it does not have.
 */

/**
 * A `pi` whose `exec` answers from `answers`, keyed by the arguments joined with a space.
 *
 * A key that is absent answers `128` with no output, which is git's own answer for a revision it cannot
 * resolve — so a case that forgets a call sees a silence rather than a passing read.
 */
export function piAnswering(answers: Record<string, { stdout: string; code: number }>): {
	exec: (
		command: string,
		args: string[],
	) => Promise<{ stdout: string; code: number; stderr: string; killed: boolean; truncated: boolean }>;
} {
	return {
		exec: async (_command: string, args: string[]) => ({
			...(answers[args.join(" ")] ?? { stdout: "", code: 128 }),
			stderr: "",
			killed: false,
			truncated: false,
		}),
	};
}
