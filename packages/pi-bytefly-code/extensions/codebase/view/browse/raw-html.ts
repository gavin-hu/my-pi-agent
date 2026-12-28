/**
 * Sanitized raw HTML for the rendered Markdown view.
 *
 * The policy tables live in `html-policy.ts`: this module parses a tag strictly, rebuilds an
 * allowlisted tag from its parsed name plus an attribute allowlist, and escapes every value
 * again. It never copies source markup into the page.
 *
 * `style` and `class` are never emitted: the page allows no inline styles and a
 * `style` attribute could position over the chrome, while `class` could target
 * the page's own `bf-*` selectors. Text nodes keep their `&`: an HTML block's
 * references are decoded by the browser, so `&copy;` in the source still renders
 * as ©, while `<` and `>` are escaped and cannot become markup. Elements are
 * balanced through a shared `HtmlSink` so an unclosed `<div>` cannot swallow the
 * page footer; an entry opened in one block and closed in a later one is exactly
 * how `<details>` wraps Markdown.
 */

import { escapeHtml } from "@gavin-hu/pi-bytefly/lib/base/escape.ts";
import { emitImage, emitImageLink, EXTERNAL_ATTRS } from "./emit.ts";
import { decodeAttributeEntities } from "./entities.ts";
import {
	ALLOWED_ELEMENTS,
	PHRASING_ELEMENTS,
	SUPPRESSED_ELEMENTS,
	VOID_ELEMENTS,
} from "./html-policy.ts";
import { type LinkBase, resolveImage, resolveLink } from "./urls.ts";

/** Open elements, in document order, shared by every HTML block in a document. */
export interface HtmlSink {
	stack: string[];
}

interface RawAttribute {
	name: string;
	value: string;
}

interface RawTag {
	kind: "tag" | "comment" | "declaration";
	name: string;
	end: boolean;
	selfClosing: boolean;
	attrs: RawAttribute[];
	/** Index just past the construct. */
	next: number;
}

/** The per-document balancing state for HTML blocks. */
export function createHtmlSink(): HtmlSink {
	return { stack: [] };
}

/** Close whatever a document's HTML blocks left open, in reverse order. */
export function closeHtmlSink(sink: HtmlSink): string {
	return closeTo(sink.stack, 0);
}

/** Close a local inline stack, in reverse order. */
export function closeInlineTags(stack: string[]): string {
	return closeTo(stack, 0);
}

const TAG_NAME = /^[a-zA-Z][a-zA-Z0-9-]*/;
const ATTR_NAME = /^[a-zA-Z_:][a-zA-Z0-9_.:-]*/;

/** Sanitize one HTML block, emitting text and allowlisted tags into `sink`. */
export function sanitizeHtmlBlock(source: string, linkBase: LinkBase, sink: HtmlSink): string {
	let out = "";
	let i = 0;
	while (i < source.length) {
		const open = source.indexOf("<", i);
		if (open === -1) {
			out += escapeText(source.slice(i));
			break;
		}
		out += escapeText(source.slice(i, open));
		const tag = parseRawTag(source, open);
		if (tag === undefined) {
			out += "&lt;";
			i = open + 1;
			continue;
		}
		i = tag.next;
		if (tag.kind !== "tag") continue;
		if (SUPPRESSED_ELEMENTS.has(tag.name)) {
			i = skipSuppressed(source, i, tag);
			continue;
		}
		if (!ALLOWED_ELEMENTS.has(tag.name)) {
			out += escapeHtml(source.slice(open, tag.next));
			continue;
		}
		if (tag.end) {
			out += closeTo(sink.stack, sink.stack.lastIndexOf(tag.name));
			continue;
		}
		out += tag.name === "img" ? sanitizeImage(tag, linkBase) : sanitizeOpenTag(tag, linkBase);
		if (tag.name !== "img" && !VOID_ELEMENTS.has(tag.name) && !tag.selfClosing) sink.stack.push(tag.name);
	}
	return out;
}

/**
 * Sanitize one tag inside a line of Markdown. Returns `undefined` when the tag is
 * not HTML this renderer accepts, so the caller falls back to escaping the `<`.
 * `stack` is local to a single inline run, so an unclosed phrasing tag is closed
 * at the end of the line rather than leaking into the next block.
 */
export function sanitizeInlineTag(
	source: string,
	start: number,
	linkBase: LinkBase,
	stack: string[],
): { html: string; end: number } | undefined {
	const tag = parseRawTag(source, start);
	if (tag === undefined) return undefined;
	if (tag.kind === "comment") return { html: "", end: tag.next };
	if (tag.kind === "declaration") return undefined;
	if (SUPPRESSED_ELEMENTS.has(tag.name)) return { html: "", end: skipSuppressed(source, tag.next, tag) };
	if (!ALLOWED_ELEMENTS.has(tag.name) || !PHRASING_ELEMENTS.has(tag.name)) return undefined;
	if (tag.end) return { html: closeTo(stack, stack.lastIndexOf(tag.name)), end: tag.next };
	const html = tag.name === "img" ? sanitizeImage(tag, linkBase) : sanitizeOpenTag(tag, linkBase);
	if (tag.name !== "img" && !VOID_ELEMENTS.has(tag.name) && !tag.selfClosing) stack.push(tag.name);
	return { html, end: tag.next };
}

function isSpace(char: string): boolean {
	return char === " " || char === "\t" || char === "\n" || char === "\r" || char === "\f";
}

/** Escape a text node, keeping `&` so the browser still decodes a source reference. */
function escapeText(value: string): string {
	return value.replace(/[<>]/g, (char) => (char === "<" ? "&lt;" : "&gt;"));
}

/** Match `pattern` at `index`, returning the matched text or `undefined`. */
function matchAt(pattern: RegExp, source: string, index: number): string | undefined {
	const match = pattern.exec(source.slice(index));
	return match === null ? undefined : match[0];
}

/**
 * Parse a tag, comment, or declaration starting at `start`. Anything outside the
 * strict grammar returns `undefined`, which the caller turns back into text, so a
 * malformed tag is never half-interpreted.
 */
function parseRawTag(source: string, start: number): RawTag | undefined {
	if (source[start] !== "<") return undefined;
	if (source.startsWith("<!--", start)) {
		const close = source.indexOf("-->", start + 4);
		return {
			kind: "comment",
			name: "",
			end: false,
			selfClosing: false,
			attrs: [],
			next: close === -1 ? source.length : close + 3,
		};
	}
	if (source[start + 1] === "!" || source[start + 1] === "?") {
		const close = source.indexOf(">", start + 2);
		return {
			kind: "declaration",
			name: "",
			end: false,
			selfClosing: false,
			attrs: [],
			next: close === -1 ? source.length : close + 1,
		};
	}
	let i = start + 1;
	const end = source[i] === "/";
	if (end) i++;
	const name = matchAt(TAG_NAME, source, i);
	if (name === undefined) return undefined;
	i += name.length;
	const attrs: RawAttribute[] = [];
	let selfClosing = false;
	for (;;) {
		while (i < source.length && isSpace(source[i])) i++;
		if (i >= source.length) return undefined;
		if (source[i] === ">") {
			i++;
			break;
		}
		if (source[i] === "/" && source[i + 1] === ">") {
			selfClosing = true;
			i += 2;
			break;
		}
		if (end) return undefined;
		const attribute = matchAt(ATTR_NAME, source, i);
		if (attribute === undefined) return undefined;
		i += attribute.length;
		while (i < source.length && isSpace(source[i])) i++;
		let value = "";
		if (source[i] === "=") {
			i++;
			while (i < source.length && isSpace(source[i])) i++;
			const quote = source[i];
			if (quote === '"' || quote === "'") {
				const close = source.indexOf(quote, i + 1);
				if (close === -1) return undefined;
				value = source.slice(i + 1, close);
				i = close + 1;
			} else {
				const from = i;
				while (i < source.length && !isSpace(source[i]) && source[i] !== ">") i++;
				value = source.slice(from, i);
			}
		}
		attrs.push({ name: attribute.toLowerCase(), value });
	}
	return { kind: "tag", name: name.toLowerCase(), end, selfClosing, attrs, next: i };
}

/** Decode the five XML references and numeric ones inside an attribute value. */
function decodeAttribute(value: string): string {
	return decodeAttributeEntities(value);
}

/** The first value for `name`, decoded, so a duplicate attribute cannot override it. */
function attribute(tag: RawTag, name: string): string | undefined {
	const found = tag.attrs.find((candidate) => candidate.name === name);
	return found === undefined ? undefined : decodeAttribute(found.value);
}

function numeric(value: string | undefined): string | undefined {
	return value !== undefined && /^\d{1,5}$/.test(value) ? value : undefined;
}

/** Close `stack` down to `depth`, in reverse order; a negative depth drops a stray end tag. */
function closeTo(stack: string[], depth: number): string {
	if (depth < 0) return "";
	let out = "";
	while (stack.length > depth) {
		const open = stack.pop();
		if (open !== undefined) out += `</${open}>`;
	}
	return out;
}

/**
 * Skip a suppressed element's body. The scan is deliberately simple: the first
 * matching close tag wins, which is enough for `<script>`/`<style>`/`<svg>` bodies
 * and, if the close is missing, drops the rest of the block rather than guessing.
 */
function skipSuppressed(source: string, from: number, tag: RawTag): number {
	if (tag.selfClosing) return from;
	const match = new RegExp(`</${tag.name}\\s*>`, "i").exec(source.slice(from));
	if (match === null) return source.length;
	return from + match.index + match[0].length;
}

/** Rebuild an allowlisted start tag from its parsed name and allowed attributes. */
function sanitizeOpenTag(tag: RawTag, linkBase: LinkBase): string {
	const out: string[] = [];
	const id = attribute(tag, "id");
	if (id !== undefined && id !== "") out.push(` id="${escapeHtml(id)}"`);
	const title = attribute(tag, "title");
	if (title !== undefined) out.push(` title="${escapeHtml(title)}"`);
	switch (tag.name) {
		case "a": {
			const href = attribute(tag, "href");
			const target = href === undefined ? undefined : resolveLink(href, linkBase);
			if (target !== undefined) {
				out.push(` href="${escapeHtml(target.href)}"`);
				if (target.external) out.push(EXTERNAL_ATTRS);
			}
			break;
		}
		case "details": {
			if (tag.attrs.some((candidate) => candidate.name === "open")) out.push(" open");
			break;
		}
		case "ol": {
			const start = numeric(attribute(tag, "start"));
			if (start !== undefined) out.push(` start="${start}"`);
			break;
		}
		case "li": {
			const value = numeric(attribute(tag, "value"));
			if (value !== undefined) out.push(` value="${value}"`);
			break;
		}
		case "th":
		case "td": {
			const colspan = numeric(attribute(tag, "colspan"));
			if (colspan !== undefined) out.push(` colspan="${colspan}"`);
			const rowspan = numeric(attribute(tag, "rowspan"));
			if (rowspan !== undefined) out.push(` rowspan="${rowspan}"`);
			if (tag.name === "th") {
				const scope = attribute(tag, "scope");
				if (scope !== undefined && /^(?:row|col|rowgroup|colgroup)$/.test(scope)) out.push(` scope="${scope}"`);
			}
			break;
		}
		case "time": {
			const datetime = attribute(tag, "datetime");
			if (datetime !== undefined) out.push(` datetime="${escapeHtml(datetime)}"`);
			break;
		}
	}
	return `<${tag.name}${out.join("")}>`;
}

/**
 * Emit an `<img>` from its allowed attributes. An external `src` becomes a link
 * (the page CSP forbids remote images), and an unresolvable one leaves the alt
 * text, so a broken badge is still readable.
 */
function sanitizeImage(tag: RawTag, linkBase: LinkBase): string {
	const alt = attribute(tag, "alt") ?? "";
	const src = attribute(tag, "src");
	const target = src === undefined ? undefined : resolveImage(src, linkBase);
	if (target === undefined) return alt === "" ? "" : escapeHtml(alt);
	if (!target.image) return emitImageLink(target.href, alt === "" ? target.href : alt);
	// The element is `emit.ts`'s, so an `<img>` written as HTML and the same one written as
	// Markdown are the same element, down to the lazy decoding.
	return emitImage({
		href: target.href,
		alt,
		title: attribute(tag, "title"),
		width: numeric(attribute(tag, "width")),
		height: numeric(attribute(tag, "height")),
	});
}
