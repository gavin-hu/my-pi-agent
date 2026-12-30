/**
 * Pure shell-command detection for the tool guide: the first routed command in a bash call and the
 * first inline interpreter it runs.
 *
 * Value-only: shell text in, route or program out.
 */

import { type RouteMatch, routeOf } from "@gavin-hu/pi-bytefly/lib/host/routing.ts";
import {
	bare,
	commandWords,
	splitShellSegments,
	stripHeredocs,
	unwrapShellCommand,
} from "@gavin-hu/pi-bytefly/lib/host/shell.ts";

/** Flags that make an interpreter run source from its arguments rather than a file. */
const INLINE_CODE_FLAGS: Readonly<Record<string, readonly string[]>> = {
	node: ["-e", "--eval", "-p", "--print", "-"],
	bun: ["-e", "--eval", "-p", "--print", "-"],
	ruby: ["-e"],
	perl: ["-e"],
	lua: ["-e"],
	php: ["-r"],
	tsx: ["-e", "--eval"],
	"ts-node": ["-e", "--eval"],
};

/** Whether a program name is a CPython-style interpreter (`python`, `python3`, `python3.12`, `pypy3`). */
function isPythonProgram(program: string): boolean {
	return /^(?:python(?:\d+(?:\.\d+)?)?|pypy3?)$/.test(program);
}

/** The inline interpreter in one word list, or undefined when it runs no inline source. */
function inlineInterpreterOf(words: readonly string[]): string | undefined {
	const head = words[0];
	if (head === undefined) return undefined;
	const program = bare(head);
	const args = words.slice(1);
	if (isPythonProgram(program)) return args.includes("-c") || args.includes("-") ? program : undefined;
	if (program === "deno") {
		const subcommand = args.find((word) => !word.startsWith("-"));
		return subcommand === "eval" ? program : undefined;
	}
	const flags = INLINE_CODE_FLAGS[program];
	return flags !== undefined && args.some((word) => flags.includes(word)) ? program : undefined;
}

/** Run `find` over a segment, then unwrap its wrappers or shell body until one answers. */
function inSegment<T>(
	text: string,
	depth: number,
	find: (words: readonly string[]) => T | undefined,
): T | undefined {
	if (depth > 4) return undefined;
	const found = find(commandWords(text));
	if (found !== undefined) return found;
	const inner = unwrapShellCommand(text);
	return inner === undefined ? undefined : inSegment(inner, depth + 1, find);
}

/** Run `find` across each shell segment of a command, after heredoc bodies are removed. */
function acrossSegments<T>(command: string, find: (segment: string) => T | undefined): T | undefined {
	for (const segment of splitShellSegments(stripHeredocs(command))) {
		const found = find(segment.text);
		if (found !== undefined) return found;
	}
	return undefined;
}

/** The first routed command in a bash call, so its result can carry one reminder. */
export function routedCommandOf(command: string): RouteMatch | undefined {
	return acrossSegments(command, (segment) =>
		inSegment(segment, 0, (words) => {
			const head = words[0];
			return head === undefined ? undefined : routeOf(bare(head), words.slice(1));
		}),
	);
}

/** The first inline interpreter a bash command runs, or undefined. */
export function inlineInterpreterOfCommand(command: string): string | undefined {
	return acrossSegments(command, (segment) => inSegment(segment, 0, inlineInterpreterOf));
}
