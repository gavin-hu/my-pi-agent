/**
 * One file's body, as either served page draws it: the numbered code panel a whole file is read in.
 *
 * A file is read at two addresses in this package — the review's file route and the browse file
 * page — and each grew its own body: the review through `renderDiffLines`' file gutter, browse
 * through a private `renderCodeLines`. Two bodies for one file is how two pages that read the
 * same text stop matching, so the body lives here and both pages pass their lines.
 *
 * **Nothing is hard-wrapped.** The kit already states the rule and its reason
 * (`web/components/code.ts`): a line wraps at and below `CODE_WRAP_MAX_PX`, where a path or a command
 * is the fact the reader came for and an overlay scrollbar is no way to reach it, and above that
 * width the line scrolls inside the panel. A page that wants the other answer says so with the
 * kit's own class — `bf-code--wrap` for a reader who asks, `bf-code--nowrap` for one who refuses —
 * and never with a second body.
 *
 * The panel is focusable (`tabindex`), because a box that scrolls has to be reachable from the
 * keyboard: an unwrapped line is only readable if something can move it. `aria-label` names the
 * file, so the region announces itself as what it is.
 *
 * The highlight pass runs under a step budget (`kernel/core/highlight-scan.ts`): a tokenizer branch
 * that stops advancing would otherwise hang the request that renders the page. `plain` says the
 * pass ran out, so the caller can print the one sentence for it.
 *
 * Value-only: no state, no page, no stylesheet.
 */

import { escapeHtml } from "../../kernel/core/escape.ts";
import { detectLanguage, highlightLines, type HighlightLanguage } from "../../kernel/core/highlight.ts";
import { createBudget } from "../../kernel/core/highlight-scan.ts";

/** A file as a page hands it over: the path it is addressed by, and its lines. */
export interface FileBody {
	/** The root-relative path; it is the panel's label and its `data-path`. */
	rel: string;
	/** The file's lines, in the order they are read. */
	lines: readonly string[];
}

/** The body, and what the pass that drew it owes a note about. */
export interface FileBodyRender {
	/** The `<pre>` panel, ready to place in a page. */
	html: string;
	/** The highlight pass spent its budget, so every line is plain. */
	plain: boolean;
}

/** Options for {@link renderFileBody}. */
export interface FileBodyOptions {
	/** The tokenizer to read the lines as; absent detects it from `rel`. */
	language?: HighlightLanguage;
	/** Steps one highlight pass may take; absent is the shared default, `1` is a case. */
	steps?: number;
}

/** One file's body: the numbered, unwrapped panel the kit's code family draws. */
export function renderFileBody(file: FileBody, options: FileBodyOptions = {}): FileBodyRender {
	const language = options.language ?? detectLanguage(file.rel);
	const budget = createBudget(options.steps);
	const drawn =
		language === undefined
			? file.lines.map((line) => escapeHtml(line))
			: highlightLines([...file.lines], language, budget);
	const rows = drawn.map((line) => `<span class="bf-code__line">${line.length > 0 ? line : " "}</span>`).join("");
	return {
		html: `<pre class="bf-code bf-code--numbered" data-path="${escapeHtml(file.rel)}" tabindex="0" aria-label="${escapeHtml(file.rel)}"><code>${rows}</code></pre>`,
		plain: budget.spent,
	};
}
