/**
 * The sanitizer's invariant, under seeded fragments: no allowed tag or attribute closes the
 * sink early, opens one it should not, or lets a document break out of the block.
 */

import { describe, expect, test } from "bun:test";
import { htmlBlock } from "../../../../../../test/helpers/file-browse-view.ts";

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
});
