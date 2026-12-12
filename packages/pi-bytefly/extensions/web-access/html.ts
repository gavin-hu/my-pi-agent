/**
 * HTML scanning and entity decoding shared by both halves of web-access.
 *
 * `web_fetch` decodes entities while turning HTML into readable text and scans the
 * document once with a cursor, and `web_search` decodes them in provider snippets.
 * The scanner lives here because the two halves do not import each other.
 *
 * It is a cursor, never a pattern. A tag's attribute span answered to
 * `(?:"[^"]*"|'[^']*'|[^>])*`, whose two star-quantified branches overlap on a `"`:
 * a failing match over a quote flood backtracked exponentially and held the main
 * thread for hours (#1199). {@link tagEnd} walks a tag once, quote-aware, so the
 * work one document costs is linear in its length and nothing can re-scan a start
 * position.
 */

const NAMED_ENTITIES: Record<string, string> = {
	amp: "&",
	lt: "<",
	gt: ">",
	quot: '"',
	apos: "'",
	nbsp: " ",
	hellip: "…",
	mdash: "—",
	ndash: "–",
};

/** One tag the cursor read: its name, the attribute text, and where it ended. */
export interface ScannedTag {
	/** Lowercased tag name. */
	name: string;
	/** Whether this was a closing tag (`</name>`). */
	closing: boolean;
	/** Whether the tag ended with `/>`. */
	selfClosing: boolean;
	/** The raw text between the name and the final `>`. */
	attributes: string;
	/** Index just past the tag's `>`, or the string's end when it never closes. */
	end: number;
}

function isSpace(ch: string): boolean {
	return ch === " " || ch === "\t" || ch === "\n" || ch === "\r" || ch === "\f";
}

function isNameStart(ch: string): boolean {
	const code = ch.charCodeAt(0);
	return (code >= 65 && code <= 90) || (code >= 97 && code <= 122);
}

function isNameChar(ch: string): boolean {
	const code = ch.charCodeAt(0);
	return (
		(code >= 65 && code <= 90) ||
		(code >= 97 && code <= 122) ||
		(code >= 48 && code <= 57) ||
		code === 58 ||
		code === 45 ||
		code === 95
	);
}

/**
 * The index just past the tag that starts at `at`, or the string's end.
 *
 * A `>` inside a quoted value does not end the tag; a comment ends at `-->` and a
 * CDATA section at `]]>`. One forward walk, so an unterminated construct costs the
 * rest of the string once rather than a re-scan per opening.
 */
export function tagEnd(html: string, at: number): number {
	if (html.startsWith("<!--", at)) {
		const close = html.indexOf("-->", at + 4);
		return close === -1 ? html.length : close + 3;
	}
	if (html.startsWith("<![CDATA[", at)) {
		const close = html.indexOf("]]>", at + 9);
		return close === -1 ? html.length : close + 3;
	}
	let quote = "";
	for (let i = at + 1; i < html.length; i += 1) {
		const ch = html[i];
		if (quote !== "") {
			if (ch === quote) quote = "";
			continue;
		}
		if (ch === '"' || ch === "'") quote = ch;
		else if (ch === ">") return i + 1;
	}
	return html.length;
}

/**
 * Read the tag that starts at `at`, or `undefined` when the `<` opens no tag.
 *
 * A declaration, a comment, a CDATA section, and a processing instruction are not
 * tags; a caller that must skip one asks {@link tagEnd} how far it runs.
 */
export function readTag(html: string, at: number): ScannedTag | undefined {
	if (html[at] !== "<") return undefined;
	const end = tagEnd(html, at);
	const terminated = html[end - 1] === ">";
	let i = at + 1;
	let closing = false;
	if (html[i] === "/") {
		closing = true;
		i += 1;
	}
	const first = html[i];
	if (first === undefined || first === "!" || first === "?" || !isNameStart(first)) return undefined;
	const start = i;
	while (i < html.length && isNameChar(html[i])) i += 1;
	const name = html.slice(start, i).toLowerCase();
	const attributes = html.slice(i, terminated ? end - 1 : end);
	return { name, closing, selfClosing: attributes.trimEnd().endsWith("/"), attributes, end };
}

/**
 * The value of `name` in one tag's attribute text, or `undefined`.
 *
 * Quoted values are read whole, so a `>` inside one never ends the tag; an
 * unquoted value ends at whitespace or the tag's `>`. One scan per call.
 */
export function attributeValue(attributes: string, name: string): string | undefined {
	const wanted = name.toLowerCase();
	let i = 0;
	while (i < attributes.length) {
		while (i < attributes.length && (isSpace(attributes[i]) || attributes[i] === "/")) i += 1;
		const start = i;
		while (i < attributes.length && !isSpace(attributes[i]) && attributes[i] !== "=" && attributes[i] !== ">") {
			i += 1;
		}
		const found = attributes.slice(start, i).toLowerCase();
		while (i < attributes.length && isSpace(attributes[i])) i += 1;
		if (attributes[i] !== "=") continue;
		i += 1;
		while (i < attributes.length && isSpace(attributes[i])) i += 1;
		const quote = attributes[i];
		if (quote === '"' || quote === "'") {
			const close = attributes.indexOf(quote, i + 1);
			const value = attributes.slice(i + 1, close === -1 ? attributes.length : close);
			i = close === -1 ? attributes.length : close + 1;
			if (found === wanted) return value;
			continue;
		}
		const valueStart = i;
		while (i < attributes.length && !isSpace(attributes[i]) && attributes[i] !== ">") i += 1;
		if (found === wanted) return attributes.slice(valueStart, i);
	}
	return undefined;
}

/** Collapse a run of inline text: one line, no edges. */
export function inlineText(text: string): string {
	return text.replace(/\s+/g, " ").trim();
}

/** Strip tags (replacing each with `separator`) and decode entities. */
export function stripTagsAndDecode(html: string, separator = ""): string {
	const out: string[] = [];
	let at = 0;
	while (at < html.length) {
		const open = html.indexOf("<", at);
		if (open === -1) {
			out.push(html.slice(at));
			break;
		}
		out.push(html.slice(at, open));
		const end = tagEnd(html, open);
		if (html[end - 1] !== ">") {
			// A `<` that opens nothing is text, and the walk moves past it rather than
			// swallowing the rest of the string.
			out.push("<");
			at = open + 1;
			continue;
		}
		out.push(separator);
		at = end;
	}
	return decodeEntities(out.join(""));
}

/** Decode named and numeric HTML entities. Unknown entities are left as-is. */
export function decodeEntities(input: string): string {
	return input.replace(/&(#x?[0-9a-fA-F]+|[a-zA-Z][a-zA-Z0-9]*);/g, (match, body: string) => {
		if (body.startsWith("#")) {
			const hex = body[1] === "x" || body[1] === "X";
			const code = Number.parseInt(body.slice(hex ? 2 : 1), hex ? 16 : 10);
			if (!Number.isFinite(code) || code < 0 || code > 0x10ffff) return match;
			try {
				return String.fromCodePoint(code);
			} catch {
				return match;
			}
		}
		return NAMED_ENTITIES[body.toLowerCase()] ?? match;
	});
}
