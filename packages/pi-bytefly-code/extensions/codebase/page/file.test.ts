/**
 * The one file body: one numbered row per line, the path as its label, and the mode the page picked.
 *
 * The cases are the panel's contract with its two callers — the review's file route and the browse
 * file page — so what is asserted is what a page may rely on: a row per line, the panel named and
 * focusable, the wrap mode it was told and no hard wrap of its own, and the budget's answer when the
 * pass runs out.
 */

import { describe, expect, test } from "bun:test";
import { HIGHLIGHT_PLAIN_NOTE } from "@gavin-hu/pi-bytefly/lib/base/highlight-scan.ts";
import { renderFileBody } from "./file.ts";

/** The rows the panel drew, in order, as the reader sees the text. */
function rows(html: string): string[] {
	return [...html.matchAll(/<span class="bf-code__line">([\s\S]*?)<\/span>/g)].map((match) => match[1] ?? "");
}

describe("the file body", () => {
	test("draws one numbered row per line, in the file's order", () => {
		const drawn = renderFileBody({ rel: "a.ts", lines: ["const one = 1;", "", "const two = 2;"] });
		expect(rows(drawn.html)).toHaveLength(3);
		expect(drawn.html).toContain('<span class="bf-code__line"><span class="tok-keyword">const</span>');
		// An empty line is a row with a space in it: a row that renders nothing collapses the numbering.
		expect(rows(drawn.html)[1]).toBe(" ");
	});

	test("names the panel and makes it reachable from the keyboard", () => {
		const drawn = renderFileBody({ rel: "lib/surface/http/mount.ts", lines: ["mount();"] });
		expect(drawn.html).toStartWith(
			'<pre class="bf-code bf-code--numbered bf-code--wrap" data-path="lib/surface/http/mount.ts" tabindex="0" aria-label="lib/surface/http/mount.ts">',
		);
	});

	test("escapes the path in both places it is written", () => {
		const drawn = renderFileBody({ rel: 'a"b<c>.txt', lines: ["x"] });
		expect(drawn.html).toContain('data-path="a&quot;b&lt;c&gt;.txt"');
		expect(drawn.html).toContain('aria-label="a&quot;b&lt;c&gt;.txt"');
	});

	test("draws the mode it was told: wrapped unless the page says otherwise", () => {
		// This case used to assert the opposite — that the body wrote no wrap class at all. It keeps
		// saying so, which is the point: the page picks once, and the default is the reader's answer
		// (a row folds where the pane ends), not a client's guess about the window.
		const lines = [".a{color:red}", ".b{color:blue}"];
		expect(renderFileBody({ rel: "a.css", lines }).html).toContain("bf-code--numbered bf-code--wrap");
		const refused = renderFileBody({ rel: "a.css", lines }, { wrap: false });
		expect(refused.html).toContain("bf-code--numbered bf-code--nowrap");
		expect(refused.html).not.toContain("bf-code--wrap");
	});

	test("reads the language from the path, and leaves a plain file escaped", () => {
		expect(renderFileBody({ rel: "a.ts", lines: ["export const x = 1;"] }).html).toContain('class="tok-keyword"');
		const plain = renderFileBody({ rel: "NOTES.unknown", lines: ["<b>&</b>"] });
		expect(plain.html).toContain("&lt;b&gt;&amp;&lt;/b&gt;");
		expect(plain.plain).toBe(false);
	});

	test("reports the pass, so a page can say the highlighting went plain", () => {
		const drawn = renderFileBody({ rel: "a.ts", lines: ["const one = 1;"] }, { steps: 0 });
		expect(drawn.plain).toBe(true);
		// The text is still drawn: a spent budget costs the tokens, not the file.
		expect(drawn.html).toContain("const");
		expect(HIGHLIGHT_PLAIN_NOTE).toContain("plain text");
	});
});
