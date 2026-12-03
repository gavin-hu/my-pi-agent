/**
 * The hostile corpus: the shapes the old attribute-span pattern read exponentially.
 *
 * `TAG_ATTRIBUTES = (?:"[^"]*"|'[^']*'|[^>])*` had two star-quantified branches over
 * overlapping alphabets, so a failing match backtracked; coupled to `([\s\S]*?)</x>`
 * from every start position, a quote flood or an unterminated tag froze the main
 * thread (#1199). The scanner makes one pass, so each case below returns with
 * `truncated === false` under the derived budget instead of never returning.
 *
 * The ramp is the only wall-clock assertion: it is deliberately generous, and its job
 * is to catch a reintroduced re-scan, not to time a machine.
 */

import { describe, expect, test } from "bun:test";
import { TRUNCATED_SENTENCE, extractReadable } from "./extract.ts";

const BASE = "https://hostile.example/dir/page";

/** The corpus: each body is a shape that made the old pass explode or re-scan. */
const CORPUS: Record<string, string> = {
	"a quote flood with no matching attribute": `<body><div ${'a="b" '.repeat(4_000)}>text</div></body>`,
	"an unterminated quote": `<body><div a="never closes>text after the tag`,
	"an unterminated comment": `<body><!-- never closes <div "a""a">text`,
	"an unterminated CDATA section": `<body><![CDATA[ never closes <p>text`,
	"an unterminated doctype": `<body><!doctype html <div "a""a">text`,
	"a <main opener flood with no closer": `<body>${"<main>".repeat(20_000)}text`,
	"an <a opener flood with no closer": `<body>${"<a href='/x'>".repeat(20_000)}text`,
	"a <tr flood with no closer": `<body><table>${"<tr><td>x".repeat(20_000)}`,
	"five thousand unclosed nested tags": `<body>${"<div>".repeat(5_000)}deep`,
	"one tag of attributes only": `<body><div ${"data-x='y' ".repeat(20_000)}>ok</div></body>`,
};

describe("the hostile corpus", () => {
	for (const [name, html] of Object.entries(CORPUS)) {
		test(`${name} extracts under the derived budget`, () => {
			const page = extractReadable(html, BASE);
			expect(page.truncated).toBe(false);
			expect(page.text).not.toContain(TRUNCATED_SENTENCE);
		});
	}

	test("a forced budget stops the pass, keeps what it read, and says so", () => {
		const page = extractReadable(`<body><p>${"word ".repeat(4_000)}</p></body>`, BASE, { maxSteps: 1_000 });
		expect(page.truncated).toBe(true);
		expect(page.text.endsWith(TRUNCATED_SENTENCE)).toBe(true);
	});

	test("the whole corpus ramps once inside one generous ceiling", () => {
		const started = performance.now();
		for (const html of Object.values(CORPUS)) extractReadable(html, BASE);
		const elapsed = performance.now() - started;
		// The corpus is ~2 MB over ten shapes; the old pass did not finish at all. 5 s is
		// the ceiling a busy CI runner still clears, so a re-scan reds here and a slow
		// machine does not.
		expect(elapsed).toBeLessThan(5_000);
	});
});
