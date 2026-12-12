/**
 * The YAML scan.
 *
 * A key before `:` is a property and the value after it is a scalar, which is why the scan threads
 * a `head` flag: block scalars are not carried, so each line answers for itself.
 */

import { escapeHtml } from "../escape.ts";
import {
	isDigit,
	isIdentPart,
	isIdentStart,
	nextNonSpace,
	readNumber,
	spendStep,
	type ScanBudget,
} from "../highlight-scan.ts";
import { quoteRun } from "./carry.ts";
import { span } from "./markup.ts";

const YAML_LITERALS = new Set(["true", "false", "null", "yes", "no", "on", "off"]);

/** YAML. A key before `:` is a property; block scalars are not carried. */
export function scanYaml(line: string, budget: ScanBudget): string {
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
			const run = quoteRun(line, i, ch);
			if (run.open) return out + span("string", run.text);
			out += span("string", run.text);
			i = run.next;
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
