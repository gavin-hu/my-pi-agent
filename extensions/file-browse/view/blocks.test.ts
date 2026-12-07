/**
 * The rendered Markdown's blocks: headings and their anchors, fences, lists, quotes, rules and
 * tables. Split from the page's suite, which had grown past the named height; the inline half
 * stays there, and this file is the block half's home.
 */

import { describe, expect, test } from "bun:test";
import { renderMarkdown } from "./markdown.ts";

describe("Markdown blocks", () => {
	test("keeps a heading at its own level, its text, and suffixes repeated slugs", () => {
		expect(renderMarkdown("# Title")).toContain('<h1 id="title">Title</h1>');
		expect(renderMarkdown("### Three ###")).toContain('<h3 id="three">Three</h3>');
		expect(renderMarkdown("# C#")).toContain('<h1 id="c">C#</h1>');
		expect(renderMarkdown("# Hello, World!")).toContain('<h1 id="hello-world">Hello, World!</h1>');

		const repeated = renderMarkdown("# Setup\n\n## Setup");
		expect(repeated).toContain('<h1 id="setup">Setup</h1>');
		expect(repeated).toContain('<h2 id="setup-1">Setup</h2>');
	});

	test("renders paragraphs and hard breaks", () => {
		expect(renderMarkdown("one\ntwo")).toContain("<p>one\ntwo</p>");
		expect(renderMarkdown("one  \ntwo")).toContain("one<br>");
		expect(renderMarkdown("one\\\ntwo")).toContain("one<br>");
	});

	test("highlights fenced code with a known language and escapes the body", () => {
		const html = renderMarkdown("```js\nconst x = 1 < 2;\n```");
		expect(html).toContain('<pre><code class="language-js">');
		expect(html).toContain('<span class="tok-keyword">const</span>');
		expect(html).toContain("&lt;");
		expect(renderMarkdown("```\nplain\n```")).toContain("<pre><code>plain</code></pre>");
	});

	test("leaves an unknown fence language unhighlighted", () => {
		const html = renderMarkdown("```mystery\nconst x = 1;\n```");
		expect(html).toContain('class="language-mystery"');
		expect(html).not.toContain("tok-keyword");
	});

	test("resolves a long-form fence language and carries state across its lines", () => {
		const html = renderMarkdown("```typescript\n/* note\ndone */\nconst x = 1;\n```");
		expect(html).toContain('<span class="tok-comment">/* note</span>');
		expect(html).toContain('<span class="tok-comment">done */</span>');
		expect(html).toContain('<span class="tok-keyword">const</span>');
	});

	test("escapes a highlighted fence body so it cannot inject markup", () => {
		const html = renderMarkdown('```js\nconst a = "</span><img src=x>";\n```');
		expect(html).toContain("&lt;/span&gt;&lt;img");
		expect(html).not.toContain("<img");
	});

	test("renders thematic breaks and blockquotes", () => {
		expect(renderMarkdown("---")).toContain("<hr>");
		expect(renderMarkdown("* * *")).toContain("<hr>");
		expect(renderMarkdown("> quoted")).toContain("<blockquote><p>quoted</p></blockquote>");
		expect(renderMarkdown("> one\n>\n> two")).toContain("<blockquote><p>one</p>\n<p>two</p></blockquote>");
		// One blank line between two quote runs is one blockquote: the page's rule, which the
		// scan keeps as two blocks so the review's anchors still account for every line.
		expect(renderMarkdown("> one\n\n> two")).toContain("<blockquote><p>one</p>\n<p>two</p></blockquote>");
	});

	test("renders unordered, ordered, nested, and task lists", () => {
		expect(renderMarkdown("- a\n- b")).toContain("<ul><li>a</li><li>b</li></ul>");
		expect(renderMarkdown("1. a\n2. b")).toContain("<ol><li>a</li><li>b</li></ol>");

		const nested = renderMarkdown("- a\n  - b\n- c");
		expect(nested).toContain("<ul><li>a\n<ul><li>b</li></ul></li>");
		expect(nested).toContain("<li>c</li>");

		const tasks = renderMarkdown("- [x] done\n- [ ] todo");
		expect(tasks).toContain('<li class="task">');
		expect(tasks).toContain('<input class="md-check" type="checkbox" disabled checked> done');
		expect(tasks).toContain('<li class="task">');
		expect(tasks).toContain('<input class="md-check" type="checkbox" disabled> todo');
	});

	test("stitches a loose run into one list, keeping its numbers and its paragraphs", () => {
		// A blank line between two items is the run's, not a gap: the scan keeps it as a block, and
		// two `<ol>`s numbered the reader's 1, 2, 3 as 1, 1, 1.
		const loose = renderMarkdown("1. first\n\n2. second\n\n3. third");
		expect(loose.split("<ol>")).toHaveLength(2);
		expect(loose).toContain("<li><p>first</p></li><li><p>second</p></li><li><p>third</p></li>");
		// A tight run states no paragraphs at all.
		expect(renderMarkdown("1. first\n2. second")).toContain("<ol><li>first</li><li>second</li></ol>");
		// The blank that ends a run is still a blank: the paragraph after it is not swallowed.
		expect(renderMarkdown("- a\n\ntext")).toContain("</ul>\n<p>text</p>");
	});

	test("carries an ordered list's own start number, and a nested item's continuation", () => {
		expect(renderMarkdown("3. third\n4. fourth")).toContain('<ol start="3"><li>third</li><li>fourth</li></ol>');
		expect(renderMarkdown("1. first\n2. second")).toContain("<ol>");

		// The nested item's continuation line is shifted with it, so the scan one level down keeps
		// it in the item it belongs to rather than handing it to the item above.
		const nested = renderMarkdown("- a\n    - b\n      more");
		expect(nested).toContain("<li>a\n<ul><li>b\nmore</li></ul></li>");
	});

	test("reads a setext heading as a heading, not a paragraph and a rule", () => {
		expect(renderMarkdown("Title\n=====")).toContain('<h1 id="title">Title</h1>');
		expect(renderMarkdown("Section\n-----")).toContain('<h2 id="section">Section</h2>');
		// The underline is a *one*-line construct no longer: a run of text over it is the heading.
		expect(renderMarkdown("Two\nlines\n=====")).toContain('<h1 id="two-lines">Two\nlines</h1>');
		// A rule that is not only dashes is still a rule, and so is a dash rule under a blank line.
		for (const source of ["Text\n- - -", "Text\n***", "Text\n\n---"]) {
			const html = renderMarkdown(source);
			expect(html).toContain("<p>Text</p>");
			expect(html).toContain("<hr>");
			expect(html).not.toContain("<h2");
		}
	});

	test("renders tables with alignment, a scroll wrapper, and column scopes", () => {
		const html = renderMarkdown("| a | b |\n| :--- | ---: |\n| 1 | 2 |");
		expect(html).toContain('<div class="md-table-frame"><div class="md-table-wrap"><table>');
		expect(html).toContain('<th scope="col" class="md-left">a</th>');
		expect(html).toContain('<th scope="col" class="md-right">b</th>');
		expect(html).toContain('<td class="md-left">1</td>');
		expect(html).toContain('<td class="md-right">2</td>');
	});

	test("treats a bad delimiter row as a paragraph and a pipe list item as a list", () => {
		expect(renderMarkdown("| a | b |\nnot a table")).not.toContain("<table");
		expect(renderMarkdown("| a | b |\n| --- |\n| 1 | 2 |")).not.toContain("<table");

		const piped = renderMarkdown("- | a | b |\n  | --- | --- |\n  | 1 | 2 |");
		expect(piped).toContain("<ul><li>");
		expect(piped).toContain("<table>");
		expect(piped).not.toContain('<th scope="col">-</th>');
	});
});
