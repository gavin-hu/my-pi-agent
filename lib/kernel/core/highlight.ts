/**
 * First-party, escape-first syntax highlighting for the browse code view.
 *
 * A deliberately small tokenizer for the file types that dominate a repository
 * (JavaScript/TypeScript, JSON, CSS, HTML/XML, shell, Python, Java, YAML, and
 * SQL). It has no
 * dependency and no third-party asset: every literal is escaped with
 * `escapeHtml` as it is emitted, so a highlighted line is exactly as safe as
 * the plain one it replaces. Only a token class name ever reaches the markup.
 *
 * `highlightLines` walks a whole file, so the tokenizers can carry state across
 * lines (block comments, template literals, open HTML tags) without the caller
 * tracking anything. Unknown file types return `undefined` from
 * `detectLanguage` and are rendered plain.
 */

import { escapeHtml } from "./escape.ts";
import { JAVA_KEYWORDS, JAVA_LITERALS, JS_KEYWORDS, JS_LITERALS, NO_KEYWORDS, scanCLike } from "./highlight/clike.ts";
import { scanCss } from "./highlight/css.ts";
import { scanHtml } from "./highlight/html.ts";
import type { HighlightLanguage } from "./highlight/languages.ts";
import { createState, span, type ScanState, type TokenClass } from "./highlight/markup.ts";
import {
	createBudget,
	findQuote,
	isDigit,
	isIdentPart,
	isIdentStart,
	nextNonSpace,
	readNumber,
	type ScanBudget,
	spendStep,
} from "./highlight-scan.ts";

/** Which language a file or a fence asks for: `./highlight/languages.ts`. */
export { detectLanguage, fenceLanguage } from "./highlight/languages.ts";
export type { HighlightLanguage };

/** The token classes a scan emits: `./highlight/markup.ts`. */
export type { TokenClass };


const SHELL_KEYWORDS = new Set([
	"if",
	"then",
	"else",
	"elif",
	"fi",
	"for",
	"while",
	"until",
	"do",
	"done",
	"case",
	"esac",
	"in",
	"function",
	"return",
	"local",
	"export",
	"readonly",
	"exit",
	"break",
	"continue",
	"select",
	"time",
]);

/** Shell (`sh`, `bash`, `zsh`). Quotes are per-line; heredocs are not parsed. */
function scanShell(line: string, budget: ScanBudget): string {
	let out = "";
	let i = 0;
	while (i < line.length && spendStep(budget)) {
		const ch = line[i];
		if (ch === "#") return out + span("comment", line.slice(i));
		if (ch === "'") {
			const end = line.indexOf("'", i + 1);
			if (end === -1) return out + span("string", line.slice(i));
			out += span("string", line.slice(i, end + 1));
			i = end + 1;
			continue;
		}
		if (ch === '"' || ch === "`") {
			const end = findQuote(line, i + 1, ch);
			if (end === -1) return out + span("string", line.slice(i));
			out += span("string", line.slice(i, end + 1));
			i = end + 1;
			continue;
		}
		if (ch === "$") {
			if (line[i + 1] === "{") {
				const close = line.indexOf("}", i + 2);
				const end = close === -1 ? line.length : close + 1;
				out += span("var", line.slice(i, end));
				i = end;
				continue;
			}
			let j = i + 1;
			while (j < line.length && isIdentPart(line[j])) j++;
			if (j > i + 1) {
				out += span("var", line.slice(i, j));
				i = j;
				continue;
			}
		}
		if (isDigit(ch)) {
			const start = i;
			i = readNumber(line, i);
			out += span("number", line.slice(start, i));
			continue;
		}
		if (isIdentStart(ch)) {
			const start = i;
			i++;
			while (i < line.length && isIdentPart(line[i])) i++;
			const word = line.slice(start, i);
			out += SHELL_KEYWORDS.has(word) ? span("keyword", word) : escapeHtml(word);
			continue;
		}
		out += escapeHtml(ch);
		i++;
	}
	return out;
}

const PYTHON_KEYWORDS = new Set([
	"and",
	"as",
	"assert",
	"async",
	"await",
	"break",
	"class",
	"continue",
	"def",
	"del",
	"elif",
	"else",
	"except",
	"finally",
	"for",
	"from",
	"global",
	"if",
	"import",
	"in",
	"is",
	"lambda",
	"match",
	"nonlocal",
	"not",
	"or",
	"pass",
	"raise",
	"return",
	"try",
	"while",
	"with",
	"yield",
]);

const PYTHON_LITERALS = new Set(["True", "False", "None"]);

/** Python. Triple-quoted strings carry across lines. */
function scanPython(line: string, state: ScanState): string {
	let out = "";
	let i = 0;
	while (i < line.length && spendStep(state.budget)) {
		if (state.tripleQuote.length > 0) {
			const end = line.indexOf(state.tripleQuote, i);
			if (end === -1) return out + span("string", line.slice(i));
			out += span("string", line.slice(i, end + 3));
			state.tripleQuote = "";
			i = end + 3;
			continue;
		}
		const ch = line[i];
		const next = line[i + 1];
		if (ch === "#") return out + span("comment", line.slice(i));
		if (ch === '"' || ch === "'") {
			const triple = ch.repeat(3);
			if (line.startsWith(triple, i)) {
				const end = line.indexOf(triple, i + 3);
				if (end === -1) {
					state.tripleQuote = triple;
					return out + span("string", line.slice(i));
				}
				out += span("string", line.slice(i, end + 3));
				i = end + 3;
				continue;
			}
			const end = findQuote(line, i + 1, ch);
			if (end === -1) return out + span("string", line.slice(i));
			out += span("string", line.slice(i, end + 1));
			i = end + 1;
			continue;
		}
		if (ch === "@") {
			const start = i + 1;
			let j = start;
			while (j < line.length && isIdentPart(line[j])) j++;
			if (j > start) {
				out += span("keyword", line.slice(i, j));
				i = j;
				continue;
			}
		}
		if (isDigit(ch) || (ch === "." && isDigit(next))) {
			const start = i;
			i = readNumber(line, i);
			out += span("number", line.slice(start, i));
			continue;
		}
		if (isIdentStart(ch)) {
			const start = i;
			i++;
			while (i < line.length && isIdentPart(line[i])) i++;
			const word = line.slice(start, i);
			if (PYTHON_LITERALS.has(word)) out += span("literal", word);
			else if (PYTHON_KEYWORDS.has(word)) out += span("keyword", word);
			else out += escapeHtml(word);
			continue;
		}
		out += escapeHtml(ch);
		i++;
	}
	return out;
}

const YAML_LITERALS = new Set(["true", "false", "null", "yes", "no", "on", "off"]);

/** YAML. A key before `:` is a property; block scalars are not carried. */
function scanYaml(line: string, budget: ScanBudget): string {
	let out = "";
	let i = 0;
	let head = true;
	while (i < line.length && spendStep(budget)) {
		const ch = line[i];
		if (ch === " " || ch === "\t") {
			out += ch;
			i++;
			continue;
		}
		if (ch === "#") return out + span("comment", line.slice(i));
		if (line.startsWith("---", i) || line.startsWith("...", i)) {
			out += span("keyword", line.slice(i, i + 3));
			i += 3;
			head = false;
			continue;
		}
		if (head && ch === "-" && (line[i + 1] === " " || line[i + 1] === undefined)) {
			out += "-";
			i++;
			continue;
		}
		if (ch === '"' || ch === "'") {
			const end = findQuote(line, i + 1, ch);
			if (end === -1) return out + span("string", line.slice(i));
			out += span("string", line.slice(i, end + 1));
			i = end + 1;
			head = false;
			continue;
		}
		if (ch === "|" || ch === ">") {
			let j = i + 1;
			while (j < line.length && (line[j] === "+" || line[j] === "-" || isDigit(line[j]))) j++;
			out += span("keyword", line.slice(i, j));
			i = j;
			head = false;
			continue;
		}
		if (ch === "~") {
			out += span("literal", ch);
			i++;
			head = false;
			continue;
		}
		if (isDigit(ch) || ((ch === "-" || ch === "+") && isDigit(line[i + 1]))) {
			const start = i;
			i = readNumber(line, i);
			out += span("number", line.slice(start, i));
			head = false;
			continue;
		}
		if (isIdentStart(ch)) {
			const start = i;
			i++;
			while (i < line.length && (isIdentPart(line[i]) || line[i] === "." || line[i] === "-")) i++;
			const word = line.slice(start, i);
			if (head && nextNonSpace(line, i) === ":") out += span("prop", word);
			else if (YAML_LITERALS.has(word)) out += span("literal", word);
			else out += escapeHtml(word);
			head = false;
			continue;
		}
		out += escapeHtml(ch);
		i++;
	}
	return out;
}

const SQL_KEYWORDS = new Set([
	"ALL",
	"ALTER",
	"AND",
	"AS",
	"ASC",
	"BEGIN",
	"BETWEEN",
	"BY",
	"CASE",
	"CAST",
	"COMMIT",
	"CONSTRAINT",
	"CREATE",
	"CROSS",
	"DEFAULT",
	"DELETE",
	"DESC",
	"DISTINCT",
	"DROP",
	"ELSE",
	"END",
	"EXISTS",
	"FOREIGN",
	"FROM",
	"FULL",
	"GROUP",
	"HAVING",
	"IN",
	"INDEX",
	"INNER",
	"INSERT",
	"INTO",
	"IS",
	"JOIN",
	"KEY",
	"LEFT",
	"LIKE",
	"LIMIT",
	"NOT",
	"OFFSET",
	"ON",
	"OR",
	"ORDER",
	"OUTER",
	"PRIMARY",
	"REFERENCES",
	"RETURNING",
	"RIGHT",
	"ROLLBACK",
	"SELECT",
	"SET",
	"TABLE",
	"THEN",
	"TRANSACTION",
	"UNION",
	"UNIQUE",
	"UPDATE",
	"USING",
	"VALUES",
	"VIEW",
	"WHEN",
	"WHERE",
	"WITH",
]);

const SQL_LITERALS = new Set(["TRUE", "FALSE", "NULL"]);

/** SQL. Keywords are case-insensitive; `--` and block comments are supported. */
function scanSql(line: string, state: ScanState): string {
	let out = "";
	let i = 0;
	while (i < line.length && spendStep(state.budget)) {
		if (state.comment) {
			const end = line.indexOf("*/", i);
			if (end === -1) return out + span("comment", line.slice(i));
			out += span("comment", line.slice(i, end + 2));
			state.comment = false;
			i = end + 2;
			continue;
		}
		const ch = line[i];
		const next = line[i + 1];
		if (ch === "-" && next === "-") return out + span("comment", line.slice(i));
		if (ch === "/" && next === "*") {
			const end = line.indexOf("*/", i + 2);
			if (end === -1) {
				state.comment = true;
				return out + span("comment", line.slice(i));
			}
			out += span("comment", line.slice(i, end + 2));
			i = end + 2;
			continue;
		}
		if (ch === "'") {
			// SQL escapes a quote by doubling it.
			let j = i + 1;
			while (j < line.length && spendStep(state.budget)) {
				if (line[j] !== "'") {
					j++;
					continue;
				}
				if (line[j + 1] === "'") {
					j += 2;
					continue;
				}
				break;
			}
			const end = j < line.length ? j + 1 : line.length;
			out += span("string", line.slice(i, end));
			i = end;
			continue;
		}
		if (ch === '"' || ch === "`") {
			const end = findQuote(line, i + 1, ch);
			if (end === -1) return out + span("string", line.slice(i));
			out += span("string", line.slice(i, end + 1));
			i = end + 1;
			continue;
		}
		if (isDigit(ch) || (ch === "." && isDigit(next))) {
			const start = i;
			i = readNumber(line, i);
			out += span("number", line.slice(start, i));
			continue;
		}
		if (isIdentStart(ch)) {
			const start = i;
			i++;
			while (i < line.length && isIdentPart(line[i])) i++;
			const word = line.slice(start, i);
			const upper = word.toUpperCase();
			if (SQL_LITERALS.has(upper)) out += span("literal", word);
			else if (SQL_KEYWORDS.has(upper)) out += span("keyword", word);
			else out += escapeHtml(word);
			continue;
		}
		out += escapeHtml(ch);
		i++;
	}
	return out;
}

/**
 * Highlight a file's lines, carrying state (block comments, template literals,
 * open HTML tags, CSS brace depth, Python triple-quoted strings) across them.
 * Returns one HTML string per input line, without a wrapper; empty lines stay
 * empty.
 *
 * `budget` is the pass's step allowance (`./highlight-scan.ts`). When it is spent the answer is
 * every line escaped and unhighlighted, never partial markup, and `budget.spent` says which
 * answer this is — so a call that passes no budget still gets a page, just without the note.
 */
export function highlightLines(
	lines: string[],
	language: HighlightLanguage,
	budget: ScanBudget = createBudget(),
): string[] {
	const state = createState(budget);
	const out = lines.map((line) => {
		switch (language) {
			case "js":
			case "ts":
				return scanCLike(line, state, { keywords: JS_KEYWORDS, literals: JS_LITERALS });
			case "json":
				return scanCLike(line, state, { keywords: NO_KEYWORDS, literals: JS_LITERALS, props: true });
			case "java":
				return scanCLike(line, state, {
					keywords: JAVA_KEYWORDS,
					literals: JAVA_LITERALS,
					annotations: true,
				});
			case "css":
				return scanCss(line, state);
			case "html":
				return scanHtml(line, state);
			case "python":
				return scanPython(line, state);
			case "yaml":
				return scanYaml(line, budget);
			case "sql":
				return scanSql(line, state);
			default:
				return scanShell(line, budget);
		}
	});
	return budget.spent ? lines.map((line) => escapeHtml(line)) : out;
}
