/**
 * ANSI-aware call rewriting: role demotion keeps links and combined styles, a shell
 * prompt becomes the tool name, a wrapped tail loses the accent, and a respelled path
 * stays inside its boundaries without touching an OSC 8 target.
 */

import { describe, expect, test } from "bun:test";
import type { Theme, ThemeColor } from "@earendil-works/pi-coding-agent";
import { stripTerminalSequences } from "@earendil-works/pi-tui";
import { respellAnsiLine, retypeAnsiCall, serializeAnsi, tokenizeAnsi } from "./ansi.ts";

const COLORS: Record<string, number> = {
	toolTitle: 31,
	accent: 32,
	toolOutput: 33,
	muted: 34,
	dim: 35,
	warning: 36,
	text: 37,
	error: 91,
	success: 92,
};

const open = (token: string): string => `\u001b[${COLORS[token] ?? 37}m`;
const CLOSE = "\u001b[0m";
const theme = {
	fg: (token: string, text: string) => `${open(token)}${text}${CLOSE}`,
	bold: (text: string) => `\u001b[1m${text}\u001b[22m`,
	inverse: (text: string) => text,
	bg: (_token: string, text: string) => text,
} as unknown as Theme;

const CALL_ROLES = ["accent", "toolTitle", "toolOutput"] as const;
const paint = (token: ThemeColor, text: string): string => theme.fg(token, text);
const OSC_OPEN = "\u001b]8;;file:///repo/src/a.ts\u0007";
const OSC_CLOSE = "\u001b]8;;\u0007";

describe("retypeAnsiCall", () => {
	test("demotes a separately painted subject and preserves its OSC 8 link", () => {
		const line = `${paint("toolTitle", theme.bold("read"))} ${OSC_OPEN}${paint("accent", "src/a.ts")}${OSC_CLOSE}`;
		const out = retypeAnsiCall([line], "read", theme, "meta", CALL_ROLES)[0] ?? "";
		expect(stripTerminalSequences(out)).toBe("read src/a.ts");
		expect(out).toContain(OSC_OPEN);
		expect(out).toContain(OSC_CLOSE);
		expect(out).not.toContain(open("accent"));
		expect(out).toContain(open("muted"));
	});

	test("handles a combined SGR subject and strips its bold", () => {
		const line = `${paint("toolTitle", theme.bold("read"))} \u001b[1;32m/path\u001b[0m`;
		const out = retypeAnsiCall([line], "read", theme, "meta", CALL_ROLES)[0] ?? "";
		expect(stripTerminalSequences(out)).toBe("read /path");
		expect(out).not.toContain("\u001b[1;32m");
		expect(out).not.toContain(open("accent"));
		expect(out.slice(0, out.indexOf("/path")).endsWith(open("muted"))).toBe(true);
	});

	test("rewrites the shell prompts and closes bold before the subject", () => {
		const bash = paint("toolTitle", theme.bold("$ ls -la"));
		const out = retypeAnsiCall([bash], "bash", theme, "meta", CALL_ROLES)[0] ?? "";
		expect(stripTerminalSequences(out)).toBe("bash ls -la");
		expect(out).toContain(open("muted"));
		expect(out).toContain("\u001b[22m");
		expect(stripTerminalSequences(out)).not.toContain("$ ");
		const ps = paint("toolTitle", theme.bold("PS> Get-ChildItem"));
		expect(stripTerminalSequences(retypeAnsiCall([ps], "powershell", theme, "meta", CALL_ROLES)[0] ?? "")).toBe(
			"powershell Get-ChildItem",
		);
	});

	test("paints a wrapped tail as subject while keeping its link", () => {
		const head = paint("toolTitle", theme.bold("$ long command"));
		const tail = `${OSC_OPEN}\u001b[1;32mcontinued\u001b[0m${OSC_CLOSE}`;
		const out = retypeAnsiCall([head, tail], "bash", theme, "meta", CALL_ROLES);
		const paintedTail = out[1] ?? "";
		expect(stripTerminalSequences(paintedTail)).toBe("continued");
		expect(paintedTail).toContain(OSC_OPEN);
		expect(paintedTail).toContain(OSC_CLOSE);
		expect(paintedTail).not.toContain("\u001b[1;32m");
		expect(paintedTail).toContain(open("muted"));
	});

	test("leaves a line untouched when the tool name is not the visible first word", () => {
		const unrelated = paint("toolTitle", theme.bold("[skill] read src"));
		expect(retypeAnsiCall([unrelated], "read", theme, "meta", CALL_ROLES)).toEqual([unrelated]);
		const longer = paint("toolTitle", theme.bold("reading src"));
		expect(retypeAnsiCall([longer], "read", theme, "meta", CALL_ROLES)).toEqual([longer]);
		const linked = `${OSC_OPEN}${paint("toolTitle", theme.bold("read"))} src${OSC_CLOSE}`;
		const out = retypeAnsiCall([linked], "read", theme, "meta", CALL_ROLES)[0] ?? "";
		expect(out).toContain(OSC_OPEN);
	});
});

describe("respellAnsiLine", () => {
	test("replaces whole path tokens only and never touches an OSC 8 payload", () => {
		const line = `edit ${OSC_OPEN}${paint("muted", "/repo/a.ts")}${OSC_CLOSE} /repo/a.ts /repo/a.ts.bak /repo/a.ts:1-4`;
		const out = respellAnsiLine(line, "/repo/a.ts", "a.ts");
		expect(stripTerminalSequences(out)).toBe("edit a.ts a.ts /repo/a.ts.bak a.ts:1-4");
		expect(out).toContain(OSC_OPEN);
	});

	test("keeps tokenization round-trip intact", () => {
		const sample = `${OSC_OPEN}\u001b[31msrc\u001b[0m ${OSC_CLOSE}`;
		expect(serializeAnsi(tokenizeAnsi(sample))).toBe(sample);
	});
});
