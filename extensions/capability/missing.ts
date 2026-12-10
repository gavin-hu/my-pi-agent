/**
 * What a failed command says when the program was never installed — and what it should have said.
 *
 * A shell that cannot find a program prints one line and exits 127, and the model reads that as a
 * problem to route around: the next turn reimplements `ffmpeg` in Python. The repair is one paragraph
 * appended to the shell's own output, naming the install line from the register, or asking the person
 * when the register has never heard of the command.
 *
 * Three things keep it from firing on the wrong result, because the phrase it looks for is ordinary
 * English that a `grep` happily prints:
 * - the result must be a failure, and its exit code must be 127 when Pi reports one;
 * - a *line* must start with a shell or a wrapper and name the program — `docs/a.md:1: bash: foo: …`
 *   is a file's text and not this failure;
 * - the program's word must be found, or there is nothing to say.
 *
 * The output is never rewritten: the paragraph goes after it, so the failure the person sees is the
 * one the shell printed, and the repair can be read off the end of it. Appending is also what makes a
 * second pass a no-op — the paragraph's own sentence is the marker.
 *
 * Value-only: a result in, a string out.
 */

import { COMMANDS } from "./register.ts";

/** What the repair needs from a finished `bash` result. */
export interface Failure {
	/** The result's text, shell output and Pi's own status line. */
	text: string;
	/** Pi's own verdict on the call. */
	isError: boolean;
	/** `structuredContent.exit_code`, when the host reports one. */
	exitCode?: number;
}

/** The repaired text, and the program the repair named, when it named one. */
export interface Repair {
	text: string;
	word: string;
	install?: string;
}

/** The sentence every repair carries, and the mark that keeps a second pass from adding another. */
export const REPAIR_MARK = "is not installed.";

/** A shell's missing-program line: the shapes `bash`, `zsh`, `sh`, `env`, `sudo` and `make` print. */
const MISSING = /^(?:[\w./-]*sh|env|sudo|make(?:\[\d+\])?):\s+(?:line\s+)?(?:\d+:\s+)?(.+)$/i;

/** What follows the shell's name, in the two orders shells spell it. */
const SHAPES: readonly RegExp[] = [
	/^(?<word>[^\s:]+):\s+command not found$/i,
	/^command not found:\s*(?<word>[^\s:]+)$/i,
	/^(?<word>[^\s:]+):\s+not found$/i,
	/^(?<word>[^\s:]+):\s+No such file or directory$/i,
];

/**
 * The paragraph to append, or `undefined` when this result is not a missing program — or already says
 * so, which is what a second handler pass would see.
 */
export function repair(failure: Failure): Repair | undefined {
	if (!failure.isError) return undefined;
	if (failure.text.includes(REPAIR_MARK)) return undefined;
	if (failure.exitCode !== undefined && failure.exitCode !== 127) return undefined;
	const word = missingWord(failure.text);
	if (word === undefined) return undefined;
	const command = COMMANDS.find((entry) => entry.name === word || entry.words.includes(word));
	const sentence =
		command === undefined
			? `\`${word}\` is not installed. Ask the person for the install line with \`question\` — do not reimplement it in a script.`
			: `\`${word}\` is not installed. Install it with \`${command.install}\`, or ask the person with \`question\` — do not reimplement it in a script.`;
	return {
		text: `${failure.text.trimEnd()}\n\n${sentence}`,
		word,
		...(command === undefined ? {} : { install: command.install }),
	};
}

/** The program a shell said it could not find, by the shell's own line and nothing else. */
export function missingWord(text: string): string | undefined {
	for (const line of text.split("\n")) {
		const rest = MISSING.exec(line.trim())?.[1];
		if (rest === undefined) continue;
		for (const shape of SHAPES) {
			const found = shape.exec(rest.trim())?.groups?.word;
			if (found !== undefined) return found.replace(/[`'"]/g, "");
		}
	}
	return undefined;
}
