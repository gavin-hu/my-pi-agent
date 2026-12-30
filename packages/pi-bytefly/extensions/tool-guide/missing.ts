/**
 * What a failed command says when the program was never installed — and what it should have said.
 *
 * A shell that cannot find a program prints one line and exits non-zero, and the model reads that as a
 * problem to route around: the next turn reimplements `ffmpeg` in Python. The repair is one paragraph
 * appended to the shell's own output, naming the install line from the register, or asking the person
 * when the register has never heard of the command.
 *
 * Four things keep it from firing on the wrong result, because the phrase it looks for is ordinary
 * English that a `grep` happily prints:
 * - the result must be a failure, and a *POSIX* one must exit 127 when Pi reports a code — Windows'
 *   own shells report a code of their own (cmd exits 9009), so their shapes stand on `isError` alone;
 * - a *line* must start with a shell or a wrapper and name the program — `docs/a.md:1: bash: foo: …`
 *   is a file's text and not this failure;
 * - PowerShell names its program twice, at the front of the line and inside `The term '…'`; the two
 *   must agree, which is what tells its failure from a transcript of one;
 * - the program's word must be found, or there is nothing to say.
 *
 * The output is never rewritten: the paragraph goes after it, so the failure the person sees is the
 * one the shell printed, and the repair can be read off the end of it. Appending is also what makes a
 * second pass a no-op — the paragraph's own sentence is the marker.
 *
 * Value-only: a result and a platform in, a string out.
 */

import { COMMANDS, installLine } from "./register.ts";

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

/** Which shell said it: a POSIX one wants exit 127, and Windows' own stand on the error alone. */
export type Shell = "posix" | "windows";

/** The program a failure names, and the shell that named it. */
export interface Missing {
	word: string;
	shell: Shell;
}

/** The sentence every repair carries, and the mark that keeps a second pass from adding another. */
export const REPAIR_MARK = "is not installed.";

/** A shell's missing-program line: the shapes `bash`, `zsh`, `sh`, `fish`, `env`, `sudo` and `make` print. */
const MISSING = /^(?:[\w./-]*sh|fish|env|sudo|make(?:\[\d+\])?):\s+(?:line\s+)?(?:\d+:\s+)?(.+)$/i;

/** What follows the shell's name, in the orders shells spell it. */
const SHAPES: readonly RegExp[] = [
	/^(?<word>[^\s:]+):\s+command not found$/i,
	/^command not found:\s*(?<word>[^\s:]+)$/i,
	/^Unknown command:\s*(?<word>[^\s:]+)$/i,
	/^(?<word>[^\s:]+):\s+not found$/i,
	/^(?<word>[^\s:]+):\s+No such file or directory$/i,
];

/**
 * cmd's line, which starts with the word it could not find.
 *
 * `'ffmpeg' is not recognized as an internal or external command, operable program or batch file.`
 * It says nothing about a shell, so the line's own start is what keeps a file's text out.
 */
const CMD_MISSING = /^'?(?<word>[^\s':]+)'? is not recognized as an internal or external command\b/i;

/**
 * PowerShell's, which names the program at the front and again inside `The term '…'`.
 *
 * The prefix is read lazily because PS5.1 prints `ffmpeg : …` and a full path can sit there, and the
 * two names are compared by the caller: a transcript or a search result quoting the clause has a
 * prefix that is not the term, and that is the difference this rule turns on. Windows PowerShell says
 * `as the name of a cmdlet` and PowerShell 7 says `as a name of a cmdlet`, so the article is optional.
 */
const POWERSHELL_MISSING =
	/^(?<outer>.+?)\s*:\s*The term '(?<word>[^']+)' is not recognized as (?:the |a )?name of a (?:cmdlet|function|script file|operable program)\b/i;

/** Quote characters a shell wraps the word in, which the register does not know it by. */
const QUOTES = /[`'"]/g;

/** The word a shell could not find, and which shell said so, or `undefined` when nothing did. */
export function missingOf(text: string): Missing | undefined {
	for (const line of text.split("\n")) {
		const trimmed = line.trim();
		const windows = windowsOf(trimmed);
		if (windows !== undefined) return { word: windows, shell: "windows" };
		const rest = MISSING.exec(trimmed)?.[1];
		if (rest === undefined) continue;
		for (const shape of SHAPES) {
			const found = shape.exec(rest.trim())?.groups?.word;
			if (found !== undefined) return { word: found.replace(QUOTES, ""), shell: "posix" };
		}
	}
	return undefined;
}

/** Windows' two shells, whose lines carry the program and no shell prefix. */
function windowsOf(line: string): string | undefined {
	const cmd = CMD_MISSING.exec(line)?.groups?.word;
	if (cmd !== undefined) return cmd.replace(QUOTES, "");
	const powershell = POWERSHELL_MISSING.exec(line)?.groups;
	if (powershell?.outer === undefined || powershell.word === undefined) return undefined;
	if (powershell.outer.toLowerCase() !== powershell.word.toLowerCase()) return undefined;
	return powershell.word.replace(QUOTES, "");
}

/**
 * The paragraph to append, or `undefined` when this result is not a missing program — or already says
 * so, which is what a second handler pass would see.
 *
 * `platform` picks the install line: the register holds one per package manager, and a refusal that
 * names `brew` to a Windows session is a second failure waiting to happen.
 */
export function repair(failure: Failure, platform: NodeJS.Platform): Repair | undefined {
	if (!failure.isError) return undefined;
	if (failure.text.includes(REPAIR_MARK)) return undefined;
	const missing = missingOf(failure.text);
	if (missing === undefined) return undefined;
	// 127 is a POSIX shell's answer; Windows' own report a code of their own, so they stand on `isError`.
	if (missing.shell === "posix" && failure.exitCode !== undefined && failure.exitCode !== 127) return undefined;
	const command = COMMANDS.find((entry) => entry.name === missing.word || entry.words.includes(missing.word));
	const word = missing.word.replace(/`/g, "'");
	const sentence =
		command === undefined
			? `\`${word}\` is not installed. Ask the person for the install line with \`question\` — do not reimplement it in a script.`
			: `\`${word}\` is not installed. Install it with \`${installLine(command, platform)}\`, or ask the person with \`question\` — do not reimplement it in a script.`;
	return {
		text: `${failure.text.trimEnd()}\n\n${sentence}`,
		word: missing.word,
		...(command === undefined ? {} : { install: installLine(command, platform) }),
	};
}

/** The program a shell said it could not find, by the shell's own line and nothing else. */
export function missingWord(text: string): string | undefined {
	return missingOf(text)?.word;
}
