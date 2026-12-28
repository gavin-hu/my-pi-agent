/**
 * Raw HTML: which blocks start, which tags and attributes survive, what an inline tag may
 * carry, and where a block ends.
 */

import { describe, expect, test } from "bun:test";
import { renderMarkdown } from "./markdown.ts";
import { closesSuppressed, htmlBlockStart } from "./html-policy.ts";
import { sanitizeInlineTag } from "./raw-html.ts";
import { AT_ROOT, htmlBlock } from "../../../../fixtures/file-browse-view.ts";

describe("Markdown raw HTML", () => {
	test("renders an HTML block and balances it", () => {
		const html = renderMarkdown("<details>\n<summary>Show</summary>\n\nInside **bold**.\n\n</details>");
		expect(html).toContain("<details>");
		expect(html).toContain("<summary>Show</summary>");
		expect(html).toContain("<p>Inside <strong>bold</strong>.</p>");
		expect(html).toContain("</details>");
		expect(renderMarkdown("<div>\nunclosed")).toContain("unclosed</div>");
	});

	test("does not parse Markdown inside an HTML block", () => {
		const html = renderMarkdown("<div>\n**x**\n</div>");
		expect(html).toContain("**x**");
		expect(html).not.toContain("<strong>");
	});

	test("keeps a comment whole across a blank line, so its tail cannot leak", () => {
		// A comment ends at `-->`, not at the next blank line: a commented-out block used to lose its
		// close to the prose below it.
		expect(renderMarkdown("<!-- hidden\n\nnote\n\n-->")).toBe("");
		expect(renderMarkdown("<!-- hidden\n\nnote\n\n-->\n\ntext")).toContain("<p>text</p>");
		expect(renderMarkdown("<!-- hidden\n\nnote\n\n-->\n\ntext")).not.toContain("-->");
		// A definition inside one is text, not a definition.
		expect(renderMarkdown("<!--\n[p]: https://pi.dev\n\n-->\n\n[p]")).not.toContain("<a href");
	});

	test("accepts phrasing HTML in a paragraph and escapes a block tag there", () => {
		expect(renderMarkdown("press <kbd>Ctrl</kbd> + <kbd>C</kbd>")).toContain("press <kbd>Ctrl</kbd> + <kbd>C</kbd>");
		expect(renderMarkdown("x <b>bold</b> y")).toContain("x <b>bold</b> y");
		expect(renderMarkdown("text <div>x</div>")).toContain("text &lt;div&gt;x&lt;/div&gt;");
	});

	test("closes an unclosed inline tag at the end of its line", () => {
		expect(renderMarkdown("<b>bold")).toContain("<b>bold</b>");
	});

	test("keeps a raw heading and leaves a definition inside an HTML block literal", () => {
		const html = renderMarkdown("<h2>Raw</h2>\n\n# Markdown");
		expect(html).toContain("<h2>Raw</h2>");
		expect(html).toContain('<h1 id="markdown">Markdown</h1>');

		const definition = renderMarkdown("<pre>\n[p]: https://pi.dev\n</pre>\n\n[p]");
		expect(definition).toContain("[p]: https://pi.dev");
		expect(definition).not.toContain("<a href");
	});

	test("escapes all of it when raw HTML is disabled", () => {
		const html = renderMarkdown("<details>\n<summary>x</summary>\n</details>", "", { html: false });
		expect(html).toContain("&lt;details&gt;");
		expect(html).toContain("&lt;summary&gt;x&lt;/summary&gt;");
		expect(html).not.toContain("<details>");
	});
});

describe("raw HTML structure", () => {
	test("keeps an allowlisted element and its text", () => {
		expect(htmlBlock("<details>\n<summary>More</summary>\nplain\n</details>")).toContain("<details>");
		expect(htmlBlock("<details open>")).toBe("<details open></details>");
		expect(htmlBlock("<div id=top title='A &amp; B'>x</div>")).toBe('<div id="top" title="A &amp; B">x</div>');
	});

	test("drops class and style, event handlers, and unknown attributes", () => {
		expect(htmlBlock('<div class="bf-card__head" style="position:fixed">x</div>')).toBe("<div>x</div>");
		expect(htmlBlock("<span style='color:red'>x</span>")).toBe("<span>x</span>");
		expect(htmlBlock('<img src="a.png" onerror="alert(1)" onload=alert(2)>')).toBe(
			'<img class="md-img" src="/raw/a.png" alt="" loading="lazy" decoding="async">',
		);
		expect(htmlBlock('<div onclick="x" data-whatever="y">t</div>')).toBe("<div>t</div>");
	});

	test("re-emits void and self-closing elements", () => {
		expect(htmlBlock("<br>")).toBe("<br>");
		expect(htmlBlock("<hr/>")).toBe("<hr>");
		expect(htmlBlock("<wbr>")).toBe("<wbr>");
	});

	test("balances an unclosed element and drops a stray end tag", () => {
		expect(htmlBlock("<div><span>x")).toBe("<div><span>x</span></div>");
		expect(htmlBlock("<div>x</div></div>")).toBe("<div>x</div>");
		expect(htmlBlock("<div>x</section></div>")).toBe("<div>x</div>");
		expect(htmlBlock("<details><div>x</details>")).toBe("<details><div>x</div></details>");
	});

	test("drops comments, declarations, and processing instructions", () => {
		expect(htmlBlock("<!-- hidden -->")).toBe("");
		expect(htmlBlock("<!DOCTYPE html>")).toBe("");
		expect(htmlBlock("<?xml version='1.0'?>")).toBe("");
	});

	test("escapes a disallowed element and malformed markup instead of guessing", () => {
		expect(htmlBlock("<center>x</center>")).toBe("&lt;center&gt;x&lt;/center&gt;");
		expect(htmlBlock("<custom-tag a=1>")).toBe("&lt;custom-tag a=1&gt;");
		expect(htmlBlock('<a href="x"')).toBe('&lt;a href="x"');
		expect(htmlBlock("1 < 2")).toBe("1 &lt; 2");
		expect(htmlBlock("<3")).toBe("&lt;3");
	});

	test("keeps preformatted text inert and lets the browser decode references", () => {
		expect(htmlBlock("<pre><code>a < b & c</code></pre>")).toBe("<pre><code>a &lt; b & c</code></pre>");
		expect(htmlBlock("<p>AT&amp;T &copy;</p>")).toBe("<p>AT&amp;T &copy;</p>");
		expect(htmlBlock("<p>&lt;script&gt;</p>")).toBe("<p>&lt;script&gt;</p>");
	});

	test("lowercases tag and attribute names", () => {
		expect(htmlBlock("<DETAILS OPEN><SUMMARY>S</SUMMARY></DETAILS>")).toBe(
			"<details open><summary>S</summary></details>",
		);
	});
});

describe("raw HTML elements and attributes", () => {
	test("drops a suppressed element with its body, including an unclosed one", () => {
		expect(htmlBlock("<script>alert(1)</script>")).toBe("");
		expect(htmlBlock("<style>body{display:none}</style>")).toBe("");
		expect(htmlBlock('<svg><path d="M0 0"/></svg>')).toBe("");
		expect(htmlBlock("<iframe src='https://e'>x</iframe>")).toBe("");
		expect(htmlBlock("<template><b>x</b></template>")).toBe("");
		expect(htmlBlock("<svg>\n<path d='M0 0'/>")).toBe("");
	});

	test("resolves links and images through the shared URL policy", () => {
		expect(htmlBlock('<a href="docs/x.md">x</a>', { dir: "sub", base: "" })).toBe(
			'<a href="/view/sub/docs/x.md">x</a>',
		);
		expect(htmlBlock('<a href="#usage">x</a>')).toBe('<a href="#usage">x</a>');
		expect(htmlBlock('<a href="https://e">x</a>')).toBe(
			'<a href="https://e" target="_blank" rel="noopener noreferrer">x</a>',
		);
		expect(htmlBlock('<img src="i.png" alt="pic" width="20" height="10">', { dir: "docs", base: "" })).toBe(
			'<img class="md-img" src="/raw/docs/i.png" alt="pic" width="20" height="10" loading="lazy" decoding="async">',
		);
		expect(htmlBlock('<img src="i.png" alt="pic" title="t">')).toContain('title="t"');
	});

	test("degrades an unsafe or external image", () => {
		expect(htmlBlock('<a href="javascript:alert(1)">x</a>')).toBe("<a>x</a>");
		expect(htmlBlock('<img src="data:image/png;base64,AAA" alt="dot">')).toBe("dot");
		expect(htmlBlock('<img src="../../secret.png" alt="nope">')).toBe("nope");
		expect(htmlBlock('<img src="https://e/i.png" alt="badge">')).toBe(
			'<a href="https://e/i.png" target="_blank" rel="noopener noreferrer">badge</a>',
		);
		expect(htmlBlock('<img src="https://e/i.png">')).toContain(">https://e/i.png</a>");
	});

	test("cannot break out of an attribute value", () => {
		const html = htmlBlock(`<a href="a.md" title='x" onmouseover="alert(1)'>t</a>`);
		expect(html).toContain('title="x&quot; onmouseover=&quot;alert(1)"');
		expect(html).not.toContain('" onmouseover="');
	});

	test("takes the first duplicate attribute and decodes entities in values", () => {
		expect(htmlBlock('<a href="a.md" href="javascript:x">t</a>')).toBe('<a href="/view/a.md">t</a>');
		expect(htmlBlock('<a href="a&amp;b.md">t</a>')).toBe('<a href="/view/a%26b.md">t</a>');
	});

	test("keeps the table and list attributes it understands", () => {
		expect(htmlBlock('<td colspan="2" rowspan="3" style="x">c</td>')).toBe('<td colspan="2" rowspan="3">c</td>');
		expect(htmlBlock('<th scope="col" colspan="x">h</th>')).toBe('<th scope="col">h</th>');
		expect(htmlBlock('<th scope="evil">h</th>')).toBe("<th>h</th>");
		expect(htmlBlock('<ol start="3"><li value="7">x</li></ol>')).toBe('<ol start="3"><li value="7">x</li></ol>');
		expect(htmlBlock('<time datetime="2026-01-01">then</time>')).toBe('<time datetime="2026-01-01">then</time>');
	});
});

describe("inline HTML", () => {
	test("accepts phrasing tags and settles leftover opens", () => {
		const stack: string[] = [];
		expect(sanitizeInlineTag("<kbd>Ctrl</kbd>", 0, AT_ROOT, stack)).toEqual({ html: "<kbd>", end: 5 });
		expect(sanitizeInlineTag("<kbd>Ctrl</kbd>", 9, AT_ROOT, stack)).toEqual({ html: "</kbd>", end: 15 });
		expect(stack).toEqual([]);
	});

	test("declines block, unknown, and non-tag input", () => {
		expect(sanitizeInlineTag("<div>", 0, AT_ROOT, [])).toBeUndefined();
		expect(sanitizeInlineTag("<center>", 0, AT_ROOT, [])).toBeUndefined();
		expect(sanitizeInlineTag("<https://e>", 0, AT_ROOT, [])).toBeUndefined();
		expect(sanitizeInlineTag("x", 0, AT_ROOT, [])).toBeUndefined();
	});

	test("drops an inline suppressed element and an unmatched end tag", () => {
		expect(sanitizeInlineTag("a<script>x</script>b", 1, AT_ROOT, [])).toEqual({ html: "", end: 19 });
		expect(sanitizeInlineTag("a<!-- note -->b", 1, AT_ROOT, [])).toEqual({ html: "", end: 14 });
		expect(sanitizeInlineTag("</b>", 0, AT_ROOT, [])).toEqual({ html: "", end: 4 });
	});
});

describe("HTML block detection", () => {
	test("recognizes allowed blocks, suppressed blocks, and comments", () => {
		expect(htmlBlockStart("<details>")).toEqual({ kind: "html" });
		expect(htmlBlockStart("</details>")).toEqual({ kind: "html" });
		expect(htmlBlockStart("  <table>")).toEqual({ kind: "html" });
		expect(htmlBlockStart("<!-- note -->")).toEqual({ kind: "html" });
		expect(htmlBlockStart("<script>")).toEqual({ kind: "suppressed", name: "script" });
		expect(htmlBlockStart("</svg>")).toEqual({ kind: "suppressed", name: "svg" });
	});

	test("leaves phrasing tags, indented code, and text alone", () => {
		expect(htmlBlockStart("<kbd>Ctrl</kbd>")).toBeUndefined();
		expect(htmlBlockStart("    <details>")).toBeUndefined();
		expect(htmlBlockStart("text <details>")).toBeUndefined();
	});

	test("finds the close of a suppressed element", () => {
		expect(closesSuppressed("</script>", "script")).toBe(true);
		expect(closesSuppressed("</SCRIPT >", "script")).toBe(true);
		expect(closesSuppressed("</style>", "script")).toBe(false);
	});
});
