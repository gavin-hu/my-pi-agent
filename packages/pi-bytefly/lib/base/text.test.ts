/**
 * Pure formatting: the text and number helpers every renderer shares.
 */

import { describe, expect, test } from "bun:test";
import { homedir } from "node:os";
import { join, posix } from "node:path";
import {
	displayPath,
	lineOf,
	MAX_OUTPUT_LINE,
	pageSource,
	pathRef,
	PATH_REF_JS,
	sanitize,
	sanitizeLine,
	sanitizeUntrustedLine,
	sanitizeUntrustedText,
	shortenPath,
	stripControlChars,
} from "./text.ts";

/**
 * A body as the host's transpiler wrote it, without loading the transpiler.
 *
 * `bun` leaves an import's call site alone, so a body it stringifies never carries the shape
 * the host produces; this builds one that does, and a case can then hold `pageSource` to it.
 */
function transpiled(source: string): (...args: never[]) => unknown {
	return new Function(`return (${source});`)() as (...args: never[]) => unknown;
}

describe("pageSource", () => {
	test("writes a namespace call back to the helper's own name", () => {
		// The reported crash, whole: a spliced body arrived at the page calling `_sessionLabel.sameWord`,
		// a module nothing splices into the bundle.
		const body = transpiled(`function answersFor(label, roster) {
			for (const session of roster) if ((0, _sessionLabel.sameWord)(session.label, label)) return false;
			return true;
		}`);
		const source = pageSource(body);
		expect(source).toContain("sameWord(session.label, label)");
		expect(source).not.toContain("_sessionLabel");
		// What the page runs: the same comparison, beside the helper the fragment splices.
		const page = new Function(
			`${source}\nfunction sameWord(a, b) { return a.toLowerCase() === b.toLowerCase(); }\nreturn answersFor;`,
		)() as (label: string, roster: { label: string }[]) => boolean;
		expect(page("Team", [{ label: "team" }])).toBe(false);
		expect(page("Team", [{ label: "bob" }])).toBe(true);
	});

	test("writes a namespace read back too, so a helper passed as a value still resolves", () => {
		const source = pageSource(transpiled(`function pick() { const f = _labels.sameWord; return f; }`));
		expect(source).toContain("const f = sameWord;");
		expect(source).not.toContain("_labels");
	});

	test("leaves the transpiler's leaked default import to fail at load, not on the page", () => {
		// `_os.default` names nothing the page holds, and the local name it stood for is gone, so
		// there is no rewrite that would be right.
		expect(() => pageSource(transpiled(`function home() { return (0, _os.default)(); }`))).toThrow(/default import/);
	});

	test("is one body under both loaders, and its own output again", () => {
		// Under `bun` nothing was rewritten, so the stripped body is the body.
		expect(pageSource(formatAge)).toBe(String(formatAge));
		const once = pageSource(transpiled(`function f() { return (0, _m.x)(); }`));
		expect(pageSource(transpiled(once))).toBe(once);
	});

	test("refuses a body that spells a page's hole, in a string and in a comment", () => {
		// The board's page refused to bundle over the comment form: `reasonFor` spelled `__AGE_WORDS__`
		// in a comment, which `bun` strips from `String(fn)` and the host keeps. A body is text that a
		// host cannot fill, so both forms are refused rather than served as a name the page resolves.
		expect(() => pageSource(transpiled(`function f() { return "__RUNTIME__"; }`))).toThrow(
			"a spliced body may not spell `__RUNTIME__`",
		);
		expect(() => pageSource(transpiled(`function f() {\n// filled as __RUNTIME__\nreturn 1;\n}`))).toThrow(
			"a spliced body may not spell `__RUNTIME__`",
		);
		// The one spelling that is a property and not a hole: a body may keep its null prototype.
		expect(pageSource(transpiled(`function f() { return { __proto__: null }; }`))).toContain("__proto__");
	});
});

describe("pathRef", () => {
	test("names a line, a span, and the side only when the caller names it", () => {
		expect(pathRef("a.ts", 4)).toBe("a.ts:4");
		expect(pathRef("a.ts", 4, 9)).toBe("a.ts:4-9");
		expect(pathRef("a.ts", 4, undefined, "old")).toBe("a.ts:4 (old)");
		expect(pathRef("a.ts", 4, 9, "new")).toBe("a.ts:4-9 (new)");
	});

	test("crosses into the page's bundle as one body", () => {
		// The bar, the send dialog and a thread label read this body: a page cannot spell a ref of its
		// own and drift from the notice the session reads.
		expect(PATH_REF_JS).toBe(String(pathRef));
		const browserRef = new Function(`return (${PATH_REF_JS});`)() as (
			rel: string,
			line: number,
			endLine?: number,
			side?: "new" | "old",
		) => string;
		expect(browserRef("a.ts", 17, 19)).toBe("a.ts:17-19");
		expect(browserRef("a.ts", 4, undefined, "old")).toBe("a.ts:4 (old)");
	});
});

describe("stripControlChars", () => {
	test("replaces ESC and C1 control characters with spaces", () => {
		expect(stripControlChars("a\u001b[31mb\u009dc")).toBe("a [31mb c");
	});

	test("keeps newlines and tabs for multi-line rendering", () => {
		expect(stripControlChars("a\nb\tc")).toBe("a\nb\tc");
	});
});

describe("sanitize", () => {
	test("collapses newlines, tabs, and runs of spaces", () => {
		expect(sanitize("a\nb\tc   d ")).toBe("a b c d");
	});

	test("is layout only: an escape sequence is left for the boundary to handle", () => {
		expect(sanitize("a\u001b[31mb")).toBe("a\u001b[31mb");
	});
});

describe("sanitizeLine", () => {
	test("neutralizes escapes and control characters, then collapses to one line", () => {
		expect(sanitizeLine("a\u001b[31mb\u009dc\n d ")).toBe("a [31mb c d");
	});

	test("replaces a lone control character and trims what it leaves behind", () => {
		expect(sanitizeLine("x\u0007")).toBe("x");
	});

	test("defuses an OSC title sequence from untrusted text", () => {
		expect(sanitizeLine("\u001b]0;title\u0007keep\ttab   here\n")).toBe("]0;title keep tab here");
	});
});

describe("lineOf", () => {
	test("sanitizes a string and reads any other value as empty", () => {
		expect(lineOf(" a\u001b[31mb\n")).toBe("a [31mb");
		expect(lineOf(undefined)).toBe("");
		expect(lineOf(7)).toBe("");
	});
});

describe("sanitizeUntrustedLine", () => {
	test("removes whole ANSI colour sequences, not their printable tail", () => {
		expect(sanitizeUntrustedLine("\u001b[31mred\u001b[0m")).toBe("red");
		expect(sanitizeUntrustedLine("\u001b[1;32mbold green\u001b[0m")).toBe("bold green");
	});

	test("removes an OSC sequence closed by BEL or by ST", () => {
		expect(sanitizeUntrustedLine("\u001b]0;title\u0007after")).toBe("after");
		expect(sanitizeUntrustedLine("\u001b]8;;https://pi.dev\u001b\\link\u001b]8;;\u001b\\")).toBe("link");
	});

	test("removes a single-character escape", () => {
		expect(sanitizeUntrustedLine("a\u001bMb")).toBe("ab");
	});

	test("resolves carriage-return progress to the final segment", () => {
		expect(sanitizeUntrustedLine("10%\r50%\r100% done")).toBe("100% done");
	});

	test("replaces a remaining control character and a C1 byte, then squeezes whitespace", () => {
		expect(sanitizeUntrustedLine("a\u0007b\u009dc\td   e")).toBe("a b c d e");
	});

	test("clips to the default maximum", () => {
		const line = sanitizeUntrustedLine("x".repeat(500));
		expect(line.length).toBe(MAX_OUTPUT_LINE);
		expect(line.endsWith("…")).toBe(true);
	});

	test("clips to a caller's maximum", () => {
		expect(sanitizeUntrustedLine("abcdef", 4)).toBe("abc…");
		expect(sanitizeUntrustedLine("abc", 4)).toBe("abc");
	});
});

describe("sanitizeUntrustedText", () => {
	test("sanitizes each line independently and keeps the blank ones", () => {
		expect(sanitizeUntrustedText("ok\n\u001b[32mgreen\u001b[0m\n")).toEqual(["ok", "green", ""]);
	});
});

describe("displayPath", () => {
	const ROOT = posix.join(posix.sep, "repo");
	const HOME = posix.join(posix.sep, "home", "bob");

	test("spells a path under the root relative to it", () => {
		expect(displayPath(posix.join(ROOT, "src", "a.ts"), ROOT)).toBe(posix.join("src", "a.ts"));
	});

	test("answers the root itself as the current directory, not an empty string", () => {
		expect(displayPath(ROOT, ROOT)).toBe(".");
	});

	test("shortens a path under home when the root does not hold it", () => {
		expect(displayPath(posix.join(HOME, "docs", "a.pdf"), ROOT, HOME)).toBe("~/docs/a.pdf");
	});

	test("leaves a path outside both alone, rather than inventing a relative chain", () => {
		expect(displayPath(posix.join("tmp", "a.ts"), ROOT, HOME)).toBe(posix.join("tmp", "a.ts"));
	});

	test("does not read a sibling whose name opens the root as inside it", () => {
		expect(displayPath(`${ROOT}s/a.ts`, ROOT)).toBe(`${ROOT}s/a.ts`);
	});

	test("leaves a relative path and an empty one exactly as given", () => {
		expect(displayPath(posix.join("src", "a.ts"), ROOT)).toBe(posix.join("src", "a.ts"));
		expect(displayPath("", ROOT)).toBe("");
	});
});

describe("shortenPath", () => {
	test("replaces the home prefix only", () => {
		const home = homedir();
		expect(shortenPath(join(home, "projects", "x"))).toBe("~/projects/x");
		expect(shortenPath("/tmp/x")).toBe("/tmp/x");
	});

	test("does not shorten a sibling path sharing the prefix", () => {
		const home = homedir();
		const normalize = (value: string): string => value.replace(/\\/g, "/");
		// A sibling directory whose name merely starts with the home string.
		expect(shortenPath(`${home}-backup/x`)).toBe(normalize(`${home}-backup/x`));
		expect(shortenPath(home)).toBe("~");
	});

	test("accepts an explicit home for a deterministic caller", () => {
		expect(shortenPath("/home/u/repo/x", "/home/u")).toBe("~/repo/x");
		expect(shortenPath("/other/repo", "/home/u")).toBe("/other/repo");
	});

	test("normalizes separators so a Windows home matches a forward-slash path", () => {
		expect(shortenPath("C:\\Users\\u\\repo\\x", "C:\\Users\\u")).toBe("~/repo/x");
	});
});
