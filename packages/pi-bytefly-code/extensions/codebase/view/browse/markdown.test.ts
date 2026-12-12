/**
 * Inline Markdown, the character references it resolves, what it refuses — and the one
 * emitter it shares with the raw-HTML renderer beside it.
 */

import { describe, expect, test } from "bun:test";
import { renderMarkdown, renderMarkdownDocument } from "./markdown.ts";
import { htmlBlock } from "../../../../../../test/helpers/file-browse-view.ts";

describe("Markdown inline", () => {
	test("renders code spans, emphasis, and strikethrough", () => {
		expect(renderMarkdown("`a < b`")).toContain("<code>a &lt; b</code>");
		const html = renderMarkdown("**bold** *italic* ~~gone~~");
		expect(html).toContain("<strong>bold</strong>");
		expect(html).toContain("<em>italic</em>");
		expect(html).toContain("<del>gone</del>");
	});

	test("does not emphasize intraword underscores", () => {
		expect(renderMarkdown("foo_bar_baz")).toContain("foo_bar_baz");
		expect(renderMarkdown("foo_bar_baz")).not.toContain("<em>");
	});

	test("reads a triple delimiter as bold italic, and never emphasises inside a word", () => {
		expect(renderMarkdown("***x***")).toContain("<strong><em>x</em></strong>");
		expect(renderMarkdown("***x***")).not.toContain("*");
		// The `**`/`__` branch kept none of the boundary rules its single-delimiter neighbour applies.
		expect(renderMarkdown("a__b__c")).toContain("a__b__c");
		expect(renderMarkdown("a__b__c")).not.toContain("<strong>");
		expect(renderMarkdown("_x_")).toContain("<em>x</em>");
		expect(renderMarkdown("**a *b* c**")).toContain("<strong>a <em>b</em> c</strong>");
	});

	test("renders safe links and rewrites local ones", () => {
		expect(renderMarkdown("[x](https://example.com)")).toContain(
			'<a href="https://example.com" target="_blank" rel="noopener noreferrer">x</a>',
		);
		expect(renderMarkdown("[x](mailto:a@b.c)")).toContain('<a href="mailto:a@b.c">x</a>');
		expect(renderMarkdown("[x](a.md)")).toContain('<a href="/view/a.md">x</a>');
		expect(renderMarkdown("[x](#anchor)")).toContain('<a href="#anchor">x</a>');
		expect(renderMarkdown('[x](a.md "title")')).toContain('<a href="/view/a.md" title="title">x</a>');
	});

	test("resolves reference links, shortcut references, and reference images", () => {
		const html = renderMarkdown('See [pi][p] and [docs][].\n\n[p]: https://pi.dev\n[docs]: /guide "Guide"');
		expect(html).toContain('<a href="https://pi.dev" target="_blank" rel="noopener noreferrer">pi</a>');
		expect(html).toContain('<a href="/view/guide" title="Guide">docs</a>');
		expect(html).not.toContain("[p]:");
		expect(html).not.toContain("[docs]:");

		expect(renderMarkdown("see [Pi Store]\n\n[pi   store]: https://pi.dev")).toContain(
			'<a href="https://pi.dev" target="_blank" rel="noopener noreferrer">Pi Store</a>',
		);
		expect(renderMarkdown("![logo][l]\n\n[l]: img/a.png")).toContain(
			'<img class="md-img" src="/raw/img/a.png" alt="logo"',
		);
	});

	test("leaves an unresolved reference as text and does not read one out of a fence", () => {
		expect(renderMarkdown("[x][nope]")).toContain("[x][nope]");
		const fenced = renderMarkdown("```\n[p]: https://pi.dev\n```");
		expect(fenced).toContain("[p]: https://pi.dev");
		expect(fenced).not.toContain("<a href");
	});

	test("drops unsafe link schemes to plain text", () => {
		const script = renderMarkdown("[x](javascript:alert(1))");
		expect(script).toContain(">x<");
		expect(script).not.toContain("href");
		const data = renderMarkdown("[x](data:text/html,<script>)");
		expect(data).not.toContain("href");
	});

	test("renders angle and bare autolinks, but not a bare scheme or a code span", () => {
		expect(renderMarkdown("<https://example.com>")).toContain(
			'<a href="https://example.com" target="_blank" rel="noopener noreferrer">https://example.com</a>',
		);

		const link = (href: string, label: string) =>
			`<a href="${href}" target="_blank" rel="noopener noreferrer">${label}</a>`;
		expect(renderMarkdown("see https://discord.com/invite/abc now")).toContain(
			link("https://discord.com/invite/abc", "https://discord.com/invite/abc"),
		);
		expect(renderMarkdown("www.example.com/path")).toContain(
			link("http://www.example.com/path", "www.example.com/path"),
		);
		expect(renderMarkdown("(see https://example.com/a).")).toContain(
			link("https://example.com/a", "https://example.com/a"),
		);
		expect(renderMarkdown("https://localhost:8080")).not.toContain("<a ");
		expect(renderMarkdown("xhttps://example.com")).not.toContain("<a ");
		expect(renderMarkdown("`https://example.com`")).toContain("<code>https://example.com</code>");
	});

	test("resolves relative links and images, and drops an escaping image", () => {
		expect(renderMarkdown("[x](other.md)", "docs/sub")).toContain('<a href="/view/docs/sub/other.md">x</a>');
		expect(renderMarkdown("![i](i.png)", "docs")).toContain('<img class="md-img" src="/raw/docs/i.png"');
		expect(renderMarkdown("![i](</img/a b.png>)", "docs")).toContain('src="/raw/img/a%20b.png"');
		expect(renderMarkdown("![i](../../secret.png)", "docs")).not.toContain("<img");
		expect(renderMarkdown("![i](../secret.png)")).not.toContain("<img");
	});

	test("renders an external image as a link", () => {
		expect(renderMarkdown("![i](https://example.com/i.png)")).toContain(
			'<a href="https://example.com/i.png" target="_blank" rel="noopener noreferrer">i</a>',
		);
	});
});

describe("Markdown character references", () => {
	test("decodes numeric and named references as literal text", () => {
		expect(renderMarkdown("AT&amp;T and &copy;")).toContain("AT&amp;T and ©");
		expect(renderMarkdown("&#65;&#x42; &#x1F600;")).toContain("AB 😀");
	});

	test("does not let a reference become markup", () => {
		const html = renderMarkdown("&#42;x&#42; and &#35; heading");
		expect(html).toContain("*x* and # heading");
		expect(html).not.toContain("<em>");
	});

	test("keeps an unknown or invalid reference literal", () => {
		expect(renderMarkdown("&foo;")).toContain("&amp;foo;");
		expect(renderMarkdown("&toString; &constructor;")).toContain("&amp;toString; &amp;constructor;");
		expect(renderMarkdown("&#xD800; &#1114112;")).toContain("\uFFFD \uFFFD");
	});

	test("leaves a reference in a code span undecoded", () => {
		expect(renderMarkdown("`&amp;`")).toContain("<code>&amp;amp;</code>");
	});
});

describe("Markdown safety", () => {
	test("suppresses a script block, and escapes it when html is off", () => {
		expect(renderMarkdown("<script>alert(1)</script>")).toBe("");
		const escaped = renderMarkdown("<script>alert(1)</script>", "", { html: false });
		expect(escaped).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
		expect(escaped).not.toContain("<script>");
	});

	test("sanitizes an image inside a link label", () => {
		const html = renderMarkdown("[<img src=x onerror=alert(1)>](https://e)");
		expect(html).toContain('<img class="md-img" src="/raw/x" alt=""');
		expect(html).not.toContain("onerror");
		expect(renderMarkdown("[<img src=x onerror=alert(1)>](https://e)", "", { html: false })).toContain(
			"&lt;img src=x onerror=alert(1)&gt;",
		);
	});

	test("handles CRLF and empty input", () => {
		const html = renderMarkdown("# a\r\n\r\nb");
		expect(html).toContain('<h1 id="a">a</h1>');
		expect(html).toContain("<p>b</p>");
		expect(renderMarkdown("")).toBe("");
	});
});

describe("one emitter for both renderers", () => {
	test("builds the same anchor from Markdown and from raw HTML", () => {
		// The two renderers reach a link by different paths and must carry the same facts:
		// the rel attributes and the escaping are `emit.ts`'s, not each writer's. Attribute
		// order is the document's, since the sanitizer rewrites a tag the author wrote.
		const rel = 'target="_blank" rel="noopener noreferrer"';
		for (const html of [
			renderMarkdown('[x](https://e "t")'),
			htmlBlock('<p><a href="https://e" title="t">x</a></p>'),
		]) {
			expect(html).toContain('href="https://e"');
			expect(html).toContain('title="t"');
			expect(html).toContain(rel);
			// Once, and only on the external anchor.
			expect(html.split(rel)).toHaveLength(2);
		}
		// A mailto is external in the URL sense and not in the tab sense.
		expect(renderMarkdown("[m](mailto:a@b.c)")).toContain('<a href="mailto:a@b.c">m</a>');
		expect(htmlBlock('<p><a href="mailto:a@b.c">m</a></p>')).toContain('<a href="mailto:a@b.c">m</a>');
	});

	test("builds the same image from Markdown and from raw HTML", () => {
		const image = '<img class="md-img" src="/raw/i.png" alt="pic" title="t" loading="lazy" decoding="async">';
		expect(renderMarkdown('![pic](i.png "t")')).toContain(image);
		expect(htmlBlock('<p><img src="i.png" alt="pic" title="t"></p>')).toContain(image);
		// A remote image is a link in both: the page's CSP forbids it either way.
		const link = '<a href="https://e/i.png" target="_blank" rel="noopener noreferrer">b</a>';
		expect(renderMarkdown("![b](https://e/i.png)")).toContain(link);
		expect(htmlBlock('<p><img src="https://e/i.png" alt="b"></p>')).toContain(link);
	});
});

describe("a line is not a width", () => {
	const long = "x".repeat(5000);

	test("writes a source line whole in a paragraph, a table cell and a list item", () => {
		// The renderer is handed no width and folds nothing: a row that does not fit is CSS's
		// question, and this half must not answer it with a break or an ellipsis.
		for (const source of [long, `| a |\n|---|\n| ${long} |`, `- ${long}`]) {
			const html = renderMarkdown(source);
			expect(html.split(long)).toHaveLength(2);
			expect(html).not.toContain("…");
		}
	});

	test("writes a setext heading's text whole, in its body and in the id it anchors", () => {
		const html = renderMarkdown(`Title ${long}\n=====`);
		expect(html).toContain(`<h1 id="title-${long}">Title ${long}</h1>`);
		expect(html).not.toContain("…");
	});

	test("keeps every line of a fence, so the highlighter cannot fold two rows into one", () => {
		const body = Array.from({ length: 40 }, (_, index) => `const value${index} = ${index};`);
		const html = renderMarkdown(["```js", ...body, "```"].join("\n"));
		expect(html.split("\n")).toHaveLength(40);
		expect(html).toContain("value39");
	});
});

describe("the headings a document renders", () => {
	test("lists every heading with the id its own html carries, at the level it was written", () => {
		// The outline reads this list rather than parsing the fragment: one pass writes an id and
		// reports it, so a link and its target cannot disagree.
		const { html, headings } = renderMarkdownDocument("# One\n\ntext\n\n## Two\n\n### Three\n");
		expect(headings.map((heading) => [heading.level, heading.id, heading.text])).toEqual([
			[1, "one", "One"],
			[2, "two", "Two"],
			[3, "three", "Three"],
		]);
		for (const heading of headings) expect(html).toContain(`<h${heading.level} id="${heading.id}">`);
	});

	test("labels a heading by its words, not its markup, and suffixes a repeated slug", () => {
		const { headings } = renderMarkdownDocument("## The [bus](x.md) and `wake`\n\n## Same\n\n## Same\n");
		expect(headings.map((heading) => heading.text)).toEqual(["The bus and wake", "Same", "Same"]);
		expect(headings.map((heading) => heading.id)).toEqual(["the-bus-and-wake", "same", "same-1"]);
	});

	test("labels a heading with the text it draws, not the markup that draws it", () => {
		const { headings } = renderMarkdownDocument("## A &amp; B\n\n## `x < y`\n");
		expect(headings.map((heading) => heading.text)).toEqual(["A & B", "x < y"]);
		expect(headings.map((heading) => heading.id)).toEqual(["a-amp-b", "x-y"]);
	});

	test("hands out an id no other heading already holds", () => {
		// A heading may be labelled with the suffix a repeat would take: the walk has to look at the
		// ids it handed out, not at the bases it counted.
		const { headings, html } = renderMarkdownDocument("## Same\n\n## Same\n\n## Same-1");
		expect(headings.map((heading) => heading.id)).toEqual(["same", "same-1", "same-1-1"]);
		for (const heading of headings) expect(html.split(`id="${heading.id}"`)).toHaveLength(2);
	});

	test("renders the same fragment as renderMarkdown, which is the fragment alone", () => {
		const source = "# a\n\n> quote\n\n| a | b |\n|---|---|\n| 1 | 2 |\n";
		expect(renderMarkdownDocument(source).html).toBe(renderMarkdown(source));
		expect(renderMarkdownDocument(source, "", { html: false }).headings).toHaveLength(1);
	});
});
