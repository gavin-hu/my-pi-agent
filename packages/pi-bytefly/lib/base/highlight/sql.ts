/**
 * The SQL scan.
 *
 * Keywords are case-insensitive and comments are `--` or a block, so the scan reads each word in
 * lower case against a table written in the upper case SQL itself is spelled in.
 */

import { escapeHtml } from "../escape.ts";
import { isDigit, isIdentPart, isIdentStart, readNumber, spendStep } from "../highlight-scan.ts";
import { quoteRun } from "./carry.ts";
import { span, type ScanState } from "./markup.ts";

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
export function scanSql(line: string, state: ScanState): string {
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
			const run = quoteRun(line, i, ch);
			if (run.open) return out + span("string", run.text);
			out += span("string", run.text);
			i = run.next;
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
