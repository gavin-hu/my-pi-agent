/**
 * The grep/find/ls list blocks: the host's truncation warning survives the pack's
 * cap, the settled hit/entry count lands on the call line in the one subject role,
 * and the hidden-row note counts what expanding actually adds.
 */

import { describe, expect, test } from "bun:test";
import type { ExtensionAPI, Theme } from "@earendil-works/pi-coding-agent";
import { type Component, stripTerminalSequences, Text } from "@earendil-works/pi-tui";
import { registerToolBlocks } from "./register.ts";

const CODE: Record<string, number> = {
	toolTitle: 31,
	accent: 32,
	toolOutput: 33,
	muted: 34,
	dim: 35,
	warning: 36,
	error: 91,
	text: 37,
	success: 92,
	borderMuted: 90,
	border: 90,
	mdListBullet: 95,
	mdCode: 96,
	customMessageLabel: 97,
};

function open(token: string): string {
	return `\u001b[${CODE[token] ?? 37}m`;
}

const theme = {
	fg: (token: string, text: string) => `${open(token)}${text}\u001b[39m`,
	bold: (text: string) => `\u001b[1m${text}\u001b[22m`,
	bg: (_token: string, text: string) => text,
} as unknown as Theme;

interface HostResult {
	content: ReadonlyArray<{ type: string; text?: string }>;
	details?: unknown;
}

interface Renderer {
	renderCall?: (args: unknown, theme: Theme, context: Record<string, unknown>) => Component;
	renderResult?: (
		result: HostResult,
		options: { expanded: boolean; isPartial?: boolean },
		theme: Theme,
		context: Record<string, unknown>,
	) => Component;
}

type Resolver = (toolName: string, next: () => Renderer | undefined) => Renderer;

function resolverFor(toolName: string, base: Renderer): Renderer {
	let resolver: Resolver | undefined;
	const pi = {
		registerToolRenderer: (fn: Resolver) => {
			resolver = fn;
		},
	} as unknown as ExtensionAPI;
	registerToolBlocks(pi);
	const wrapped = resolver?.(toolName, () => base);
	if (wrapped === undefined) throw new Error(`no renderer for ${toolName}`);
	return wrapped;
}

function hostListBase(callLine: (theme: Theme) => string, cap: number, warning: string | undefined): Renderer {
	return {
		renderCall(_args, active, context) {
			const text = (context.lastComponent as Text | undefined) ?? new Text("", 0, 0);
			text.setText(callLine(active));
			return text;
		},
		renderResult(result, options, active, context) {
			const text = (context.lastComponent as Text | undefined) ?? new Text("", 0, 0);
			const output = result.content
				.filter((block) => block.type === "text")
				.map((block) => block.text ?? "")
				.join("\n")
				.trim();
			const lines = output === "" ? [] : output.split("\n");
			const max = options.expanded ? lines.length : cap;
			const shown = lines.slice(0, max);
			const remaining = lines.length - shown.length;
			let out = `\n${shown.map((line) => active.fg("toolOutput", line)).join("\n")}`;
			if (remaining > 0) {
				out += `${active.fg("muted", `\n... (${remaining} more lines,`)} ctrl+o to expand${active.fg("muted", ")")}`;
			}
			if (warning !== undefined) out += `\n${active.fg("warning", warning)}`;
			text.setText(out);
			return text;
		},
	};
}

const GREP_CALL = (active: Theme): string =>
	`${active.fg("toolTitle", active.bold("grep"))} ${active.fg("accent", "/needle/")}` +
	`${active.fg("toolOutput", " in src")}${active.fg("toolOutput", " (glob *.ts)")}${active.fg("toolOutput", " limit 10")}`;

const FIND_CALL = (active: Theme): string =>
	`${active.fg("toolTitle", active.bold("find"))} ${active.fg("accent", "*.ts")}` +
	`${active.fg("toolOutput", " in src")}${active.fg("toolOutput", " (limit 10)")}`;

const LS_CALL = (active: Theme): string =>
	`${active.fg("toolTitle", active.bold("ls"))} ${active.fg("accent", "src")}` +
	`${active.fg("toolOutput", " (limit 500)")}`;

interface Session {
	state: Record<string, unknown>;
	call?: Component;
}

interface Draw {
	call: readonly string[];
	body: readonly string[];
}

function draw(
	resolver: Renderer,
	args: unknown,
	result: HostResult,
	options: { expanded?: boolean; isError?: boolean; width?: number },
	session: Session = { state: {} },
): Draw {
	const expanded = options.expanded === true;
	const common = {
		args,
		cwd: "/repo",
		outputPad: 1,
		expanded,
		isPartial: false,
		argsComplete: true,
		showImages: false,
		invalidate: () => {},
	};
	const call = resolver.renderCall?.(args, theme, {
		...common,
		state: session.state,
		lastComponent: session.call,
		isError: false,
	});
	if (call === undefined) throw new Error("no call renderer");
	session.call = call;
	const body = resolver.renderResult?.(result, { expanded, isPartial: false }, theme, {
		...common,
		state: session.state,
		lastComponent: undefined,
		isError: options.isError === true,
	});
	if (body === undefined) throw new Error("no result renderer");
	const width = options.width ?? 80;
	return { call: call.render(width), body: body.render(width) };
}

function textLines(lines: readonly string[]): string[] {
	return lines.map((line) => stripTerminalSequences(line));
}

function plain(lines: readonly string[]): string {
	return textLines(lines).join("\n");
}

function grepLines(count: number): string[] {
	return Array.from({ length: count }, (_, index) => `src/a${index}.ts:${index + 1}: needle`);
}

describe("grep/find/ls list blocks", () => {
	test("grep counts hits on the call line in one subject role and keeps the host warning", () => {
		const resolver = resolverFor("grep", hostListBase(GREP_CALL, 15, "[Truncated: 100 matches limit]"));
		const result: HostResult = {
			content: [{ type: "text", text: grepLines(30).join("\n") }],
			details: { matchLimitReached: 100 },
		};
		const session: Session = { state: {} };
		const collapsed = draw(resolver, { pattern: "needle", path: "src" }, result, {}, session);

		const call = collapsed.call.join("\n");
		expect(plain(collapsed.call).trim()).toBe("grep /needle/ in src (glob *.ts) limit 10 · 30 hits");
		expect(call).not.toContain(open("accent"));
		expect(call).not.toContain(open("toolOutput"));
		expect(call).toContain(open("muted"));

		const body = plain(collapsed.body);
		expect(body).toContain("src/a9.ts");
		expect(body).not.toContain("src/a10.ts");
		expect(body).toContain("20 more lines");
		expect(body).toContain("[Truncated: 100 matches limit]");
		expect(textLines(collapsed.body)).toHaveLength(12);
		expect(body.indexOf("20 more lines")).toBeLessThan(body.indexOf("[Truncated: 100 matches limit]"));

		const expanded = draw(resolver, { pattern: "needle", path: "src" }, result, { expanded: true }, session);
		const expandedBody = plain(expanded.body);
		expect(expandedBody).toContain("src/a29.ts");
		expect(expandedBody).not.toContain("more lines");
		expect(expandedBody).toContain("[Truncated: 100 matches limit]");
		expect(plain(expanded.call).match(/30 hits/g)).toHaveLength(1);
	});

	test("grep counts match rows, not context rows", () => {
		const resolver = resolverFor("grep", hostListBase(GREP_CALL, 15, undefined));
		const result: HostResult = {
			content: [
				{
					type: "text",
					text: ["src/a.ts:1: needle", "src/a.ts-2- context", "src/a.ts:3: needle"].join("\n"),
				},
			],
		};
		const drawn = draw(resolver, { pattern: "needle", path: "src" }, result, {});
		expect(plain(drawn.call).trim()).toContain("· 2 hits");
		expect(plain(drawn.body)).not.toContain("more lines");
	});

	test("find and ls count entries and keep a warning below a short body", () => {
		const find = resolverFor("find", hostListBase(FIND_CALL, 20, "[Truncated: 10 results limit]"));
		const found = draw(
			find,
			{ pattern: "*.ts", path: "src" },
			{ content: [{ type: "text", text: ["src/a.ts", "src/b.ts", "src/c.ts"].join("\n") }] },
			{},
		);
		expect(plain(found.call).trim()).toContain("find *.ts in src (limit 10) · 3 entries");
		expect(found.call.join("\n")).not.toContain(open("accent"));
		expect(found.call.join("\n")).not.toContain(open("toolOutput"));
		expect(plain(found.body)).toContain("src/c.ts");
		expect(plain(found.body)).toContain("[Truncated: 10 results limit]");

		const ls = resolverFor("ls", hostListBase(LS_CALL, 20, "[Truncated: 25 entries limit]"));
		const entries = Array.from({ length: 25 }, (_, index) => `e${index}`);
		const listed = draw(
			ls,
			{ path: "src", limit: 500 },
			{
				content: [
					{
						type: "text",
						text: `${entries.join("\n")}\n\n[25 entries limit reached. Use limit=50 for more]`,
					},
				],
				details: { entryLimitReached: 25 },
			},
			{},
		);
		expect(plain(listed.call).trim()).toContain("ls src (limit 500) · 25 entries");
		expect(listed.call.join("\n")).not.toContain(open("accent"));
		expect(listed.call.join("\n")).not.toContain(open("toolOutput"));
		expect(plain(listed.body)).toContain("17 more lines");
		expect(plain(listed.body)).toContain("[Truncated: 25 entries limit]");
	});

	test("keeps every row of a wrapped host warning and counts an empty listing as zero", () => {
		const ls = resolverFor("ls", hostListBase(LS_CALL, 20, "[Truncated: 12 entries limit, 50.0KB limit]"));
		const entries = Array.from({ length: 12 }, (_, index) => `e${index}`);
		const wrapped = draw(
			ls,
			{ path: "src", limit: 500 },
			{ content: [{ type: "text", text: entries.join("\n") }] },
			{ width: 40 },
		);
		const warningLines = textLines(wrapped.body).slice(
			textLines(wrapped.body).findIndex((line) => line.includes("[Truncated:")),
		);
		expect(warningLines.join("\n")).toMatch(/50\.0KB[\s\S]*limit\]/);
		expect(plain(wrapped.call).trim()).toContain("· 12 entries");

		const empty = draw(ls, { path: "src" }, { content: [{ type: "text", text: "(empty directory)" }] }, {});
		expect(plain(empty.call).trim()).toContain("· 0 entries");
		expect(plain(empty.body)).toContain("(empty directory)");
	});

	test("does not count an error result", () => {
		const grep = resolverFor("grep", hostListBase(GREP_CALL, 15, undefined));
		const failed = draw(
			grep,
			{ pattern: "needle", path: "src" },
			{ content: [{ type: "text", text: "Error: Path not found" }] },
			{ isError: true },
		);
		expect(plain(failed.call).trim()).not.toContain("hits");
	});
});
