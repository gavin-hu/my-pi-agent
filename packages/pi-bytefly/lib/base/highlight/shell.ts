/**
 * The shell scan, for `sh`, `bash` and `zsh`.
 *
 * Quotes are per line — a heredoc is not parsed — and a variable is the one word the scan embeds
 * rather than wrapping whole, so `$name` keeps its `$` outside the span.
 */

import { escapeHtml } from "../escape.ts";
import {
	findQuote,
	isDigit,
	isIdentPart,
	isIdentStart,
	readNumber,
	spendStep,
	type ScanBudget,
} from "../highlight-scan.ts";
import { quoteRun } from "./carry.ts";
import { span } from "./markup.ts";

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
export function scanShell(line: string, budget: ScanBudget): string {
	let out = "";
	let i = 0;
	while (i < line.length && spendStep(budget)) {
		const ch = line[i];
		if (ch === "#") return out + span("comment", line.slice(i));
		if (ch === "'") {
			// POSIX single quotes admit no escapes, so this is not `quoteRun`: a backslash is text here.
			const end = line.indexOf("'", i + 1);
			if (end === -1) return out + span("string", line.slice(i));
			out += span("string", line.slice(i, end + 1));
			i = end + 1;
			continue;
		}
		if (ch === '"' || ch === "`") {
			const run = quoteRun(line, i, ch);
			if (run.open) return out + span("string", run.text);
			out += span("string", run.text);
			i = run.next;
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
