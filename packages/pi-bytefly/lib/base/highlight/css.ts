/**
 * The CSS, SCSS, Sass, and Less scan.
 *
 * Brace depth is the whole trick: a selector and a declaration use the same words, so the scan
 * tracks `depth` across lines and calls a name before `{` a tag and a name inside braces a property.
 */

import { escapeHtml } from "../escape.ts";
import {
	isDigit,
	isIdentPart,
	isIdentStart,
	nextNonSpace,
	readCssName,
	readNumber,
	spendStep,
} from "../highlight-scan.ts";
import { quoteRun } from "./carry.ts";
import { span, type ScanState } from "./markup.ts";

const CSS_AT = /^[a-z-]+/i;

/** CSS, SCSS, Sass, and Less. */
export function scanCss(line: string, state: ScanState): string {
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
		if (ch === '"' || ch === "'") {
			const run = quoteRun(line, i, ch);
			if (run.open) return out + span("string", run.text);
			out += span("string", run.text);
			i = run.next;
			continue;
		}
		if (ch === "!") {
			const word = /^![a-z]+/i.exec(line.slice(i))?.[0] ?? "!";
			out += span("keyword", word);
			i += word.length;
			continue;
		}
		if (ch === "@") {
			const word = CSS_AT.exec(line.slice(i + 1))?.[0] ?? "";
			out += span("keyword", `@${word}`);
			i += 1 + word.length;
			continue;
		}
		if (ch === "#") {
			const j = readCssName(line, i + 1);
			const word = line.slice(i, j);
			const hex = /^#[0-9a-fA-F]{3,8}$/.test(word);
			out += span(hex ? "number" : "tag", word);
			i = j;
			continue;
		}
		if (isDigit(ch) || (ch === "." && isDigit(next))) {
			let j = readNumber(line, i);
			while (j < line.length && isIdentPart(line[j])) j++;
			if (line[j] === "%") j++;
			out += span("number", line.slice(i, j));
			i = j;
			continue;
		}
		if (ch === "{") state.depth++;
		if (ch === "}") state.depth = Math.max(0, state.depth - 1);
		if (isIdentStart(ch) || (ch === "-" && (isIdentStart(next) || next === "-"))) {
			const start = i;
			i = readCssName(line, i + 1);
			const word = line.slice(start, i);
			if (state.depth > 0 && nextNonSpace(line, i) === ":") out += span("prop", word);
			else out += escapeHtml(word);
			continue;
		}
		out += escapeHtml(ch);
		i++;
	}
	return out;
}
