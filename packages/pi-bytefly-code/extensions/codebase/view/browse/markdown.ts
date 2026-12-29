/**
 * A small, escape-first Markdown renderer for the browse file view.
 *
 * It is deliberately not CommonMark: it covers the block and inline constructs
 * that show up in repository READMEs — headings, paragraphs, fenced code,
 * blockquotes, nested and task lists, tables, code spans, emphasis, inline and
 * reference links, and images. Named and numeric character references are
 * decoded as literal text. Raw HTML is re-emitted through the allowlist in
 * `raw-html.ts`; `html: false` restores escape-only rendering, where the source
 * is shown as text and never executed.
 *
 * Relative links become `/view/<path>` and relative images become `/raw/<path>`
 * so they resolve from any page URL. The `/view` and `/raw` routes re-vet the
 * path at fetch time, so resolution here only has to avoid obvious escapes.
 * External images are rendered as links (the page CSP is `img-src 'self' data:`)
 * and non-http(s) schemes such as `javascript:` are dropped.
 *
 * Headings get a stable anchor id and are drawn at their own level: a document's ladder is the
 * kit's, and the card the page gives it carries no `h1` of its own for a heading to defer to. The id
 * is the heading's own slug, never a namespaced one, so a fragment an author writes (`#usage`) and a
 * raw HTML `id=` both resolve as written — at the cost that a heading whose slug matches one of the
 * page's own ids draws a duplicate id, and its outline link lands on the chrome.
 *
 * Kept free of the page renderer: it imports only `lib/escape.ts`,
 * `lib/highlight.ts`, `lib/base/markdown/scan.ts`, and this directory's
 * `raw-html.ts`, `markdown-inline.ts` and `urls.ts`, so `html.ts` can compose it
 * without a module cycle. This module owns the document — its definitions, its
 * heading anchors, the raw-HTML sink and the block emitters — while the block
 * walk is the kit's and the span scan is `markdown-inline.ts`, so each file
 * answers one question about a README.
 */

import { escapeHtml } from "@gavin-hu/pi-bytefly/lib/base/escape.ts";
import {
	FENCE,
	type MarkdownAlign,
	type MarkdownBlock,
	type MarkdownListItem,
	scanBlocks,
} from "@gavin-hu/pi-bytefly/lib/base/markdown/scan.ts";
import { fenceLanguage, highlightLines } from "@gavin-hu/pi-bytefly/lib/base/highlight.ts";
import { MARKDOWN_SHAPE } from "@gavin-hu/pi-bytefly/lib/surface/web/markdown.ts";
import { type InlineContext, type LinkDefinition, referenceLabel, renderInline } from "./markdown-inline.ts";
import { closesComment, closesSuppressed, htmlBlockStart, opensComment } from "./html-policy.ts";
import { closeHtmlSink, createHtmlSink, type HtmlSink, sanitizeHtmlBlock } from "./raw-html.ts";
import type { LinkBase } from "./urls.ts";

/** A link reference definition: `[id]: dest "title"`. */
const DEFINITION = /^ {0,3}\[([^\]]+)\]:\s*(\S+)(?:\s+["'(]([^"')]*)["')])?\s*$/;

/** Per-document render state: what a span may read, the raw-HTML sink, the heading slugs. */
interface Context extends InlineContext {
	sink: HtmlSink;
	slug(text: string): string;
	/** Every heading the pass rendered, in document order, for the page's outline. */
	headings: MarkdownHeading[];
}

/** One heading a rendered document carries, as the page's outline needs it. */
export interface MarkdownHeading {
	/** The level the page renders: the document's own, so an outline and its headings cannot disagree. */
	level: number;
	/** The anchor id the heading carries, unique within the document. */
	id: string;
	/** The heading's text with its inline markup removed, so a link reads as a label. */
	text: string;
}

/** A rendered document: the fragment a page embeds, and the headings it points an outline at. */
export interface MarkdownDocument {
	html: string;
	headings: readonly MarkdownHeading[];
}

/** Render options; every field has the behaviour the browse page uses. */
export interface MarkdownOptions {
	/** Emit sanitized raw HTML (the default) or escape it (`false`). */
	html?: boolean;
	/** The prefix local links are written under, `/code` for the shipped page; `""` for the origin's root. */
	base?: string;
}

/**
 * Render a Markdown source string to a safe HTML fragment and the headings it rendered. Headings
 * carry an anchor id and are drawn at their own level, so an outline and its sections agree; the list
 * is what an outline links to, taken from the pass that writes the ids rather than from a second
 * parse of the fragment.
 */
export function renderMarkdownDocument(source: string, baseDir = "", options: MarkdownOptions = {}): MarkdownDocument {
	const html = options.html ?? true;
	const { defs, body } = collectDefinitions(source.split(/\r\n|\r|\n/), html);
	const context = createContext({ dir: baseDir, base: options.base ?? "" }, defs, html);
	const rendered = renderBlocks(body, context);
	return {
		html: html ? rendered + closeHtmlSink(context.sink) : rendered,
		headings: context.headings,
	};
}

/** The fragment alone, for a caller with no outline to point at it. */
export function renderMarkdown(source: string, baseDir = "", options: MarkdownOptions = {}): string {
	return renderMarkdownDocument(source, baseDir, options).html;
}

/** Turn heading text into a stable anchor id, dropping Markdown punctuation. */
function headingSlug(text: string): string {
	const plain = text
		.replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
		.replace(/[`*_~]/g, "")
		.toLowerCase()
		.replace(/[^\p{L}\p{N}\s-]/gu, "")
		.replace(/[\s-]+/g, "-")
		.replace(/^-+|-+$/g, "");
	return plain || "section";
}

/** Build the per-document render state, handing out the ids a heading's outline points at. */
function createContext(link: LinkBase, defs: Map<string, LinkDefinition>, html: boolean): Context {
	// The ids already handed out. Counting bases is not enough: a document may hold a heading
	// labelled `Same-1` of its own, and a repeat must not hand a second heading that same id.
	const used = new Set<string>();
	return {
		link,
		defs,
		html,
		sink: createHtmlSink(),
		headings: [],
		slug(text: string): string {
			const base = headingSlug(text);
			let id = base;
			for (let count = 1; used.has(id); count += 1) id = `${base}-${count}`;
			used.add(id);
			return id;
		},
	};
}

/**
 * Lift link reference definitions out of the source before block rendering, so
 * a `[id]: dest` line becomes a definition rather than a paragraph and can be
 * referenced from anywhere in the document. Fences are skipped so a
 * definition-shaped line inside code stays literal. Definitions are
 * single-line; one inside a blockquote or list item is left in place as text.
 */
function collectDefinitions(lines: string[], html: boolean): { defs: Map<string, LinkDefinition>; body: string[] } {
	const defs = new Map<string, LinkDefinition>();
	const body: string[] = [];
	let fence: { char: string; length: number } | undefined;
	let inHtml: "block" | "comment" | { suppressed: string } | undefined;
	for (const line of lines) {
		if (fence) {
			const close = /^ {0,3}(`{3,}|~{3,})\s*$/.exec(line);
			if (close && close[1][0] === fence.char && close[1].length >= fence.length) fence = undefined;
			body.push(line);
			continue;
		}
		if (inHtml) {
			if (inHtml === "block") {
				if (isBlank(line)) inHtml = undefined;
			} else if (inHtml === "comment") {
				if (closesComment(line)) inHtml = undefined;
			} else if (closesSuppressed(line, inHtml.suppressed)) {
				inHtml = undefined;
			}
			body.push(line);
			continue;
		}
		const open = FENCE.exec(line);
		if (open) {
			fence = { char: open[1][0], length: open[1].length };
			body.push(line);
			continue;
		}
		const start = html ? htmlBlockStart(line) : undefined;
		if (start) {
			if (start.kind === "suppressed") {
				inHtml = closesSuppressed(line, start.name) ? undefined : { suppressed: start.name };
			} else if (opensComment(line)) {
				// A comment ends at its own close, blank lines included, so a `[id]: dest` line inside a
				// commented-out block is read as text rather than lifted out as a definition.
				inHtml = closesComment(line) ? undefined : "comment";
			} else {
				inHtml = "block";
			}
			body.push(line);
			continue;
		}
		const match = DEFINITION.exec(line);
		if (!match) {
			body.push(line);
			continue;
		}
		const key = referenceLabel(match[1]);
		if (!defs.has(key)) {
			const dest = match[2].startsWith("<") && match[2].endsWith(">") ? match[2].slice(1, -1) : match[2];
			defs.set(key, { dest, title: match[3] });
		}
		body.push("");
	}
	return { defs, body };
}

function isBlank(line: string): boolean {
	return line.trim() === "";
}

function stripIndent(line: string, columns: number): string {
	let index = 0;
	let width = 0;
	while (index < line.length && width < columns && line[index] === " ") {
		index++;
		width++;
	}
	return line.slice(index);
}

/**
 * Walk the kit's scan and emit HTML.
 *
 * The classification is `lib/base/markdown/scan.ts`'s now: this half answers only what a
 * README's page decides — which tags are allowed (the `htmlEnd` hook), the anchor id a
 * heading gets, the `<pre class="md-code">` a fence is highlighted into, and the two rules
 * that are the page's rather than Markdown's: a delimiter row that does not match its header
 * is a paragraph, and a quote run crosses one blank line.
 */
function renderBlocks(lines: string[], ctx: Context, unwrap = false): string {
	// A raw-HTML block runs as far as the allowlist says, and a suppressed element swallows
	// its body across blank lines. The scan asks; `raw-html.ts` answers.
	const blocks = setextHeadings(scanBlocks(lines, ctx.html ? { htmlEnd: htmlBlockExtent } : {}));
	const out: string[] = [];
	let i = 0;
	while (i < blocks.length) {
		const block = blocks[i] as MarkdownBlock;
		switch (block.kind) {
			case "blank":
				i += 1;
				break;
			case "fence":
				out.push(renderFence(block));
				i += 1;
				break;
			case "heading":
				out.push(renderHeadingBlock(block, ctx));
				i += 1;
				break;
			case "hr":
				out.push("<hr>");
				i += 1;
				break;
			case "html":
				out.push(renderHtmlBlock(block, ctx));
				i += 1;
				break;
			case "quote": {
				// A README's quote continues across one blank line; the scan keeps two blocks
				// because the review's anchors need every line accounted for.
				const inner = [...block.quote];
				while (i + 2 < blocks.length && blocks[i + 1]?.kind === "blank" && blocks[i + 2]?.kind === "quote") {
					const next = blocks[i + 2];
					if (next?.kind !== "quote") break;
					inner.push("", ...next.quote);
					i += 2;
				}
				out.push(`<blockquote>${renderBlocks(inner, ctx)}</blockquote>`);
				i += 1;
				break;
			}
			case "list": {
				const [html, next] = renderList(blocks, i, ctx);
				out.push(html);
				i = next;
				break;
			}
			case "table":
				out.push(renderTable(block, ctx));
				i += 1;
				break;
			default:
				// A tight item states no paragraph of its own: its text is the item's, and only a
				// block the item holds keeps its wrapper.
				out.push(unwrap ? paragraphBody(block.lines, ctx) : renderParagraph(block, ctx));
				i += 1;
		}
	}
	return out.join("\n");
}

/** A setext underline: one or more `=` (level 1) or `-` (level 2) and nothing else. */
const SETEXT = /^ {0,3}(=+|-+)\s*$/;

/**
 * A heading written as two lines — `Title` over `=====` or `-----` — is one heading, not a paragraph
 * and a rule. The scan keeps the two blocks it must (every source line is accounted for, and `---`
 * alone is a break), so the page reads them back here: the underline under a paragraph's own last
 * line, or a rule that is nothing but dashes under the paragraph above it.
 */
function setextHeadings(blocks: readonly MarkdownBlock[]): MarkdownBlock[] {
	const out: MarkdownBlock[] = [];
	for (let i = 0; i < blocks.length; i += 1) {
		const block = blocks[i] as MarkdownBlock;
		if (block.kind === "paragraph") {
			const last = block.lines[block.lines.length - 1] ?? "";
			const under = block.lines.length > 1 ? SETEXT.exec(last) : null;
			const rule = under === null ? blocks[i + 1] : undefined;
			const ruled = rule?.kind === "hr" && SETEXT.test(rule.lines[0] ?? "");
			if (under !== null || ruled) {
				const lines = under === null ? block.lines : block.lines.slice(0, -1);
				out.push({
					...block,
					kind: "heading",
					level: under !== null && under[1].startsWith("=") ? 1 : 2,
					text: lines.map((line) => line.trim()).join("\n"),
					end: ruled ? rule.end : block.end,
					lines: ruled ? [...block.lines, ...rule.lines] : block.lines,
				});
				if (ruled) i += 1;
				continue;
			}
		}
		out.push(block);
	}
	return out;
}

/**
 * How far a raw-HTML block runs from `index`: to the next blank line for an allowed block, to its
 * matching close tag for a suppressed one, and to its `-->` for a comment — the last two blank
 * lines included.
 */
function htmlBlockExtent(lines: readonly string[], index: number): number | undefined {
	const start = htmlBlockStart(lines[index] ?? "");
	if (start === undefined) return undefined;
	if (start.kind === "suppressed") {
		let i = index;
		while (i < lines.length && !closesSuppressed(lines[i] ?? "", start.name)) i += 1;
		return Math.min(i, lines.length - 1);
	}
	if (opensComment(lines[index] ?? "")) {
		// A comment is not a `<div>`: it runs to its own close, blank lines included.
		let i = index;
		while (i < lines.length && !closesComment(lines[i] ?? "")) i += 1;
		return Math.min(i, lines.length - 1);
	}
	let i = index;
	while (i + 1 < lines.length && (lines[i + 1] ?? "").trim() !== "") i += 1;
	return i;
}

/** A paragraph's lines, escaped and joined: inline Markdown in, the body of a `<p>` out. */
function paragraphBody(lines: string[], ctx: Context): string {
	return lines
		.map((line) => {
			let text = line.trimEnd();
			const hard = / {2}$/.test(line) || /\\$/.test(text);
			if (text.endsWith("\\")) text = text.slice(0, -1);
			const rendered = renderInline(text.trim(), ctx);
			return hard ? `${rendered}<br>` : rendered;
		})
		.join("\n");
}

/** The same lines, in the paragraph a block keeps. */
function renderParagraphOf(lines: string[], ctx: Context): string {
	return `<p>${paragraphBody(lines, ctx)}</p>`;
}

function renderParagraph(block: MarkdownBlock, ctx: Context): string {
	return renderParagraphOf(block.lines, ctx);
}

/** An allowed HTML block is sanitized and its tags tracked; a suppressed one emitted nothing. */
function renderHtmlBlock(block: MarkdownBlock, ctx: Context): string {
	const start = htmlBlockStart(block.lines[0] ?? "");
	if (start?.kind === "suppressed") return "";
	return sanitizeHtmlBlock(block.lines.join("\n"), ctx.link, ctx.sink);
}

/** A fence, highlighted through the same tokenizer the file view uses. */
function renderFence(block: Extract<MarkdownBlock, { kind: "fence" }>): string {
	const info = block.fence.info;
	const body = block.body;
	const language = info.split(/\s+/)[0] ?? "";
	const cls = language === "" ? "" : ` class="${MARKDOWN_SHAPE.fence.languagePrefix}${escapeHtml(language)}"`;
	const highlighter = fenceLanguage(info);
	const code = highlighter === undefined ? escapeHtml(body.join("\n")) : highlightLines(body, highlighter).join("\n");
	// The same caption the walk writes, from the same reading of the fence's info: a fence that named a
	// language says which one above its box, and one that named none draws no label at all.
	const label = language === "" ? "" : `<div class="${MARKDOWN_SHAPE.fence.label}">${escapeHtml(language)}</div>`;
	return `${label}<pre><code${cls}>${code}</code></pre>`;
}

/** A heading is drawn at its own level and gets a stable anchor; the outline reads what it draws. */
function renderHeadingBlock(block: Extract<MarkdownBlock, { kind: "heading" }>, ctx: Context): string {
	const level = Math.min(block.level, 6);
	const text = block.text;
	const id = ctx.slug(text);
	const inline = renderInline(text, ctx);
	ctx.headings.push({ level, id, text: headingText(inline) });
	return `<h${level} id="${id}">${inline}</h${level}>`;
}

/**
 * A heading's drawn text: its inline HTML with the tags dropped and the page's own references
 * decoded — the words the heading shows, so the rail cannot read `A &amp; B` under a heading that
 * reads `A & B`. Markup belongs to the heading, not to its label.
 */
function headingText(html: string): string {
	return html
		.replace(/<[^>]*>/g, "")
		.replace(/&lt;/g, "<")
		.replace(/&gt;/g, ">")
		.replace(/&quot;/g, '"')
		.replace(/&#39;/g, "'")
		.replace(/&amp;/g, "&");
}

function alignmentClass(align: MarkdownAlign): string {
	if (align === "center") return ` class="${MARKDOWN_SHAPE.table.align.center}"`;
	if (align === "right") return ` class="${MARKDOWN_SHAPE.table.align.right}"`;
	if (align === "left") return ` class="${MARKDOWN_SHAPE.table.align.left}"`;
	return "";
}

/**
 * A GFM table, or the paragraph the page makes of it when the delimiter row's cell count does
 * not match the header's — the one table rule that is the page's and not the scan's.
 */
function renderTable(block: Extract<MarkdownBlock, { kind: "table" }>, ctx: Context): string {
	const rows = block.cells;
	const header = rows[0] ?? [];
	const align = block.align.map(alignmentClass);
	if (align.length !== header.length) return renderParagraphOf(block.lines, ctx);
	const head = header
		.map((cell, index) => `<th scope="col"${align[index] ?? ""}>${renderInline(cell, ctx)}</th>`)
		.join("");
	const body = rows.slice(1).map((cells) => {
		const tds: string[] = [];
		for (let column = 0; column < header.length; column++) {
			tds.push(`<td${align[column] ?? ""}>${renderInline(cells[column] ?? "", ctx)}</td>`);
		}
		return `<tr>${tds.join("")}</tr>`;
	});
	const table = `<table><thead><tr>${head}</tr></thead><tbody>${body.join("")}</tbody></table>`;
	// The frame is the positioning context for the right-edge fade the client adds when the
	// table scrolls; the scroller clips its own content, so the fade cannot live inside it.
	return `<div class="${MARKDOWN_SHAPE.table.frame}"><div class="${MARKDOWN_SHAPE.table.wrap}">${table}</div></div>`;
}

/** One item of a run, with the lines of its own body, before the run says whether it is loose. */
interface ListEntry {
	item: MarkdownListItem;
	content: string[];
}

/** Whether `block` continues the run opened at `baseIndent` with the same marker kind. */
function sameRun(block: MarkdownBlock | undefined, baseIndent: number, ordered: boolean): boolean {
	return block?.kind === "list" && block.item.indent === baseIndent && block.item.ordered === ordered;
}

/**
 * Draw one list: a run of item blocks at the same indent and marker kind. A deeper item is its
 * own block from the scan, so it joins the item above it as content and is drawn by the same
 * scan one level down. A blank line between two items is the run's, not a gap — the scan keeps it
 * as a block of its own, so the run is stitched here and reads as the one loose list a reader
 * wrote, which is also what keeps each item's own paragraph.
 */
function renderList(blocks: readonly MarkdownBlock[], start: number, ctx: Context): [string, number] {
	const firstBlock = blocks[start];
	const first = firstBlock?.kind === "list" ? firstBlock.item : undefined;
	const baseIndent = first?.indent ?? 0;
	const ordered = first?.ordered === true;
	const entries: ListEntry[] = [];
	let loose = false;
	let i = start;
	while (i < blocks.length) {
		const block = blocks[i];
		if (block?.kind !== "list") break;
		const item = block.item;
		if (item.indent !== baseIndent || item.ordered !== ordered) break;
		const contentIndent = baseIndent + item.marker.length + 1;
		const content: string[] = [item.content];
		for (const line of block.lines.slice(1)) content.push(stripIndent(line, contentIndent));
		i += 1;
		while (i < blocks.length) {
			const nested = blocks[i];
			if (nested?.kind !== "list" || nested.item.indent <= baseIndent) break;
			// Shift the whole item, not just its marker: a continuation line left at its old
			// indentation reads as the outer item's body when the scan one level down reads it.
			const shift = Math.max(0, nested.item.indent - contentIndent);
			for (const line of nested.lines) content.push(" ".repeat(shift) + line);
			i += 1;
		}
		entries.push({ item, content });
		while (blocks[i]?.kind === "blank" && sameRun(blocks[i + 1], baseIndent, ordered)) {
			loose = true;
			i += 1;
		}
	}
	// A list that starts above one says so on its own element, so `3.` is three.
	const number = ordered ? Number.parseInt(entries[0]?.item.marker ?? "", 10) : Number.NaN;
	const attrs = number > 1 ? ` start="${number}"` : "";
	const items = entries.map((entry) => renderListItem(entry.item, entry.content, ctx, !loose)).join("");
	const tag = ordered ? "ol" : "ul";
	return [`<${tag}${attrs}>${items}</${tag}>`, i];
}

/** One list item: its task box from the scan, and its body drawn as blocks of its own. */
function renderListItem(item: MarkdownListItem, content: string[], ctx: Context, tight: boolean): string {
	const body = renderBlocks(content, ctx, tight);
	const mark =
		item.task === null
			? ""
			: `<input class="${MARKDOWN_SHAPE.task.check}" type="checkbox" disabled${item.task === "done" ? " checked" : ""}> `;
	const cls = item.task === null ? "" : ` class="${MARKDOWN_SHAPE.task.item}"`;
	return `<li${cls}>${mark}${body}</li>`;
}
