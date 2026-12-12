/**
 * The two carriers: a quote the line cut short, and a comment it opened.
 *
 * The scans keep their own decisions — the token class, the state field, whether a quote before a
 * colon is a property key — so what is pinned here is the part that moved: where the closer is
 * sought, which is the one thing a fresh token and an already-open one disagree about, and the
 * edges the scans used to spell out for themselves.
 */

import { describe, expect, test } from "bun:test";
import { createBudget } from "../highlight-scan.ts";
import { JS_KEYWORDS, JS_LITERALS, scanCLike } from "./clike.ts";
import { commentRun, quoteRun } from "./carry.ts";
import { createState } from "./markup.ts";

describe("quoteRun", () => {
	test("reads a closed run up to its quote", () => {
		const run = quoteRun('"hello" + 1', 0, '"');
		expect(run.text).toBe('"hello"');
		expect(run.next).toBe(7);
		expect(run.open).toBe(false);
	});

	test("keeps an escaped quote inside the run", () => {
		const run = quoteRun('"a\\"b" c', 0, '"');
		expect(run.text).toBe('"a\\"b"');
		expect(run.open).toBe(false);
	});

	test("answers the rest of the line when nothing closes it", () => {
		const run = quoteRun('x "a', 2, '"');
		expect(run.text).toBe('"a');
		expect(run.next).toBe(4);
		expect(run.open).toBe(true);
	});
});

describe("commentRun", () => {
	test("reads a block comment opened on this line", () => {
		const run = commentRun("/* hi */ x", 0, 2);
		expect(run.text).toBe("/* hi */");
		expect(run.next).toBe(8);
		expect(run.open).toBe(false);
	});

	test("a fresh opener is not closed by its own asterisk", () => {
		const run = commentRun("/*/", 0, 2);
		expect(run.text).toBe("/*/");
		expect(run.open).toBe(true);
	});

	test("a comment already open is read from its content", () => {
		const run = commentRun("still open", 0);
		expect(run.text).toBe("still open");
		expect(run.open).toBe(true);
	});

	test("takes a closer of any width, so an HTML comment and a Python triple read through it", () => {
		const comment = commentRun("<!-- hi -->", 0, 4, "-->");
		expect(comment.text).toBe("<!-- hi -->");
		expect(comment.next).toBe(11);
		const triple = commentRun('"""a b"""', 0, 3, '"""');
		expect(triple.text).toBe('"""a b"""');
		expect(triple.next).toBe(9);
	});
});

describe("the scanners read through them", () => {
	test("a quote before a colon is still a property key", () => {
		const html = scanCLike('"k": 1', createState(createBudget()), {
			keywords: JS_KEYWORDS,
			literals: JS_LITERALS,
			props: true,
		});
		expect(html).toContain('class="tok-prop"');
		expect(html).not.toContain('class="tok-string"');
	});
});
