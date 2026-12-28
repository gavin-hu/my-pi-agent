/**
 * Shell command grammar shared by the extensions that inspect a command line.
 *
 * Syntax only: segments, words, heredocs, nested bodies, redirection targets, and the wrappers that
 * stand in front of a command. Each caller keeps its own policy over these facts.
 *
 * Value-only and free of I/O, as every `lib/` module is.
 */

/** Characters a backslash escapes in a shell, for guard purposes. */
const SHELL_ESCAPABLE = /[\s"'\\$`;&|<>(){}[\]]/;

/** Whether a preceding backslash escapes the single character `next`. */
export function isShellEscapable(next: string): boolean {
	return SHELL_ESCAPABLE.test(next);
}

/** Whether `command` contains a backslash escape, including a trailing backslash. */
export function hasShellEscape(command: string): boolean {
	for (let i = 0; i < command.length; i++) {
		if (command[i] !== "\\") continue;
		const next = command[i + 1];
		if (next === undefined || isShellEscapable(next)) return true;
	}
	return false;
}

/** One shell word, with whether it began inside a quote (a quoted literal). */
export interface ShellWord {
	text: string;
	leadingQuoted: boolean;
}

/** One command between separators, with the operator that followed it. */
export interface ShellSegment {
	text: string;
	after: string;
}

/** One redirection target: the path and whether the command writes to it. */
export interface Redirect {
	target: string;
	/** True for output/read-write redirections; false for input-only. */
	write: boolean;
}

/** Whether a word is a shell variable assignment prefix. */
export function isAssignment(word: string): boolean {
	return /^[A-Za-z_][A-Za-z0-9_]*=/.test(word);
}

/**
 * Split a command on unquoted `;`, `&`, `|`, and newlines, preserving quotes and escapes.
 *
 * `after` is the operator that closed the segment, so a caller can tell a pipe from a sequence.
 */
export function splitShellSegments(command: string): ShellSegment[] {
	const segments: ShellSegment[] = [];
	let current = "";
	let quote: string | null = null;
	const push = (operator: string) => {
		const text = current.trim();
		if (text !== "") segments.push({ text, after: operator });
		current = "";
	};
	for (let i = 0; i < command.length; i++) {
		const ch = command[i];
		if (quote) {
			current += ch;
			if (ch === "\\" && quote === '"' && i + 1 < command.length) {
				const next = command[i + 1];
				if (isShellEscapable(next)) current += command[++i];
			} else if (ch === quote) {
				quote = null;
			}
			continue;
		}
		if (ch === "'" || ch === '"') {
			quote = ch;
			current += ch;
			continue;
		}
		if (ch === "\\" && i + 1 < command.length) {
			current += ch;
			current += command[++i];
			continue;
		}
		const pair = command.slice(i, i + 2);
		if (pair === "&&" || pair === "||") {
			push(pair);
			i += 1;
			continue;
		}
		if (ch === "|") {
			if (command[i + 1] === "&") i += 1;
			push("|");
			continue;
		}
		if (ch === ";" || ch === "\n") {
			push(ch);
			continue;
		}
		if (ch === "&") {
			const prev = command[i - 1];
			const next = command[i + 1];
			// `2>&1` and `&> f` name a stream, not a second command.
			if (prev === ">" || prev === "<" || next === ">") current += ch;
			else push("&");
			continue;
		}
		current += ch;
	}
	push("");
	return segments;
}

/** Split a command into segment texts, keeping the same quoting and escape rules. */
export function splitSegments(command: string): string[] {
	return splitShellSegments(command).map((segment) => segment.text);
}

/** Tokenize a shell segment into words, removing quotes and tracking quoted leads. */
export function tokenizeShell(segment: string): ShellWord[] {
	const words: ShellWord[] = [];
	let current = "";
	let leadingQuoted = false;
	let started = false;
	let quote: string | null = null;
	const push = () => {
		if (started) words.push({ text: current, leadingQuoted });
		current = "";
		leadingQuoted = false;
		started = false;
	};
	for (let i = 0; i < segment.length; i++) {
		const ch = segment[i];
		if (quote) {
			if (ch === "\\" && quote === '"' && i + 1 < segment.length) {
				const next = segment[i + 1];
				if (isShellEscapable(next)) current += segment[++i];
				else current += ch;
			} else if (ch === quote) {
				quote = null;
			} else {
				current += ch;
			}
			continue;
		}
		if (ch === "'" || ch === '"') {
			if (!started) {
				started = true;
				leadingQuoted = true;
			}
			quote = ch;
		} else if (ch === " " || ch === "\t") {
			push();
		} else if (ch === "\\" && i + 1 < segment.length) {
			started = true;
			const next = segment[i + 1];
			if (isShellEscapable(next)) current += segment[++i];
			else current += ch;
		} else {
			started = true;
			current += ch;
		}
	}
	push();
	return words;
}

/** The words of one segment, with quotes stripped: `-c 'a b'` is two words. */
export function wordsOf(segment: string): string[] {
	return tokenizeShell(segment).map((word) => word.text);
}

/** The command with every heredoc body removed, so a document's text is never read as a command. */
export function stripHeredocs(command: string): string {
	const lines = command.split("\n");
	const kept: string[] = [];
	for (let index = 0; index < lines.length; index += 1) {
		kept.push(lines[index]);
		const marker = /<<-?\s*['"]?([A-Za-z_][A-Za-z0-9_]*)['"]?/.exec(lines[index])?.[1];
		if (marker === undefined) continue;
		let at = index + 1;
		while (at < lines.length && lines[at].trim() !== marker) at += 1;
		index = at;
	}
	return kept.join("\n");
}

/**
 * The command name without its path or its Windows executable suffix.
 *
 * `/usr/bin/python3` is `python3`, and so is `C:\Python\python.exe`: the name is what the tables
 * below are keyed on, and Windows spells the same program with a drive letter and a suffix. Both
 * separators are accepted on every platform — a POSIX name containing `\` is priced into this, and
 * it is worth it, because the alternative is a gate that a `.exe` walks around.
 */
export function bare(word: string): string {
	const name = word.split(/[\\/]/).pop() ?? word;
	return name.toLowerCase().replace(/\.(?:exe|com)$/, "");
}

/** The index just after the first shell word, quote-aware. */
function firstWordEnd(text: string): number {
	let quoted: string | undefined;
	for (let index = 0; index < text.length; index += 1) {
		const char = text[index];
		if (quoted !== undefined) {
			if (char === quoted) quoted = undefined;
			continue;
		}
		if (char === "'" || char === '"') {
			quoted = char;
			continue;
		}
		if (/\s/.test(char ?? "")) return index;
	}
	return text.length;
}

/** A leading assignment, control keyword, group or subshell is syntax, not the command. */
export function normalizeShellSegment(text: string): string {
	let current = text.trim();
	let opened = 0;
	while (current !== "") {
		let changed = false;
		while (current.startsWith("(")) {
			current = current.slice(1).trimStart();
			opened += 1;
			changed = true;
		}
		if (current.startsWith("{")) {
			current = current.slice(1).trimStart();
			changed = true;
		}
		if (current.startsWith("!") && /\s/.test(current[1] ?? "")) {
			current = current.slice(1).trimStart();
			changed = true;
		}
		const keyword = /^(?:if|then|else|elif|while|until|do|for)\s+/.exec(current);
		if (keyword !== null) {
			current = current.slice(keyword[0].length);
			changed = true;
		}
		if (isAssignment(current)) {
			const end = firstWordEnd(current);
			if (end > 0) {
				current = current.slice(end).trimStart();
				changed = true;
			}
		}
		if (!changed) break;
	}
	if (opened > 0 && current.endsWith(")")) current = current.slice(0, -1).trimEnd();
	return current;
}

/** The closing backtick after `start`, or undefined when the quote is unterminated. */
function backtickEnd(text: string, start: number): number | undefined {
	for (let index = start; index < text.length; index += 1) {
		if (text[index] === "\\") {
			index += 1;
			continue;
		}
		if (text[index] === "`") return index;
	}
	return undefined;
}

/** The closing parenthesis for a substitution opened at `open`, quote-aware. */
function parenEnd(text: string, open: number): number | undefined {
	let quote: "'" | '"' | undefined;
	let depth = 1;
	for (let index = open + 1; index < text.length; index += 1) {
		const char = text[index];
		if (quote === "'") {
			if (char === "'") quote = undefined;
			continue;
		}
		if (char === "\\") {
			index += 1;
			continue;
		}
		if (quote === '"' && char === '"') {
			quote = undefined;
			continue;
		}
		if (quote === undefined && (char === "'" || char === '"')) {
			quote = char;
			continue;
		}
		if (quote !== undefined) continue;
		if (char === "(") depth += 1;
		if (char === ")") {
			depth -= 1;
			if (depth === 0) return index;
		}
	}
	return undefined;
}

/** Command-substitution bodies in a segment, quote-aware so quoted text stays text. */
export function nestedShellBodies(text: string): string[] {
	const bodies: string[] = [];
	let quote: "'" | '"' | undefined;
	let index = 0;
	while (index < text.length) {
		const char = text[index];
		if (quote === "'") {
			if (char === "'") quote = undefined;
			index += 1;
			continue;
		}
		if (char === "\\") {
			index += 2;
			continue;
		}
		if (quote === '"' && char === '"') {
			quote = undefined;
			index += 1;
			continue;
		}
		if (quote === undefined && (char === "'" || char === '"')) {
			quote = char;
			index += 1;
			continue;
		}
		if (char === "`") {
			const closed = backtickEnd(text, index + 1);
			if (closed !== undefined) {
				bodies.push(text.slice(index + 1, closed));
				index = closed + 1;
				continue;
			}
			index += 1;
			continue;
		}
		if ((char === "$" || char === "<" || char === ">") && text[index + 1] === "(") {
			const closed = parenEnd(text, index + 1);
			if (closed !== undefined) {
				bodies.push(text.slice(index + 2, closed));
				index = closed + 1;
				continue;
			}
			index += 2;
			continue;
		}
		index += 1;
	}
	return bodies;
}

/** Read a shell word starting at `start`, skipping leading blanks, unquoting the result. */
export function readShellWord(text: string, start: number): { raw: string; end: number } {
	let i = start;
	while (i < text.length && (text[i] === " " || text[i] === "\t")) i++;
	let raw = "";
	let quote: string | null = null;
	while (i < text.length) {
		const ch = text[i];
		if (quote) {
			if (ch === "\\" && quote === '"' && i + 1 < text.length) {
				const next = text[i + 1];
				if (isShellEscapable(next)) {
					raw += next;
					i += 2;
				} else {
					raw += ch;
					i += 1;
				}
				continue;
			}
			if (ch === quote) {
				quote = null;
				i++;
				continue;
			}
			raw += ch;
			i++;
			continue;
		}
		if (ch === "'" || ch === '"') {
			quote = ch;
			i++;
			continue;
		}
		if (ch === "\\" && i + 1 < text.length) {
			const next = text[i + 1];
			if (isShellEscapable(next)) {
				raw += next;
				i += 2;
			} else {
				raw += ch;
				i += 1;
			}
			continue;
		}
		if (ch === " " || ch === "\t") break;
		raw += ch;
		i++;
	}
	return { raw, end: i };
}

/**
 * File redirection targets in one shell segment. File-descriptor duplications (`2>&1`), heredocs
 * (`<<EOF`), and here-strings (`<<<x`) are skipped because their operand is not a path.
 */
export function redirectionTargets(segment: string): Redirect[] {
	const redirects: Redirect[] = [];
	let quote: string | null = null;
	for (let i = 0; i < segment.length; i++) {
		const ch = segment[i];
		if (quote) {
			if (ch === "\\" && quote === '"' && i + 1 < segment.length) {
				i++;
				continue;
			}
			if (ch === quote) quote = null;
			continue;
		}
		if (ch === "'" || ch === '"') {
			quote = ch;
			continue;
		}
		if (ch === "\\") {
			i++;
			continue;
		}
		if (ch !== ">" && ch !== "<") continue;

		const two = segment.slice(i, i + 2);
		const three = segment.slice(i, i + 3);
		if (three === "<<<") {
			i += 2;
			continue;
		}
		if (two === "<<") {
			i += 1;
			continue;
		}
		if (two === ">&" || two === "<&") {
			const operand = readShellWord(segment, i + 2);
			if (operand.raw === "" || /^\d+$/.test(operand.raw) || operand.raw === "-") {
				i += 1;
				continue;
			}
			redirects.push({ target: operand.raw, write: ch === ">" });
			i = operand.end - 1;
			continue;
		}
		const write = ch === ">" || two === "<>";
		if (two === ">>" || two === ">|") i += 1;
		const word = readShellWord(segment, i + 1);
		if (word.raw) redirects.push({ target: word.raw, write });
		i = word.end - 1;
	}
	return redirects;
}

/** Shells that execute another command through a `-c` argument. */
export const SHELL_INTERPRETERS = new Set(["sh", "bash", "zsh", "dash", "ksh", "fish"]);

/** Commands that wrap another command, so a following assignment is still a prefix. */
export const SHELL_WRAPPERS = new Set([
	"env",
	"time",
	"sudo",
	"doas",
	"nice",
	"nohup",
	"command",
	"builtin",
	"exec",
	"stdbuf",
	"caffeinate",
]);

/** Wrapper flags that take the next word with them: `sudo -u root node -e …` names `node`. */
const ARG_FLAGS = new Set([
	"-u",
	"--user",
	"-g",
	"--group",
	"-n",
	"--adjustment",
	"-C",
	"--chdir",
	"-p",
	"--prompt",
	"-r",
	"--role",
	"-t",
	"--type",
]);

/** Flags that take the next word, per special wrapper. */
const TIMEOUT_VALUE_FLAGS = new Set(["-k", "--kill-after", "-s", "--signal"]);
const XARGS_VALUE_FLAGS = new Set(["-I", "-n", "-P", "-d", "-L", "-s", "-E", "-a", "-e"]);
const SSH_VALUE_FLAGS = new Set([
	"-p",
	"-i",
	"-l",
	"-o",
	"-F",
	"-J",
	"-L",
	"-R",
	"-D",
	"-W",
	"-b",
	"-c",
	"-m",
	"-O",
	"-Q",
	"-S",
	"-w",
	"-e",
]);

/** The first word after a wrapper's leading options. */
function skipOptions(words: readonly string[], start: number, valueFlags: ReadonlySet<string>): number {
	let index = start;
	while (index < words.length && (words[index] ?? "").startsWith("-")) {
		index += valueFlags.has(words[index] ?? "") ? 2 : 1;
	}
	return index;
}

/** The words from `start` joined back into a command, or undefined when nothing is left. */
function joinFrom(words: readonly string[], start: number): string | undefined {
	if (start >= words.length) return undefined;
	const body = words.slice(start).join(" ");
	return body.trim() === "" ? undefined : body;
}

/** What `sh -c` was handed: everything after the flag, including a bundled `-lc`/`-ec`. */
function shellBody(rest: readonly string[]): string {
	const at = rest.findIndex((word) => word === "-c" || /^-[A-Za-z]*c[A-Za-z]*$/.test(word));
	return at < 0 ? "" : rest.slice(at + 1).join(" ");
}

/** The body of `timeout`, `xargs` or `ssh`, after its own flags and fixed positional words. */
function specialWrapper(words: readonly string[]): string | undefined {
	const name = bare(words[0] ?? "");
	if (name === "timeout") {
		const afterOptions = skipOptions(words, 1, TIMEOUT_VALUE_FLAGS);
		return joinFrom(words, afterOptions + 1);
	}
	if (name === "xargs") return joinFrom(words, skipOptions(words, 1, XARGS_VALUE_FLAGS));
	if (name === "ssh") {
		const host = skipOptions(words, 1, SSH_VALUE_FLAGS);
		return joinFrom(words, host + 1);
	}
	return undefined;
}

/**
 * The command a wrapper is hiding, when one is: `env A=1 python3 -c …`, `sudo -u x node -e …`,
 * `sh -c '…'`, `eval "…"`, `timeout 5 …`, `xargs …`, `ssh host …`. A wrapper that hides
 * nothing is a command like any other.
 */
export function unwrapShellCommand(text: string): string | undefined {
	const words = wordsOf(text);
	const first = words[0];
	if (first === undefined) return undefined;
	const special = specialWrapper(words);
	if (special !== undefined) return special;
	let index = 0;
	while (index < words.length) {
		if (!SHELL_WRAPPERS.has(bare(words[index] ?? ""))) break;
		index += 1;
		// The wrapper's own flags and assignments: `sudo -u root`, `env A=1`, `nice -n 5`.
		while (index < words.length) {
			const word = words[index] ?? "";
			if (word.startsWith("-")) {
				index += ARG_FLAGS.has(word) ? 2 : 1;
				continue;
			}
			if (word.includes("=")) {
				index += 1;
				continue;
			}
			break;
		}
	}
	const inner = words.slice(index);
	const head = inner[0];
	if (head === undefined) return undefined;
	const name = bare(head);
	const rest = inner.slice(1);
	const opens = index > 0 || SHELL_INTERPRETERS.has(name) || name === "eval";
	if (!opens) return undefined;
	const body =
		name === "eval" ? rest.join(" ") : SHELL_INTERPRETERS.has(name) ? shellBody(rest) : [head, ...rest].join(" ");
	return body.trim() === "" ? undefined : body;
}
