/**
 * The browse page's HTML policy: which elements are re-emitted, which are dropped with their
 * bodies, and where a raw block starts and ends.
 *
 * The sanitizer (`raw-html.ts`) implements this policy; keeping the policy tables and block
 * predicates here lets the Markdown walk ask the same questions without importing the parser.
 */

/** Elements re-emitted with sanitized attributes. */
export const BLOCK_ELEMENTS: ReadonlySet<string> = new Set([
	"details",
	"summary",
	"div",
	"p",
	"h1",
	"h2",
	"h3",
	"h4",
	"h5",
	"h6",
	"ul",
	"ol",
	"li",
	"dl",
	"dt",
	"dd",
	"blockquote",
	"pre",
	"table",
	"thead",
	"tbody",
	"tfoot",
	"tr",
	"th",
	"td",
	"caption",
	"figure",
	"figcaption",
	"section",
	"article",
	"aside",
	"header",
	"footer",
	"nav",
	"hr",
]);

/** Elements accepted inside a line of Markdown, never as a block start. */
export const PHRASING_ELEMENTS: ReadonlySet<string> = new Set([
	"a",
	"abbr",
	"b",
	"br",
	"cite",
	"code",
	"del",
	"em",
	"i",
	"img",
	"ins",
	"kbd",
	"mark",
	"q",
	"s",
	"samp",
	"small",
	"span",
	"strong",
	"sub",
	"sup",
	"time",
	"u",
	"var",
	"wbr",
]);

/** Every element the sanitizer may emit. */
export const ALLOWED_ELEMENTS: ReadonlySet<string> = new Set([...BLOCK_ELEMENTS, ...PHRASING_ELEMENTS]);

/** Elements whose whole body is dropped: they are never meaningful as text. */
export const SUPPRESSED_ELEMENTS: ReadonlySet<string> = new Set([
	"applet",
	"audio",
	"base",
	"button",
	"canvas",
	"embed",
	"form",
	"frame",
	"frameset",
	"iframe",
	"link",
	"marquee",
	"math",
	"meta",
	"noscript",
	"object",
	"param",
	"picture",
	"portal",
	"script",
	"select",
	"source",
	"style",
	"svg",
	"template",
	"textarea",
	"title",
	"track",
	"video",
]);

export const VOID_ELEMENTS: ReadonlySet<string> = new Set([
	"area",
	"br",
	"col",
	"hr",
	"img",
	"input",
	"link",
	"meta",
	"source",
	"track",
	"wbr",
]);

const BLOCK_OPEN = /^ {0,3}<(\/?)([a-zA-Z][a-zA-Z0-9-]*)/;
const COMMENT_OPEN = /^ {0,3}<!--/;
const DECLARATION_OPEN = /^ {0,3}<[!?]/;

/** Where a line starts an HTML block, and whether that block's body is suppressed. */
export type HtmlBlockStart = { kind: "html" } | { kind: "suppressed"; name: string };

/**
 * Whether `line` opens an HTML comment: the one block that runs to its own close tag and not to the
 * next blank line, so a commented-out section cannot leak its tail into the page as text.
 */
export function opensComment(line: string): boolean {
	return COMMENT_OPEN.test(line);
}

/** Whether `line` carries the close of a comment. */
export function closesComment(line: string): boolean {
	return line.includes("-->");
}

/** Where `line` opens an HTML block, if it does. */
export function htmlBlockStart(line: string): HtmlBlockStart | undefined {
	if (COMMENT_OPEN.test(line) || DECLARATION_OPEN.test(line)) return { kind: "html" };
	const match = BLOCK_OPEN.exec(line);
	if (match === null) return undefined;
	const name = match[2].toLowerCase();
	if (SUPPRESSED_ELEMENTS.has(name)) return { kind: "suppressed", name };
	if (BLOCK_ELEMENTS.has(name)) return { kind: "html" };
	return undefined;
}

/** True when `line` closes the suppressed element `name`. */
export function closesSuppressed(line: string, name: string): boolean {
	// `name` came from a tag name, so it cannot carry regex metacharacters.
	return new RegExp(`</${name}\\s*>`, "i").test(line);
}
