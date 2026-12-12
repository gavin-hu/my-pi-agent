/**
 * The two tokens that outlive a line: a quote the line cut short, and a comment it opened.
 *
 * Seven scans read a quoted run and six read a comment or a triple quote, and each of them spelled
 * the same three steps out for itself — find the closer, emit up to it, or emit the rest and let the
 * caller keep its state and return. That rule is here, once; each scan keeps only its own decision,
 * which is the token class, the state field and where the next token starts.
 *
 * The text comes back unescaped and unclassed rather than as markup: a scan decides after it has the
 * run, because `scanCLike` draws a quote before a colon as a property key and a language with a
 * carried string decides whether this line opened one or closed one.
 */

import { findQuote } from "../highlight-scan.ts";

/** One token a scan read, and where the line stands after it. */
export interface Run {
	/** The token's text, unescaped and unclassed, from where the scan found it to its end. */
	readonly text: string;
	/** The index after the token; the line's length when the token stayed open. */
	readonly next: number;
	/** Whether the line ended inside the token, so the caller keeps its state and returns. */
	readonly open: boolean;
}

/**
 * A quoted run opened at `at`, honoring `\` escapes.
 *
 * `open` means the line ended inside the string, which is the whole reason a scan carries state: the
 * caller sets its own field and returns, and the next line resumes inside the same string.
 */
export function quoteRun(line: string, at: number, quote: string): Run {
	const end = findQuote(line, at + 1, quote);
	if (end === -1) return { text: line.slice(at), next: line.length, open: true };
	return { text: line.slice(at, end + 1), next: end + 1, open: false };
}

/**
 * A token that runs to a literal `close`: a block comment, an HTML comment, a Python triple quote.
 *
 * `searchFrom` is where the closer is first sought, and it is the one argument that is not the
 * obvious one: a comment already open is searched from `from`, while one whose `/*` a scan consumed
 * a moment ago is searched from after those two characters — searching a fresh one from `from` would
 * read the `*` of its own opener as a closer and draw the rest of the line outside the comment.
 */
export function commentRun(line: string, from: number, searchFrom = from, close = "*/"): Run {
	const end = line.indexOf(close, searchFrom);
	if (end === -1) return { text: line.slice(from), next: line.length, open: true };
	const next = end + close.length;
	return { text: line.slice(from, next), next, open: false };
}
