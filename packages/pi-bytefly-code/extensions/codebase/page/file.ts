/**
 * One file's body, as either served page draws it: the numbered code panel a whole file is read in.
 *
 * A file is read at two addresses in this package — the review's file route and the browse file
 * page — and each grew its own body: the review through `renderDiffLines`' file gutter, browse
 * through a private `renderCodeLines`. Two bodies for one file is how two pages that read the
 * same text stop matching, so the body lives here and both pages pass their lines.
 *
 * **The page picks the mode; the body draws it.** The kit states the rule and its reason
 * (`web/components/code.ts`): a line folds at and below `CODE_WRAP_MAX_PX`, where a path or a command
 * is the fact the reader came for and an overlay scrollbar is no way to reach it, and above that
 * width the line scrolls inside the panel. A page that would rather read every row whole says so
 * once — `wrap` — and the panel wears the kit's own class (`bf-code--wrap`, or `bf-code--nowrap` for
 * the reader who refuses), so the control that flips it and the lines it flips cannot disagree and a
 * page never grows a second body to answer the question.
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

import { escapeHtml } from "@gavin-hu/pi-bytefly/lib/base/escape.ts";
import { detectLanguage, highlightLines, type HighlightLanguage } from "@gavin-hu/pi-bytefly/lib/base/highlight.ts";
import { createBudget } from "@gavin-hu/pi-bytefly/lib/base/highlight-scan.ts";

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
	/**
	 * Whether the panel is drawn wrapped. Absent is `true` — a page reads code across the pane, and a
	 * row that folds where the pane ends is the answer a first-time reader expects. The page picks it
	 * once and gives the same value to the button that flips it, so the control and the lines cannot
	 * disagree; `false` names the kit's own refusal class, because below a phone's width the sheet
	 * wraps without being asked.
	 */
	wrap?: boolean;
}

/** One file's body: the numbered panel the kit's code family draws, in the mode the page picked. */
export function renderFileBody(file: FileBody, options: FileBodyOptions = {}): FileBodyRender {
	const language = options.language ?? detectLanguage(file.rel);
	const wrap = options.wrap ?? true;
	const budget = createBudget(options.steps);
	const drawn =
		language === undefined
			? file.lines.map((line) => escapeHtml(line))
			: highlightLines([...file.lines], language, budget);
	const rows = drawn.map((line) => `<span class="bf-code__line">${line.length > 0 ? line : " "}</span>`).join("");
	const mode = ` ${wrap ? "bf-code--wrap" : "bf-code--nowrap"}`;
	return {
		html: `<pre class="bf-code bf-code--numbered${mode}" data-path="${escapeHtml(file.rel)}" tabindex="0" aria-label="${escapeHtml(file.rel)}"><code>${rows}</code></pre>`,
		plain: budget.spent,
	};
}
