/**
 * The sanitizer's invariant, under seeded fragments: no allowed tag or attribute closes the
 * sink early, opens one it should not, or lets a document break out of the block.
 */

import { describe, expect, test } from "bun:test";
import { htmlBlock } from "../../../../fixtures/file-browse-view.ts";
import { renderMarkdown } from "./markdown.ts";

describe("sanitizer invariant", () => {
	const ALLOWED = [
		"a",
		"abbr",
		"article",
		"aside",
		"b",
		"blockquote",
		"br",
		"caption",
		"cite",
		"code",
		"dd",
		"del",
		"details",
		"div",
		"dl",
		"dt",
		"em",
		"figcaption",
		"figure",
		"footer",
		"h1",
		"h2",
		"h3",
		"h4",
		"h5",
		"h6",
		"header",
		"hr",
		"i",
		"img",
		"ins",
		"kbd",
		"li",
		"mark",
		"nav",
		"ol",
		"p",
		"pre",
		"q",
		"s",
		"samp",
		"section",
		"small",
		"span",
		"strong",
		"sub",
		"summary",
		"sup",
		"table",
		"tbody",
		"td",
		"tfoot",
		"th",
		"thead",
		"time",
		"tr",
		"u",
		"ul",
		"var",
		"wbr",
	];
	const FRAGMENTS = [
		"<script>",
		"</script>",
		"javascript:",
		"data:",
		'"',
		"'",
		"&",
		"<",
		">",
		"onerror=",
		"style=",
		"class=",
		"<!--",
		"-->",
		"<img src=x onerror=1>",
		"<a href=",
		"</a>",
		"<div>",
		"</div>",
		"`",
		"|",
		"#",
		"\n",
		" ",
		"x",
		"<svg>",
		"</svg>",
		"<details>",
		"</details>",
		"[",
		"]",
		"(",
		")",
		"<kbd>",
		"<td colspan=2>",
	];

	/** A deterministic LCG, so a failure is reproducible from its seed. */
	function random(seed: number): () => number {
		let state = seed >>> 0;
		return () => {
			state = (state * 1664525 + 1013904223) >>> 0;
			return state / 2 ** 32;
		};
	}

	test("every emitted tag is well-formed and carries only allowlisted attributes", () => {
		const next = random(20261020);
		const ALLOWED_ATTRS = new Set([
			"id",
			"title",
			"href",
			"target",
			"rel",
			"open",
			"start",
			"value",
			"colspan",
			"rowspan",
			"scope",
			"datetime",
			"src",
			"alt",
			"width",
			"height",
			"class",
			"loading",
			"decoding",
		]);
		for (let round = 0; round < 250; round++) {
			let source = "";
			const length = 1 + Math.floor(next() * 24);
			for (let part = 0; part < length; part++) source += FRAGMENTS[Math.floor(next() * FRAGMENTS.length)];
			const html = htmlBlock(source);
			expect(html).not.toMatch(/<script/i);
			expect(html).not.toMatch(/<(style|svg|iframe)/i);
			for (const tag of html.match(/<[^>]*>/g) ?? []) {
				const match = /^<(\/?)([a-z][a-z0-9-]*)((?: [a-z][a-z0-9-]*="[^"]*")*)\s*>$/.exec(tag);
				expect(match).not.toBeNull();
				if (match === null) continue;
				expect(ALLOWED).toContain(match[2]);
				for (const attribute of match[3].matchAll(/ ([a-z][a-z0-9-]*)="/g)) {
					expect(ALLOWED_ATTRS).toContain(attribute[1]);
				}
				expect(tag).not.toMatch(/(?:href|src)="(?:javascript|data):/i);
				expect(tag).not.toMatch(/^<[a-z][a-z0-9-]* class="(?!md-img")/);
			}
		}
	});

	test("keeps the same invariant through the whole markdown renderer, html on and off", () => {
		const next = random(20261228);
		const MARKDOWN_FRAGMENTS = [
			...FRAGMENTS,
			"# Heading ",
			"**strong** ",
			"*em* ",
			"~~gone~~ ",
			"[link](javascript:alert(1))",
			"![img](data:image/png;base64,AAA)",
			"![pic](i.png)",
			"```js\n",
			"```\n",
			"| a | b |\n",
			"| --- | --- |\n",
			"- [x] done\n",
			"> quoted\n",
			"&amp; &#42; ",
		];
		const TAGS = new Set([...ALLOWED, "input"]);
		const ATTRS = new Set([
			"id",
			"title",
			"href",
			"target",
			"rel",
			"open",
			"start",
			"value",
			"colspan",
			"rowspan",
			"scope",
			"datetime",
			"src",
			"alt",
			"width",
			"height",
			"class",
			"loading",
			"decoding",
			"type",
			"disabled",
			"checked",
		]);
		const CLASS =
			/^(?:tok-[a-z]+|md-img|task|md-check|md-left|md-center|md-right|md-table-frame|md-table-wrap|md-fence-label|language-[a-z0-9_-]+)$/;
		const TAG = /^<(\/)?([a-z][a-z0-9-]*)((?: [a-z][a-z0-9-]*(?:="[^"]*")?)*)\s*>$/;
		const ATTRIBUTE = / ([a-z][a-z0-9-]*)(?:="([^"]*)")?/g;
		for (let round = 0; round < 160; round++) {
			let source = "";
			const length = 1 + Math.floor(next() * 20);
			for (let part = 0; part < length; part++)
				source += MARKDOWN_FRAGMENTS[Math.floor(next() * MARKDOWN_FRAGMENTS.length)];
			for (const html of [renderMarkdown(source), renderMarkdown(source, "", { html: false })]) {
				expect(html).not.toMatch(/<script/i);
				expect(html).not.toMatch(/<(style|svg|iframe)/i);
				for (const tag of html.match(/<[^>]*>/g) ?? []) {
					const match = TAG.exec(tag);
					expect(match).not.toBeNull();
					if (match === null) continue;
					expect(TAGS).toContain(match[2]);
					for (const attribute of match[3].matchAll(ATTRIBUTE)) {
						expect(ATTRS).toContain(attribute[1]);
						if (attribute[1] === "class") expect(attribute[2] ?? "").toMatch(CLASS);
					}
					expect(tag).not.toMatch(/(?:href|src)="(?:javascript|data):/i);
					expect(tag).not.toMatch(/\son[a-z]+=/i);
					expect(tag).not.toMatch(/\sstyle=/i);
				}
			}
		}
	});
});
