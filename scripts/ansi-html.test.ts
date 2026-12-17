/**
 * The ANSI-to-HTML bridge the headless Chrome capture uses, and the page palette it reads.
 */

import { describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ansiLinesToHtml, ansiToHtml, cssFor, parseAnsi } from "./ansi-html.ts";
import { pageColors, readPageColors, repo } from "./theme.ts";
import type { ThemeFile } from "@gavin-hu/pi-bytefly/lib/base/theme.ts";

const THEME_JSON = join(repo, "packages", "pi-bytefly", "themes", "bytefly-dark.json");

describe("ANSI to HTML", () => {
	test("escapes markup and leaves plain text alone", () => {
		expect(ansiToHtml("<b> & </b>")).toBe("&lt;b&gt; &amp; &lt;/b&gt;");
	});

	test("converts truecolor foreground and background", () => {
		const cases: ReadonlyArray<readonly [input: string, html: string]> = [
			["\u001b[38;2;88;166;255mhi\u001b[39m", '<span style="color:#58a6ff">hi</span>'],
			["\u001b[48;2;1;2;3mx", '<span style="background-color:#010203">x</span>'],
		];
		for (const [input, html] of cases) expect(ansiToHtml(input)).toBe(html);
	});

	test("maps the basic colours and the 256-colour palette", () => {
		const cases: ReadonlyArray<readonly [input: string, html: string]> = [
			["\u001b[31mx\u001b[39m", '<span style="color:#cd0000">x</span>'],
			["\u001b[42mx\u001b[49m", '<span style="background-color:#00cd00">x</span>'],
			["\u001b[91mx\u001b[39m", '<span style="color:#ff0000">x</span>'],
			["\u001b[103mx\u001b[49m", '<span style="background-color:#ffff00">x</span>'],
			["\u001b[38;5;196mx", '<span style="color:#ff0000">x</span>'],
			["\u001b[38;5;232mx", '<span style="color:#080808">x</span>'],
		];
		for (const [input, html] of cases) expect(ansiToHtml(input)).toBe(html);
	});

	test("handles bold, dim, italic, underline, and strike", () => {
		expect(ansiToHtml("\u001b[1mB\u001b[22m")).toBe('<span style="font-weight:600">B</span>');
		expect(ansiToHtml("\u001b[2m\u001b[3mx")).toBe('<span style="opacity:.6;font-style:italic">x</span>');
		expect(ansiToHtml("\u001b[4m\u001b[9mx")).toBe('<span style="text-decoration:underline line-through">x</span>');
	});

	test("a reset clears everything after it", () => {
		expect(ansiToHtml("\u001b[1mA\u001b[0mB")).toBe('<span style="font-weight:600">A</span>B');
	});

	test("drops an OSC sequence and a non-SGR CSI", () => {
		expect(ansiToHtml("\u001b]0;a title\u0007hi")).toBe("hi");
		expect(ansiToHtml("a\u001b[2Kb")).toBe("ab");
	});

	test("draws reverse video as a swapped background", () => {
		expect(ansiToHtml("\u001b[38;2;63;185;80m+a \u001b[7mb\u001b[27m c")).toBe(
			`<span style="color:#3fb950">+a </span><span style="color:${pageColors.background};background-color:#3fb950">b</span><span style="color:#3fb950"> c</span>`,
		);
	});
});

describe("parseAnsi", () => {
	test("splits runs and carries the style in effect", () => {
		expect(parseAnsi("a\u001b[31mb\u001b[39mc")).toEqual([
			{ text: "a", style: {} },
			{ text: "b", style: { fg: "#cd0000" } },
			{ text: "c", style: {} },
		]);
	});

	test("drops empty runs around adjacent sequences", () => {
		expect(parseAnsi("\u001b[1m\u001b[2mx")).toEqual([{ text: "x", style: { bold: true, dim: true } }]);
	});

	test("leaves plain text as one run", () => {
		expect(parseAnsi("plain")).toEqual([{ text: "plain", style: {} }]);
	});
});

describe("page palette", () => {
	test("resolves the shipped theme's own page and text colours", () => {
		// Read the JSON raw, not through the resolver: the two exports are a chain of
		// maps, and a hardcoded role would pass a comparison against itself.
		const document = JSON.parse(readFileSync(THEME_JSON, "utf-8")) as ThemeFile;
		expect(pageColors).toEqual({
			background: document.vars[document.export.pageBg],
			text: document.vars.text,
		});
	});

	test("fails loudly when a colour role does not resolve", () => {
		const file = join(mkdtempSync(join(tmpdir(), "pi-page-colors-")), "dangling.json");
		writeFileSync(
			file,
			JSON.stringify({ vars: { text: "#ffffff" }, colors: { text: "text" }, export: { pageBg: "canvas" } }),
		);
		expect(() => readPageColors(file)).toThrow('export.pageBg names "canvas"');
	});
});

describe("cssFor", () => {
	test("is empty for an unstyled run", () => {
		expect(cssFor({})).toBe("");
	});

	test("inverse swaps the cell's colours against the page", () => {
		expect(cssFor({ inverse: true })).toBe(`color:${pageColors.background};background-color:${pageColors.text}`);
		expect(cssFor({ inverse: true, fg: "#f85149" })).toBe(`color:${pageColors.background};background-color:#f85149`);
		expect(cssFor({ inverse: true, bg: "#cd0000", fg: "#58a6ff" })).toBe("color:#cd0000;background-color:#58a6ff");
	});
});

describe("ansiLinesToHtml", () => {
	test("joins lines with a newline", () => {
		expect(ansiLinesToHtml(["a", "\u001b[31mb"])).toBe('a\n<span style="color:#cd0000">b</span>');
	});
});
