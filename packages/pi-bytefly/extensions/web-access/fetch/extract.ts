/**
 * Dependency-free HTML-to-text extraction for `web_fetch`.
 *
 * This is a heuristic readability pass, not a DOM parser: it removes chrome
 * (scripts, styles, nav/footer/header, forms), prefers the largest
 * `<main>`/`<article>`, converts block structure, headings, lists, table rows,
 * links, and images to Markdown-ish text, decodes entities, and collapses
 * whitespace. Tags are read by a cursor (`../html.ts`), never by a pattern, so a
 * quoted `>` still does not end its tag and no start position is re-scanned.
 *
 * The pass costs work linear in the body it is handed: two walks under one step
 * budget derived from the input's own length. A body that would cost more than the
 * budget is cut, its text says so, and `truncated` is true — which is the answer
 * to a quote flood or an unterminated tag, not a frozen main thread (#1199).
 */

import type { ScannedTag } from "../html.ts";
import { attributeValue, decodeEntities, inlineText, readTag, stripTagsAndDecode, tagEnd } from "../html.ts";

/** The line appended to a page whose text the budget cut short. */
export const TRUNCATED_SENTENCE =
	"[extraction stopped at its step budget; the page is longer than one bounded pass reads.]";

/** The floor a page's budget never falls below, in steps. */
const MIN_STEPS = 20_000;

/**
 * Steps allowed per input character.
 *
 * The two walks together advance about twice the document, and an attribute scan
 * adds one pass of a tag's own text, so four is the honest constant; eight leaves
 * room for a nested `<main>` stack and still cannot be reached by a linear pass.
 */
const STEPS_PER_CHAR = 8;

/** Elements whose text is not part of the readable page. */
const CHROME = new Set([
	"script",
	"style",
	"noscript",
	"template",
	"svg",
	"iframe",
	"form",
	"nav",
	"footer",
	"header",
	"aside",
]);

/** Closers that end the block a line belongs to. */
const BLOCK_CLOSERS = new Set([
	"p",
	"div",
	"section",
	"article",
	"main",
	"ul",
	"ol",
	"table",
	"blockquote",
	"pre",
	"figure",
	"figcaption",
	"dl",
	"dt",
	"dd",
	"h1",
	"h2",
	"h3",
	"h4",
	"h5",
	"h6",
]);

/** One budget for both walks: characters advanced, and the ceiling. */
interface StepBudget {
	steps: number;
	max: number;
}

/** Spend `amount` steps; `false` means the budget is gone. */
function spend(budget: StepBudget, amount: number): boolean {
	budget.steps += amount;
	return budget.steps <= budget.max;
}

/** A span of the chrome-free document, in its own offsets. */
interface Span {
	start: number;
	end: number;
}

/** What one walk of the document produced, before the body is chosen. */
interface WalkedDocument {
	content: string;
	start: number;
	end: number;
	spans: Span[];
	truncated: boolean;
}

/**
 * Walk one: copy the document chrome-free, and record the spans a later choice needs.
 *
 * Removed elements are tracked as a name stack, so a `<nav>` inside a `<nav>` ends
 * at the right closer. A `<body>` span and every `<main>`/`<article>` span are
 * recorded in *output* offsets, which is what lets the largest one be chosen without
 * re-scanning from every opener.
 */
function chromeFreeDocument(html: string, budget: StepBudget): WalkedDocument {
	const out: string[] = [];
	let length = 0;
	const emit = (text: string): void => {
		out.push(text);
		length += text.length;
	};
	const removed: string[] = [];
	const openings: { name: string; start: number }[] = [];
	const spans: Span[] = [];
	let bodyStart: number | undefined;
	let bodyEnd: number | undefined;
	let truncated = false;
	let at = 0;

	while (at < html.length) {
		const next = html.indexOf("<", at);
		const textEnd = next === -1 ? html.length : next;
		if (textEnd > at) {
			if (!spend(budget, textEnd - at)) {
				truncated = true;
				break;
			}
			if (removed.length === 0) emit(html.slice(at, textEnd));
			at = textEnd;
		}
		if (at >= html.length) break;
		const tag = readTag(html, at);
		if (tag === undefined) {
			const end = tagEnd(html, at);
			if (!spend(budget, end - at)) {
				truncated = true;
				break;
			}
			at = end;
			continue;
		}
		const tagStart = at;
		at = tag.end;
		if (!spend(budget, tag.end - tagStart)) {
			truncated = true;
			break;
		}
		if (removed.length > 0) {
			if (tag.closing) {
				if (tag.name === removed[removed.length - 1]) removed.pop();
			} else if (!tag.selfClosing && CHROME.has(tag.name)) {
				removed.push(tag.name);
			}
			continue;
		}
		if (tag.closing) {
			if (tag.name === "body" && bodyEnd === undefined) bodyEnd = length;
			for (let i = openings.length - 1; i >= 0; i -= 1) {
				if (openings[i].name !== tag.name) continue;
				spans.push({ start: openings[i].start, end: length });
				openings.splice(i, 1);
				break;
			}
		} else {
			if (tag.name === "body" && bodyStart === undefined) bodyStart = length;
			if (CHROME.has(tag.name) && !tag.selfClosing) {
				removed.push(tag.name);
				continue;
			}
			if (tag.name === "main" || tag.name === "article") openings.push({ name: tag.name, start: length });
		}
		emit(html.slice(tagStart, tag.end));
	}

	const content = out.join("");
	return { content, start: bodyStart ?? 0, end: bodyEnd ?? content.length, spans, truncated };
}

/** One `<a>` the walk is inside, and the buffered text its closer turns into a link. */
interface OpenAnchor {
	href: string | undefined;
	buffer: string[];
	alts: string[];
}

/**
 * Walk two: convert the chosen slice to text, still one pass.
 *
 * Anchors, cells, and rows are buffers rather than re-scans, so a flood of unclosed
 * `<a>` or `<tr>` costs one advance per character. A table row's separator is
 * written between cells and never at a line's edge, as before.
 */
function convertContent(slice: string, base: string, budget: StepBudget): { text: string; truncated: boolean } {
	const out: string[] = [];
	let anchor: OpenAnchor | undefined;
	let cell: string[] | undefined;
	let row: string[] | undefined;

	const write = (text: string): void => {
		if (anchor) anchor.buffer.push(text);
		else if (cell) cell.push(text);
		else out.push(text);
	};

	const flushAnchor = (): void => {
		if (!anchor) return;
		const current = anchor;
		anchor = undefined;
		const text = inlineText(current.buffer.join("")) || current.alts[0] || "";
		if (!text) return;
		const url = current.href ? resolveHref(current.href, base) : undefined;
		write(url ? `[${text}](${url})` : text);
	};

	const flushRow = (): void => {
		if (!row) {
			cell = undefined;
			return;
		}
		if (cell) {
			row.push(inlineText(cell.join("")));
			cell = undefined;
		}
		if (row.length > 0) out.push(`\n${row.join(" | ")}`);
		row = undefined;
	};

	const readTagAt = (tag: ScannedTag): void => {
		if (tag.closing) {
			switch (tag.name) {
				case "a":
					flushAnchor();
					return;
				case "td":
				case "th":
					if (cell && row) {
						row.push(inlineText(cell.join("")));
						cell = undefined;
					}
					return;
				case "tr":
					flushRow();
					return;
				case "li":
					write("\n");
					return;
				default:
					if (BLOCK_CLOSERS.has(tag.name)) write("\n\n");
					return;
			}
		}
		switch (tag.name) {
			case "a":
				anchor ??= { href: attributeValue(tag.attributes, "href"), buffer: [], alts: [] };
				return;
			case "img": {
				const alt = inlineText(decodeEntities(attributeValue(tag.attributes, "alt") ?? ""));
				if (anchor) {
					if (alt) anchor.alts.push(alt);
				} else if (alt) {
					write(`[${alt}]`);
				}
				return;
			}
			case "br":
				write(anchor || cell ? " " : "\n");
				return;
			case "tr":
				row = [];
				cell = undefined;
				return;
			case "td":
			case "th":
				row ??= [];
				cell = [];
				return;
			case "li":
				write("\n- ");
				return;
			case "h1":
			case "h2":
			case "h3":
			case "h4":
			case "h5":
			case "h6":
				write(`\n\n${"#".repeat(Number(tag.name[1]))} `);
				return;
			default:
				return;
		}
	};

	let truncated = false;
	let at = 0;
	while (at < slice.length) {
		const next = slice.indexOf("<", at);
		const textEnd = next === -1 ? slice.length : next;
		if (textEnd > at) {
			if (!spend(budget, textEnd - at)) {
				truncated = true;
				break;
			}
			write(slice.slice(at, textEnd));
			at = textEnd;
		}
		if (at >= slice.length) break;
		const tag = readTag(slice, at);
		if (tag === undefined) {
			const end = tagEnd(slice, at);
			if (!spend(budget, end - at)) {
				truncated = true;
				break;
			}
			at = end;
			continue;
		}
		const tagStart = at;
		at = tag.end;
		if (!spend(budget, tag.end - tagStart)) {
			truncated = true;
			break;
		}
		readTagAt(tag);
	}
	flushAnchor();
	flushRow();

	return { text: out.join(""), truncated };
}

/** Read `<title>` or the first `og:title` in one linear pass, whichever answers first. */
export function extractTitle(html: string): string {
	let at = 0;
	let og: string | undefined;
	let titleStart: number | undefined;
	let title: string | undefined;
	while (at < html.length) {
		const open = html.indexOf("<", at);
		if (open === -1) break;
		const tag = readTag(html, open);
		if (tag === undefined) {
			at = tagEnd(html, open);
			continue;
		}
		if (!tag.closing) {
			if (tag.name === "meta" && og === undefined) {
				if ((attributeValue(tag.attributes, "property") ?? "").toLowerCase() === "og:title") {
					og = attributeValue(tag.attributes, "content") ?? "";
				}
			} else if (tag.name === "title" && titleStart === undefined) {
				titleStart = tag.end;
			}
		} else if (tag.name === "title" && titleStart !== undefined && title === undefined) {
			title = html.slice(titleStart, open);
		}
		at = tag.end;
	}
	const preferred = og === undefined ? "" : decodeEntities(og).trim();
	if (preferred) return preferred;
	return title === undefined ? "" : stripTagsAndDecode(title).replace(/\s+/g, " ").trim();
}

/** What a caller may bound: a suite forces exhaustion, the product derives it from the input. */
export interface ExtractLimits {
	/** Steps the pass may spend; defaults to a linear multiple of the input's length. */
	maxSteps?: number;
}

/** A page as the pass read it: its title, its text, and whether the budget cut it. */
export interface ExtractedPage {
	title: string;
	text: string;
	truncated: boolean;
}

/** Turn an HTML document into a title and readable text. */
export function extractReadable(html: string, baseUrl: string, limits: ExtractLimits = {}): ExtractedPage {
	const budget: StepBudget = { steps: 0, max: limits.maxSteps ?? Math.max(MIN_STEPS, html.length * STEPS_PER_CHAR) };
	const title = extractTitle(html);
	const document = chromeFreeDocument(html, budget);
	const body = document.content.slice(document.start, document.end);
	let best: Span | undefined;
	for (const span of document.spans) {
		const start = Math.max(span.start - document.start, 0);
		const end = Math.min(span.end - document.start, body.length);
		if (end <= start) continue;
		if (!best || end - start > best.end - best.start) best = { start, end };
	}
	// Prefer a substantial <main>/<article>, but fall back to the whole body when
	// the largest one is only a fragment (for example a teaser or card list).
	const chosen = best && best.end - best.start >= body.length * 0.5 ? body.slice(best.start, best.end) : body;
	const converted = convertContent(chosen, baseUrl, budget);
	const truncated = document.truncated || converted.truncated;
	const text = collapse(decodeEntities(converted.text));
	return {
		title,
		text: truncated ? (text ? `${text}\n\n${TRUNCATED_SENTENCE}` : TRUNCATED_SENTENCE) : text,
		truncated,
	};
}

function collapse(text: string): string {
	return text
		.replace(/\r\n?/g, "\n")
		.split("\n")
		.map((line) => line.replace(/[ \t]+/g, " ").trim())
		.join("\n")
		.replace(/\n{3,}/g, "\n\n")
		.trim();
}

function resolveHref(href: string, base: string): string | undefined {
	const trimmed = decodeEntities(href).trim();
	if (!trimmed || trimmed.startsWith("#") || /^javascript:/i.test(trimmed) || /^mailto:/i.test(trimmed))
		return undefined;
	try {
		const url = new URL(trimmed, base);
		return url.protocol === "http:" || url.protocol === "https:" ? url.toString() : undefined;
	} catch {
		return undefined;
	}
}
