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
function isShellEscapable(next: string): boolean {
	return SHELL_ESCAPABLE.test(next);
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

type ShellQuote = "'" | '"';

type ShellEvent =
	| {
			readonly kind: "char";
			readonly value: string;
			readonly raw: string;
			readonly at: number;
			readonly end: number;
			readonly quote: ShellQuote | null;
			readonly escaped: boolean;
	  }
	| {
			readonly kind: "delim";
			readonly quote: ShellQuote;
			readonly opening: boolean;
			readonly raw: string;
			readonly at: number;
			readonly end: number;
	  };

type ShellVisitor = (event: ShellEvent) => "stop" | undefined;

/**
 * The one lexical walk over a shell string: quotes, backslash escapes and positions, read the same
 * way by every grammar helper below. A helper supplies only what it does with a character; it never
 * re-derives quote or escape state.
 *
 * Returns the index where the visitor stopped, or the end of the text. With `quotes: false` the walk
 * treats quote characters as text, for a context (backticks) whose own grammar owns them.
 */
function walkShell(text: string, visit: ShellVisitor, start = 0, quotes = true): number {
	let quote: ShellQuote | null = null;
	let i = start;
	while (i < text.length) {
		const ch = text[i] ?? "";
		const at = i;
		if (quotes && quote === "'") {
			if (ch === "'") {
				if (visit({ kind: "delim", quote, opening: false, raw: ch, at, end: at + 1 }) === "stop") return at;
				quote = null;
				i += 1;
				continue;
			}
			if (visit({ kind: "char", value: ch, raw: ch, at, end: at + 1, quote, escaped: false }) === "stop") return at;
			i += 1;
			continue;
		}
		if (quotes && quote === '"') {
			if (ch === '"') {
				if (visit({ kind: "delim", quote, opening: false, raw: ch, at, end: at + 1 }) === "stop") return at;
				quote = null;
				i += 1;
				continue;
			}
			if (ch === "\\" && i + 1 < text.length && isShellEscapable(text[i + 1] ?? "")) {
				const next = text[i + 1] ?? "";
				if (
					visit({ kind: "char", value: next, raw: text.slice(i, i + 2), at, end: at + 2, quote, escaped: true }) ===
					"stop"
				)
					return at;
				i += 2;
				continue;
			}
			if (visit({ kind: "char", value: ch, raw: ch, at, end: at + 1, quote, escaped: false }) === "stop") return at;
			i += 1;
			continue;
		}
		if (quotes && (ch === "'" || ch === '"')) {
			if (visit({ kind: "delim", quote: ch, opening: true, raw: ch, at, end: at + 1 }) === "stop") return at;
			quote = ch;
			i += 1;
			continue;
		}
		if (ch === "\\" && i + 1 < text.length && isShellEscapable(text[i + 1] ?? "")) {
			const next = text[i + 1] ?? "";
			if (
				visit({ kind: "char", value: next, raw: text.slice(i, i + 2), at, end: at + 2, quote: null, escaped: true }) ===
				"stop"
			)
				return at;
			i += 2;
			continue;
		}
		if (visit({ kind: "char", value: ch, raw: ch, at, end: at + 1, quote: null, escaped: false }) === "stop") return at;
		i += 1;
	}
	return text.length;
}

/**
 * Split a command on unquoted `;`, `&`, `|`, and newlines, preserving quotes and escapes.
 *
 * `after` is the operator that closed the segment, so a caller can tell a pipe from a sequence.
 */
export function splitShellSegments(command: string): ShellSegment[] {
	const segments: ShellSegment[] = [];
	let current = "";
	const push = (operator: string) => {
		const text = current.trim();
		if (text !== "") segments.push({ text, after: operator });
		current = "";
	};
	let skipUntil = 0;
	walkShell(command, (event) => {
		if (event.at < skipUntil) return;
		if (event.kind === "delim") {
			current += event.raw;
			return;
		}
		if (event.quote !== null || event.escaped) {
			current += event.raw;
			return;
		}
		const ch = event.value;
		const prev = command[event.at - 1];
		const next = command[event.at + 1];
		if ((ch === "&" && next === "&") || (ch === "|" && next === "|")) {
			const pair = `${ch}${ch}`;
			push(pair);
			skipUntil = event.at + 2;
			return;
		}
		if (ch === "|") {
			push("|");
			if (next === "&") skipUntil = event.at + 2;
			return;
		}
		if (ch === ";" || ch === "\n") {
			push(ch);
			return;
		}
		if (ch === "&") {
			// `2>&1` and `&> f` name a stream, not a second command.
			if (prev === ">" || prev === "<" || next === ">") current += ch;
			else push("&");
			return;
		}
		current += event.raw;
	});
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
	const push = () => {
		if (started) words.push({ text: current, leadingQuoted });
		current = "";
		leadingQuoted = false;
		started = false;
	};
	walkShell(segment, (event) => {
		if (event.kind === "delim") {
			if (event.opening && !started) {
				started = true;
				leadingQuoted = true;
			}
			return;
		}
		if (event.quote === null && !event.escaped && (event.value === " " || event.value === "\t")) {
			push();
			return;
		}
		started = true;
		current += event.value;
	});
	push();
	return words;
}

/** The words of one segment, with quotes stripped: `-c 'a b'` is two words. */
export function wordsOf(segment: string): string[] {
	return tokenizeShell(segment).map((word) => word.text);
}

/** One heredoc operator on a command line; its delimiter and whether any quoting suppressed expansion. */
interface HeredocSpec {
	readonly delimiter: string;
	readonly quoted: boolean;
	readonly stripTabs: boolean;
}

/** The delimiter word after a `<<` / `<<-`, with quotes removed and whether any was quoted. */
function heredocDelimiterAt(
	line: string,
	start: number,
): { delimiter: string; quoted: boolean; end: number } | undefined {
	let index = start;
	let delimiter = "";
	let quoted = false;
	let any = false;
	let quote: "'" | '"' | null = null;
	while (index < line.length) {
		const ch = line[index] ?? "";
		if (quote === "'") {
			if (ch === "'") quote = null;
			else delimiter += ch;
			if (ch !== "'") any = true;
			index += 1;
			continue;
		}
		if (quote === '"') {
			if (ch === '"') {
				quote = null;
				index += 1;
				continue;
			}
			if (ch === "\\" && index + 1 < line.length && /[$`"\\\n]/.test(line[index + 1] ?? "")) {
				delimiter += line[index + 1] ?? "";
				index += 2;
				any = true;
				continue;
			}
			delimiter += ch;
			any = true;
			index += 1;
			continue;
		}
		if (ch === " " || ch === "\t" || ch === "\n" || /[;|&<>()]/.test(ch)) break;
		if (ch === "\\") {
			quoted = true;
			any = true;
			if (index + 1 < line.length) {
				delimiter += line[index + 1] ?? "";
				index += 2;
			} else index += 1;
			continue;
		}
		if (ch === "'" || ch === '"') {
			quoted = true;
			any = true;
			quote = ch;
			index += 1;
			continue;
		}
		delimiter += ch;
		any = true;
		index += 1;
	}
	if (!any || delimiter === "") return undefined;
	return { delimiter, quoted, end: index };
}

/** The heredoc operators on one line, ignoring quoted text and comments. */
function heredocSpecs(line: string): HeredocSpec[] {
	const specs: HeredocSpec[] = [];
	let quote: "'" | '"' | null = null;
	let index = 0;
	while (index < line.length) {
		const ch = line[index] ?? "";
		if (quote === "'") {
			if (ch === "'") quote = null;
			index += 1;
			continue;
		}
		if (quote === '"') {
			if (ch === '"') quote = null;
			else if (ch === "\\") index += 1;
			index += 1;
			continue;
		}
		if (ch === "\\") {
			index += 2;
			continue;
		}
		if (ch === "'" || ch === '"') {
			quote = ch;
			index += 1;
			continue;
		}
		if (ch === "#" && (index === 0 || /[\s;|&(]/.test(line[index - 1] ?? ""))) break;
		if (ch === "<" && line[index + 1] === "<") {
			if (line[index + 2] === "<") {
				index += 3;
				continue;
			}
			let at = index + 2;
			let stripTabs = false;
			if (line[at] === "-") {
				stripTabs = true;
				at += 1;
			}
			while (at < line.length && (line[at] === " " || line[at] === "\t")) at += 1;
			const parsed = heredocDelimiterAt(line, at);
			if (parsed !== undefined) {
				specs.push({ delimiter: parsed.delimiter, quoted: parsed.quoted, stripTabs });
				index = parsed.end;
				continue;
			}
			index += 2;
			continue;
		}
		index += 1;
	}
	return specs;
}

/** The command with every heredoc body removed, so a document's text is never read as a command. */
export function stripHeredocs(command: string): string {
	const lines = command.split("\n");
	const kept: string[] = [];
	for (let index = 0; index < lines.length; index += 1) {
		const line = lines[index] ?? "";
		kept.push(line);
		const specs = heredocSpecs(line);
		if (specs.length === 0) continue;
		let next = index + 1;
		for (const spec of specs) {
			const body: string[] = [];
			while (next < lines.length) {
				const candidate = lines[next] ?? "";
				const compared = spec.stripTabs ? candidate.replace(/^\t+/, "") : candidate;
				if (compared === spec.delimiter) {
					next += 1;
					break;
				}
				body.push(candidate);
				next += 1;
			}
			// An unquoted heredoc still expands command substitutions inside its body; keep their
			// bodies for the walker instead of losing the command they run.
			if (!spec.quoted) kept.push(...nestedShellBodies(body.join("\n"), { quotes: false }));
		}
		index = next - 1;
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

/** The closing backtick after `start`, or undefined when the quote is unterminated. */
function backtickEnd(text: string, start: number): number | undefined {
	let closed: number | undefined;
	walkShell(
		text,
		(event) => {
			if (event.kind === "char" && event.value === "`" && !event.escaped) {
				closed = event.at;
				return "stop";
			}
			return undefined;
		},
		start,
		false,
	);
	return closed;
}

/** The closing parenthesis for a substitution opened at `open`, quote-aware. */
function parenEnd(text: string, open: number): number | undefined {
	let depth = 1;
	let closed: number | undefined;
	walkShell(
		text,
		(event) => {
			if (event.kind === "char" && event.quote === null && !event.escaped) {
				if (event.value === "(") depth += 1;
				if (event.value === ")") {
					depth -= 1;
					if (depth === 0) {
						closed = event.at;
						return "stop";
					}
				}
			}
			return undefined;
		},
		open + 1,
	);
	return closed;
}

/** Command-substitution bodies in a segment, quote-aware so quoted text stays text. */
function nestedShellBodies(text: string, options: { quotes?: boolean } = {}): string[] {
	const bodies: string[] = [];
	let skipUntil = 0;
	walkShell(
		text,
		(event) => {
			if (event.at < skipUntil || event.kind === "delim" || event.quote === "'" || event.escaped) return;
			const char = event.value;
			if (char === "`") {
				const closed = backtickEnd(text, event.at + 1);
				if (closed !== undefined) {
					bodies.push(text.slice(event.at + 1, closed));
					skipUntil = closed + 1;
				}
				return;
			}
			if ((char === "$" || char === "<" || char === ">") && text[event.end] === "(") {
				const closed = parenEnd(text, event.end);
				if (closed !== undefined) {
					bodies.push(text.slice(event.end + 1, closed));
					skipUntil = closed + 1;
				}
			}
		},
		0,
		options.quotes ?? true,
	);
	return bodies;
}

/** Read a shell word starting at `start`, skipping leading blanks, unquoting the result. */
function readShellWord(text: string, start: number): { raw: string; end: number } {
	let i = start;
	while (i < text.length && (text[i] === " " || text[i] === "\t")) i++;
	let raw = "";
	const end = walkShell(
		text,
		(event) => {
			if (event.kind === "delim") return;
			if (event.quote === null && !event.escaped && (event.value === " " || event.value === "\t")) return "stop";
			raw += event.value;
			return undefined;
		},
		i,
	);
	return { raw, end };
}

/**
 * File redirection targets in one shell segment. File-descriptor duplications (`2>&1`), heredocs
 * (`<<EOF`), and here-strings (`<<<x`) are skipped because their operand is not a path.
 */
export function redirectionTargets(segment: string): Redirect[] {
	const redirects: Redirect[] = [];
	let skipUntil = 0;
	walkShell(segment, (event) => {
		if (event.at < skipUntil || event.kind === "delim") return;
		if (event.quote !== null || event.escaped || (event.value !== ">" && event.value !== "<")) return;
		const ch = event.value;
		const two = segment.slice(event.at, event.at + 2);
		const three = segment.slice(event.at, event.at + 3);
		if (three === "<<<") {
			skipUntil = event.at + 3;
			return;
		}
		if (two === "<<") {
			skipUntil = event.at + 2;
			return;
		}
		if (two === ">&" || two === "<&") {
			const operand = readShellWord(segment, event.at + 2);
			if (operand.raw === "" || /^\d+$/.test(operand.raw) || operand.raw === "-") {
				skipUntil = event.at + 2;
				return;
			}
			redirects.push({ target: operand.raw, write: ch === ">" });
			skipUntil = operand.end;
			return;
		}
		const write = ch === ">" || two === "<>";
		const operandStart = two === ">>" || two === ">|" ? event.at + 2 : event.at + 1;
		const word = readShellWord(segment, operandStart);
		if (word.raw) redirects.push({ target: word.raw, write });
		skipUntil = word.end;
	});
	return redirects;
}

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

/** Words a shell uses to introduce a command inside a segment, not the command itself. */
const CONTROL_KEYWORDS: ReadonlySet<string> = new Set(["if", "then", "else", "elif", "while", "until", "do", "for"]);

/** Wrapper flags that take the next word with them: `sudo -u root node -e …`. */
const WRAPPER_VALUE_FLAGS: ReadonlySet<string> = new Set([
	"-u",
	"--user",
	"-g",
	"--group",
	"-C",
	"--chdir",
	"-n",
	"--adjustment",
	"-p",
	"--prompt",
]);

/** Shell interpreters that execute a `-c` body. */
export const SHELL_INTERPRETERS: ReadonlySet<string> = new Set(["sh", "bash", "zsh", "dash", "ksh", "fish"]);

/**
 * The words of one shell segment after syntax is stripped: leading assignments, control keywords and
 * grouping are syntax rather than the command.
 */
export function commandWords(segment: string): string[] {
	const words = wordsOf(segment);
	let index = 0;
	while (index < words.length) {
		let word = words[index] ?? "";
		while (word.startsWith("(")) word = word.slice(1);
		if (
			word === "" ||
			isAssignment(word) ||
			CONTROL_KEYWORDS.has(word) ||
			word === "{" ||
			word === "}" ||
			word === "!"
		) {
			index += 1;
			continue;
		}
		words[index] = word;
		break;
	}
	let kept = words.slice(index);
	if (kept.length === 0) return kept;
	let last = kept[kept.length - 1] ?? "";
	while (last.endsWith(")") || last.endsWith("}")) last = last.slice(0, -1);
	if (last === "") kept = kept.slice(0, -1);
	else kept[kept.length - 1] = last;
	return kept;
}

/** The body after a shell interpreter's `-c` or bundled `-lc` flag. */
function shellBody(words: readonly string[]): string {
	const at = words.findIndex((word) => word === "-c" || /^-[A-Za-z]*c[A-Za-z]*$/.test(word));
	return at < 0 ? "" : words.slice(at + 1).join(" ");
}

/**
 * The command a wrapper or shell body hides, when one is: `env A=1 python -c …`, `sudo -u x node -e …`,
 * `sh -c '…'`, `eval "…"`. A segment that starts with a plain command returns undefined.
 */
export function unwrapShellCommand(segment: string): string | undefined {
	const words = commandWords(segment);
	const head = words[0];
	if (head === undefined) return undefined;
	const program = bare(head);
	const body =
		program === "eval"
			? words.slice(1).join(" ")
			: SHELL_INTERPRETERS.has(program)
				? shellBody(words.slice(1))
				: undefined;
	if (body !== undefined) return body.trim() === "" ? undefined : body;
	let index = 0;
	while (index < words.length && SHELL_WRAPPERS.has(bare(words[index] ?? ""))) {
		index += 1;
		while (index < words.length) {
			const word = words[index] ?? "";
			if (word.startsWith("-")) {
				index += WRAPPER_VALUE_FLAGS.has(word) ? 2 : 1;
				continue;
			}
			if (isAssignment(word)) {
				index += 1;
				continue;
			}
			break;
		}
	}
	if (index === 0) return undefined;
	const inner = words.slice(index).join(" ");
	return inner.trim() === "" ? undefined : inner;
}
