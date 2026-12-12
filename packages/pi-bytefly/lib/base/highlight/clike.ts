/**
 * The C-like scans: JavaScript, TypeScript, JSON, and Java.
 *
 * One loop serves four languages, because they differ in their tables rather than in their shape:
 * a keyword set, a literal set, and the two spellings the family does not share — JSON's
 * string-before-colon property key, and Java's `@Name` annotation.
 */

import { escapeHtml } from "../escape.ts";
import {
	findQuote,
	isDigit,
	isIdentPart,
	isIdentStart,
	nextNonSpace,
	readNumber,
	spendStep,
} from "../highlight-scan.ts";
import { quoteRun } from "./carry.ts";
import { span, type ScanState } from "./markup.ts";

export const JS_KEYWORDS = new Set([
	"abstract",
	"as",
	"asserts",
	"async",
	"await",
	"break",
	"case",
	"catch",
	"class",
	"const",
	"continue",
	"declare",
	"default",
	"delete",
	"do",
	"else",
	"enum",
	"export",
	"extends",
	"finally",
	"for",
	"from",
	"function",
	"get",
	"if",
	"implements",
	"import",
	"in",
	"infer",
	"instanceof",
	"interface",
	"is",
	"keyof",
	"let",
	"namespace",
	"new",
	"of",
	"private",
	"protected",
	"public",
	"readonly",
	"return",
	"set",
	"satisfies",
	"static",
	"super",
	"switch",
	"this",
	"throw",
	"try",
	"type",
	"typeof",
	"var",
	"void",
	"while",
	"yield",
]);

export const JS_LITERALS = new Set(["true", "false", "null", "undefined", "NaN", "Infinity"]);
export const NO_KEYWORDS = new Set<string>();

/** Options for the shared C-like scanner. */
interface CLikeOptions {
	keywords: Set<string>;
	literals: Set<string>;
	/** Show a string immediately followed by `:` as a property key (JSON). */
	props?: boolean;
	/** Highlight `@Name` annotations (Java). */
	annotations?: boolean;
}

/** JavaScript, TypeScript, JSON, and Java. */
export function scanCLike(line: string, state: ScanState, options: CLikeOptions): string {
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
		if (state.template) {
			const end = findQuote(line, i, "`");
			if (end === -1) return out + span("string", line.slice(i));
			out += span("string", line.slice(i, end + 1));
			state.template = false;
			i = end + 1;
			continue;
		}
		const ch = line[i];
		const next = line[i + 1];
		if (ch === "/" && next === "/") return out + span("comment", line.slice(i));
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
		if (ch === '"' || ch === "'" || ch === "`") {
			const run = quoteRun(line, i, ch);
			if (run.open) {
				if (ch === "`") state.template = true;
				return out + span("string", run.text);
			}
			const prop = options.props === true && nextNonSpace(line, run.next) === ":";
			out += span(prop ? "prop" : "string", run.text);
			i = run.next;
			continue;
		}
		if (options.annotations && ch === "@") {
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
			if (options.literals.has(word)) out += span("literal", word);
			else if (options.keywords.has(word)) out += span("keyword", word);
			else out += escapeHtml(word);
			continue;
		}
		out += escapeHtml(ch);
		i++;
	}
	return out;
}

export const JAVA_KEYWORDS = new Set([
	"abstract",
	"assert",
	"boolean",
	"break",
	"byte",
	"case",
	"catch",
	"char",
	"class",
	"continue",
	"default",
	"do",
	"double",
	"else",
	"enum",
	"extends",
	"final",
	"finally",
	"float",
	"for",
	"if",
	"implements",
	"import",
	"instanceof",
	"int",
	"interface",
	"long",
	"native",
	"new",
	"package",
	"private",
	"protected",
	"public",
	"record",
	"return",
	"sealed",
	"short",
	"static",
	"strictfp",
	"super",
	"switch",
	"synchronized",
	"this",
	"throw",
	"throws",
	"transient",
	"try",
	"var",
	"void",
	"volatile",
	"while",
	"yield",
]);

export const JAVA_LITERALS = new Set(["true", "false", "null"]);
