/**
 * Pure formatting: the text and number helpers every renderer shares.
 */

import { describe, expect, test } from "bun:test";
import { homedir } from "node:os";
import { join, posix } from "node:path";
import {
	AGE_WORDS_JS,
	ageWords,
	boundedTail,
	clipText,
	displayPath,
	formatAge,
	formatCount,
	formatCwd,
	formatDuration,
	FORMAT_AGE_JS,
	formatSize,
	formatToolCount,
	formatTokens,
	lineOf,
	MAX_OUTPUT_LINE,
	pageSource,
	parseAge,
	pathRef,
	PATH_REF_JS,
	PLURAL_JS,
	plural,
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

describe("formatTokens", () => {
	test("scales at each boundary", () => {
		expect(formatTokens(0)).toBe("0");
		expect(formatTokens(950)).toBe("950");
		expect(formatTokens(1500)).toBe("1.5k");
		expect(formatTokens(34000)).toBe("34k");
		expect(formatTokens(2500000)).toBe("2.5M");
		expect(formatTokens(12000000)).toBe("12M");
	});

	test("switches to M before a count can round to 1000k", () => {
		expect(formatTokens(999499)).toBe("999k");
		expect(formatTokens(999974)).toBe("1.0M");
	});

	test("shows ? for a value that is not a number", () => {
		expect(formatTokens(Number.NaN)).toBe("?");
		expect(formatTokens(Number.POSITIVE_INFINITY)).toBe("?");
	});
});

describe("formatCount", () => {
	test("groups thousands deterministically", () => {
		expect(formatCount(999)).toBe("999");
		expect(formatCount(8000)).toBe("8,000");
		expect(formatCount(42478)).toBe("42,478");
		expect(formatCount(-42478)).toBe("-42,478");
		expect(formatCount(Number.NaN)).toBe("0");
	});
});

describe("formatAge", () => {
	test("says an age the way a reader does", () => {
		const now = 1_000_000_000;
		// Under 45 seconds is "now", then minutes, hours, days — never a second count, because
		// a card's age is a shape and not a stopwatch.
		expect(formatAge(now, now)).toBe("now");
		expect(formatAge(now, now - 44_000)).toBe("now");
		expect(formatAge(now, now - 45_000)).toBe("1m");
		expect(formatAge(now, now - 7 * 60_000)).toBe("7m");
		expect(formatAge(now, now - 119 * 60_000)).toBe("2h");
		expect(formatAge(now, now - 25 * 3_600_000)).toBe("1d");
		// A record written by a clock ahead of this one reads as new, not as a negative age.
		expect(formatAge(now, now + 60_000)).toBe("now");
	});

	test("crosses into the page's bundle as one body", () => {
		expect(FORMAT_AGE_JS).toBe(String(formatAge));
		const browserAge = new Function(`return (${FORMAT_AGE_JS});`)() as (now: number, at: number) => string;
		for (const at of [0, 1_000_000_000 - 44_000, 1_000_000_000 - 7 * 60_000, 1_000_000_000 - 86_400_000]) {
			expect(browserAge(1_000_000_000, at)).toBe(formatAge(1_000_000_000, at));
		}
	});
	test("crosses into the page's bundle as one body, with the words it prints", () => {
		// The words are the one part a page cannot compute from `formatAge` alone, because it holds that
		// body under another name: the string is what crosses, so the mapping is proved here.
		expect(["now", "1m", "2h", "1d"].map(ageWords)).toEqual(["just now", "1m ago", "2h ago", "1d ago"]);
		expect(AGE_WORDS_JS).toBe(String(ageWords));
		const browserWords = new Function(`return (${AGE_WORDS_JS});`)() as (age: string) => string;
		for (const age of ["now", "1m", "2h", "1d"]) expect(browserWords(age)).toBe(ageWords(age));
	});
});

describe("parseAge", () => {
	test("reads one whole number and one unit letter, in either case and around stray spaces", () => {
		expect(parseAge("45s")).toBe(45_000);
		expect(parseAge("90m")).toBe(90 * 60_000);
		expect(parseAge("12h")).toBe(12 * 3_600_000);
		expect(parseAge("30d")).toBe(30 * 86_400_000);
		expect(parseAge(" 30D ")).toBe(30 * 86_400_000);
	});

	test("refuses a bare number, which is the shape of a card id, and an age of zero", () => {
		for (const spec of ["", "30", "0d", "-1d", "30 days", "1w", "30dd", "d30", "1.5d"]) {
			expect(parseAge(spec), spec).toBeUndefined();
		}
	});
});

describe("PLURAL_JS", () => {
	test("is the same body, safe to splice into a script", () => {
		expect(PLURAL_JS).toBe(String(plural));
	});

	test("answers what the module answers", () => {
		const browserPlural = new Function(`return (${PLURAL_JS});`)() as (count: number, noun: string) => string;
		for (const [count, noun] of [
			[0, "note"],
			[1, "card"],
			[2, "cards"],
		] as const) {
			expect(browserPlural(count, noun)).toBe(plural(count, noun));
		}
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

describe("formatDuration", () => {
	test("formats milliseconds, seconds, minutes, and hours", () => {
		expect(formatDuration(450)).toBe("450ms");
		expect(formatDuration(3200)).toBe("3.2s");
		expect(formatDuration(65_000)).toBe("1m05s");
		expect(formatDuration(7_380_000)).toBe("2h03m");
	});

	test("never prints NaN for a missing duration", () => {
		expect(formatDuration(Number.NaN)).toBe("0ms");
		expect(formatDuration(-1)).toBe("0ms");
	});
});

describe("formatSize", () => {
	test("formats byte sizes compactly", () => {
		expect(formatSize(0)).toBe("0 B");
		expect(formatSize(68)).toBe("68 B");
		expect(formatSize(12_400)).toBe("12 kB");
		expect(formatSize(5 * 1024 * 1024)).toBe("5.0 MB");
	});
});

describe("formatToolCount", () => {
	test("uses the singular for one and the plural otherwise", () => {
		expect(formatToolCount(0)).toBe("0 tools");
		expect(formatToolCount(1)).toBe("1 tool");
		expect(formatToolCount(3)).toBe("3 tools");
	});

	test("treats an invalid or negative count as zero", () => {
		expect(formatToolCount(Number.NaN)).toBe("0 tools");
		expect(formatToolCount(-2)).toBe("0 tools");
	});
});

describe("plural", () => {
	test("adds one s, and only one", () => {
		expect(plural(1, "owner")).toBe("1 owner");
		expect(plural(0, "note")).toBe("0 notes");
	});
});

describe("clipText", () => {
	test("leaves text at or under the limit alone", () => {
		expect(clipText("short", 60)).toBe("short");
		// Exactly the limit is not over it: an ellipsis here would shorten a body that already fits.
		expect(clipText("x".repeat(10), 10)).toBe("x".repeat(10));
	});

	test("counts the ellipsis inside the limit, so the answer never exceeds it", () => {
		const clipped = clipText("x".repeat(11), 10);
		expect(clipped).toHaveLength(10);
		expect(clipped).toBe(`${"x".repeat(9)}…`);
	});
});

describe("boundedTail", () => {
	test("keeps a short tail whole", () => {
		expect(boundedTail(["a", "b"], 10)).toEqual({ text: "a\nb", truncated: false });
	});

	test("keeps the end once the tail is over the limit", () => {
		expect(boundedTail(["aaaa", "bbbb"], 5)).toEqual({ text: "\nbbbb", truncated: true });
	});

	test("a tail exactly at the limit is not truncated", () => {
		expect(boundedTail(["aaa", "bbb"], 7)).toEqual({ text: "aaa\nbbb", truncated: false });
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

	test("shortens a path under home at each level", () => {
		expect(formatCwd("/home/u/repo/project", "/home/u", 0)).toBe("~/repo/project");
		expect(formatCwd("/home/u/repo/project", "/home/u", 1)).toBe("…/repo/project");
		expect(formatCwd("/home/u/repo/project", "/home/u", 2)).toBe("project");
		expect(formatCwd("/home/u", "/home/u", 0)).toBe("~");
		expect(formatCwd("/home/u", "/home/u", 1)).toBe("~");
	});

	test("shortens a path outside home, or with no home", () => {
		expect(formatCwd("/var/log/nginx", "/home/u", 0)).toBe("/var/log/nginx");
		expect(formatCwd("/var/log/nginx", "/home/u", 1)).toBe("…/log/nginx");
		expect(formatCwd("/var/log/nginx", "/home/u", 2)).toBe("nginx");
		expect(formatCwd("/tmp/x", undefined, 0)).toBe("/tmp/x");
	});

	test("handles Windows paths", () => {
		expect(formatCwd("C:\\Users\\gavin\\repo\\project", "C:\\Users\\gavin", 0)).toBe("~/repo/project");
		expect(formatCwd("C:\\Users\\gavin\\repo\\project", "C:\\Users\\gavin", 1)).toBe("…/repo/project");
		expect(formatCwd("C:\\Users\\gavin\\repo\\project", "C:\\Users\\gavin", 2)).toBe("project");
		expect(formatCwd("D:\\work\\thing", "C:\\Users\\gavin", 1)).toBe("…/work/thing");
	});

	test("accepts an explicit home for a deterministic caller", () => {
		expect(shortenPath("/home/u/repo/x", "/home/u")).toBe("~/repo/x");
		expect(shortenPath("/other/repo", "/home/u")).toBe("/other/repo");
	});

	test("normalizes separators so a Windows home matches a forward-slash path", () => {
		expect(shortenPath("C:\\Users\\u\\repo\\x", "C:\\Users\\u")).toBe("~/repo/x");
	});
});
