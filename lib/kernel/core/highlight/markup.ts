/**
 * The token vocabulary and the emitter every scanner shares.
 *
 * A token class is the only thing a scan may put in the markup besides escaped text: {@link span}
 * escapes what it is handed, so a highlighted line is exactly as safe as the plain one it replaces.
 * {@link ScanState} is what a tokenizer carries across a file's lines — a block comment, a template
 * literal, an open HTML tag, CSS brace depth, a Python triple quote — together with the pass's step
 * budget, which the caller holds.
 */

import { escapeHtml } from "../escape.ts";
import type { ScanBudget } from "../highlight-scan.ts";

/** A token class; the CSS uses it as `tok-<class>`. */
export type TokenClass = "comment" | "string" | "number" | "keyword" | "literal" | "tag" | "attr" | "prop" | "var";

/** Mutable carry state; only the fields a language uses are read or written. */
export interface ScanState {
	/** Inside a block comment. */
	comment: boolean;
	/** Inside a backtick-delimited template literal. */
	template: boolean;
	/** Brace depth, so CSS can tell selectors from declarations. */
	depth: number;
	/** Inside an HTML comment. */
	htmlComment: boolean;
	/** Inside an HTML tag (past the tag name). */
	htmlTag: boolean;
	/** The active Python triple-quote delimiter (`"""` or `'''`), or `""`. */
	tripleQuote: string;
	/** The pass's step budget; see `../highlight-scan.ts` for what a spent one means. */
	budget: ScanBudget;
}

/** A scan's starting state: nothing open, and the budget the caller passed. */
export function createState(budget: ScanBudget): ScanState {
	return { comment: false, template: false, depth: 0, htmlComment: false, htmlTag: false, tripleQuote: "", budget };
}

/** Wrap already-escaped-safe text in a token span. */
export function span(tokenClass: TokenClass, text: string): string {
	return text.length > 0 ? `<span class="tok-${tokenClass}">${escapeHtml(text)}</span>` : "";
}
