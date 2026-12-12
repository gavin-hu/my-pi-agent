/**
 * The HTML, XML, Vue, and Svelte scan.
 *
 * A tag is a name after `<`, a name before `=` is an attribute, and the tail between them is one
 * function because a tag may be cut by the end of a line and the caller has to be told it stayed open.
 */

import { escapeHtml } from "../escape.ts";
import { findQuote, isIdentPart, spendStep, type ScanBudget } from "../highlight-scan.ts";
import { span, type ScanState } from "./markup.ts";

function isTagName(ch: string): boolean {
	return isIdentPart(ch) || ch === ":" || ch === "-";
}

function isAttrName(ch: string): boolean {
	return isIdentPart(ch) || ch === ":" || ch === "-" || ch === "." || ch === "@";
}

/** The attribute tail of an HTML tag, from `from` until `>` or end of line. */
function scanTagTail(line: string, from: number, budget: ScanBudget): { html: string; i: number; closed: boolean } {
	let out = "";
	let i = from;
	while (i < line.length && spendStep(budget)) {
		const ch = line[i];
		if (ch === ">") return { html: out + escapeHtml(">"), i: i + 1, closed: true };
		if (ch === "/" && line[i + 1] === ">") return { html: out + escapeHtml("/>"), i: i + 2, closed: true };
		if (ch === '"' || ch === "'") {
			const end = findQuote(line, i + 1, ch);
			if (end === -1) return { html: out + span("string", line.slice(i)), i: line.length, closed: false };
			out += span("string", line.slice(i, end + 1));
			i = end + 1;
			continue;
		}
		if (isAttrName(ch)) {
			const start = i;
			i++;
			while (i < line.length && isAttrName(line[i])) i++;
			out += span("attr", line.slice(start, i));
			continue;
		}
		out += escapeHtml(ch);
		i++;
	}
	return { html: out, i, closed: false };
}

/** HTML, XML, Vue, and Svelte templates. */
export function scanHtml(line: string, state: ScanState): string {
	let out = "";
	let i = 0;
	while (i < line.length && spendStep(state.budget)) {
		if (state.htmlComment) {
			const end = line.indexOf("-->", i);
			if (end === -1) return out + span("comment", line.slice(i));
			out += span("comment", line.slice(i, end + 3));
			state.htmlComment = false;
			i = end + 3;
			continue;
		}
		if (state.htmlTag) {
			const tail = scanTagTail(line, i, state.budget);
			out += tail.html;
			i = tail.i;
			if (!tail.closed) return out;
			state.htmlTag = false;
			continue;
		}
		if (line[i] !== "<") {
			const lt = line.indexOf("<", i);
			if (lt === -1) return out + escapeHtml(line.slice(i));
			out += escapeHtml(line.slice(i, lt));
			i = lt;
			continue;
		}
		if (line.startsWith("<!--", i)) {
			const end = line.indexOf("-->", i + 4);
			if (end === -1) {
				state.htmlComment = true;
				return out + span("comment", line.slice(i));
			}
			out += span("comment", line.slice(i, end + 3));
			i = end + 3;
			continue;
		}
		out += escapeHtml("<");
		i++;
		if (line[i] === "/") {
			out += escapeHtml("/");
			i++;
		}
		const start = i;
		while (i < line.length && isTagName(line[i])) i++;
		if (i === start && line[i - 1] !== "/") {
			// A stray `<` (e.g. `a < b`), not a tag.
			continue;
		}
		out += span("tag", line.slice(start, i));
		state.htmlTag = true;
	}
	return out;
}
