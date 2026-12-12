/**
 * The Python scan.
 *
 * Python differs from the C-like family in one way the scan has to carry: a triple-quoted string
 * runs across lines, and which delimiter opened it decides which one closes it.
 */

import { escapeHtml } from "../escape.ts";
import { isDigit, isIdentPart, isIdentStart, readNumber, spendStep } from "../highlight-scan.ts";
import { commentRun, quoteRun } from "./carry.ts";
import { span, type ScanState } from "./markup.ts";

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
export function scanPython(line: string, state: ScanState): string {
	let out = "";
	let i = 0;
	while (i < line.length && spendStep(state.budget)) {
		if (state.tripleQuote.length > 0) {
			const run = commentRun(line, i, i, state.tripleQuote);
			if (run.open) return out + span("string", run.text);
			out += span("string", run.text);
			state.tripleQuote = "";
			i = run.next;
			continue;
		}
		const ch = line[i];
		const next = line[i + 1];
		if (ch === "#") return out + span("comment", line.slice(i));
		if (ch === '"' || ch === "'") {
			const triple = ch.repeat(3);
			if (line.startsWith(triple, i)) {
				const run = commentRun(line, i, i + 3, triple);
				if (run.open) {
					state.tripleQuote = triple;
					return out + span("string", run.text);
				}
				out += span("string", run.text);
				i = run.next;
				continue;
			}
			const run = quoteRun(line, i, ch);
			if (run.open) return out + span("string", run.text);
			out += span("string", run.text);
			i = run.next;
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
