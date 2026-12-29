/**
 * The grep/find/ls list blocks: the host's truncation warning survives the pack's
 * cap, the settled hit/entry count lands on the call line in the one subject role,
 * and the hidden-row note counts what expanding actually adds.
 */

import { describe, expect, test } from "bun:test";
import type { ExtensionAPI, Theme } from "@earendil-works/pi-coding-agent";
import { type Component, Container, stripTerminalSequences, Text, visibleWidth } from "@earendil-works/pi-tui";
import { expandHint } from "@gavin-hu/pi-bytefly/lib/surface/tui/glyphs.ts";
import { diffBody, readDiff } from "./diff.ts";
import { listSummary, shellOutcome } from "./outcome.ts";
import { policyFor } from "./policy.ts";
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
	inverse: (text: string) => text,
} as unknown as Theme;

/** The kit's expand hint in this theme, stripped for containment checks. */
const EXPAND = stripTerminalSequences(expandHint(theme));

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

type ReportFailure = (toolName: string, phase: "call" | "result", error: unknown) => void;

function resolverFor(toolName: string, base: Renderer, reportFailure?: ReportFailure): Renderer {
	let resolver: Resolver | undefined;
	const pi = {
		registerToolRenderer: (fn: Resolver) => {
			resolver = fn;
		},
	} as unknown as ExtensionAPI;
	registerToolBlocks(pi, undefined, undefined, reportFailure);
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

interface DrawOptions {
	expanded?: boolean;
	isError?: boolean;
	width?: number;
	argsComplete?: boolean;
	isPartial?: boolean;
	durationMs?: number;
}

function draw(
	resolver: Renderer,
	args: unknown,
	result: HostResult | undefined,
	options: DrawOptions = {},
	session: Session = { state: {} },
): Draw {
	const expanded = options.expanded === true;
	const isPartial = options.isPartial === true;
	const width = options.width ?? 80;
	const common = {
		args,
		cwd: "/repo",
		outputPad: 1,
		expanded,
		isPartial,
		argsComplete: options.argsComplete !== false,
		showImages: false,
		invalidate: () => {},
		durationMs: options.durationMs,
	};
	const call = resolver.renderCall?.(args, theme, {
		...common,
		state: session.state,
		lastComponent: session.call,
		isError: options.isError === true,
	});
	if (call === undefined) throw new Error("no call renderer");
	session.call = call;
	if (result === undefined) return { call: call.render(width), body: [] };
	const body = resolver.renderResult?.(result, { expanded, isPartial }, theme, {
		...common,
		state: session.state,
		lastComponent: undefined,
		isError: options.isError === true,
	});
	if (body === undefined) throw new Error("no result renderer");
	return { call: call.render(width), body: body.render(width) };
}

/** A host-shaped shell renderer: prompt call, output preview, warning row and timer row. */
function hostShellBase(prompt: "$" | "PS>"): Renderer {
	return {
		renderCall(args, active, context) {
			const text = (context.lastComponent as Text | undefined) ?? new Text("", 0, 0);
			const command = (args as { command?: string } | undefined)?.command ?? "";
			text.setText(active.fg("toolTitle", active.bold(`${prompt} ${command}`)));
			return text;
		},
		renderResult(result, options, active, context) {
			const text = (context.lastComponent as Text | undefined) ?? new Text("", 0, 0);
			const output = result.content
				.filter((block) => block.type === "text")
				.map((block) => block.text ?? "")
				.join("\n")
				.trim();
			const state = context.state as Record<string, unknown>;
			const details = (result.details ?? {}) as {
				truncation?: { truncated?: boolean };
				fullOutputPath?: string;
			};
			let out =
				output === ""
					? ""
					: `\n${output
							.split("\n")
							.map((line) => active.fg("toolOutput", line))
							.join("\n")}`;
			if (details.truncation?.truncated === true || details.fullOutputPath !== undefined) {
				out += `\n${active.fg("warning", "[Truncated: host warning]")}`;
			}
			if (state.startedAt !== undefined)
				out += `\n${active.fg("muted", options.isPartial ? "Elapsed 1.0s" : "Took 4.2s")}`;
			else if (!options.isPartial && context.durationMs !== undefined) out += `\n${active.fg("muted", "Took 4.2s")}`;
			text.setText(out);
			return text;
		},
	};
}

/** A host-shaped write renderer: the content preview under the call line. */
function hostWriteBase(): Renderer {
	return {
		renderCall(args, active, context) {
			const text = (context.lastComponent as Text | undefined) ?? new Text("", 0, 0);
			const path = (args as { path?: string } | undefined)?.path ?? "";
			const content = (args as { content?: string } | undefined)?.content ?? "";
			let out = active.fg("toolTitle", active.bold(`write ${path}`));
			if (content !== "") {
				out += `\n\n${content
					.split("\n")
					.map((line) => active.fg("toolOutput", line))
					.join("\n")}`;
			}
			text.setText(out);
			return text;
		},
		renderResult() {
			return new Container();
		},
	};
}

/** A host-shaped read renderer: the path call line and toolOutput body. */
function hostReadBase(): Renderer {
	return {
		renderCall(args, active, context) {
			const text = (context.lastComponent as Text | undefined) ?? new Text("", 0, 0);
			const path = (args as { path?: string } | undefined)?.path ?? "";
			text.setText(`${active.fg("toolTitle", active.bold("read"))} ${active.fg("accent", path)}`);
			return text;
		},
		renderResult(result, _options, active, context) {
			const text = (context.lastComponent as Text | undefined) ?? new Text("", 0, 0);
			const output = result.content
				.filter((block) => block.type === "text")
				.map((block) => block.text ?? "")
				.join("\n");
			text.setText(
				`\n${output
					.split("\n")
					.map((line) => active.fg("toolOutput", line))
					.join("\n")}`,
			);
			return text;
		},
	};
}

interface EditPreviewBox {
	preview?: { diff?: string; error?: string };
}

/** A host-shaped edit renderer: its Box carries the preview once the args settle. */
function hostEditBase(preview: { diff?: string; error?: string }): Renderer {
	const box: EditPreviewBox = {};
	return {
		renderCall(_args, _theme, context) {
			box.preview = context.argsComplete === true ? preview : undefined;
			return box as unknown as Component;
		},
		renderResult() {
			return new Container();
		},
	};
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

	test("counts hidden rows from the rendered body when wrapped rows grow", () => {
		const resolver = resolverFor("grep", hostListBase(GREP_CALL, 15, undefined));
		const lines = Array.from({ length: 14 }, (_, index) => `src/file${index}.ts:${index + 1}: ${"word ".repeat(12)}`);
		const result: HostResult = { content: [{ type: "text", text: lines.join("\n") }] };
		const session: Session = { state: {} };
		const collapsed = draw(resolver, { pattern: "needle", path: "src" }, result, { width: 24 }, session);
		const expanded = draw(resolver, { pattern: "needle", path: "src" }, result, { width: 24, expanded: true }, session);
		const match = /… (\d+) more lines/.exec(plain(collapsed.body));
		expect(match).not.toBeNull();
		const hidden = Number(match?.[1]);
		expect(hidden).toBe(textLines(expanded.body).length - (textLines(collapsed.body).length - 1));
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

describe("tool policy and row state", () => {
	test("classifies the special tools and leaves an unknown tool generic", () => {
		expect(policyFor("edit")).toMatchObject({ resultOnCall: true, packDrawn: true });
		expect(policyFor("write")).toMatchObject({ resultOnCall: true, write: true });
		expect(policyFor("grep")).toMatchObject({ compacted: true, listNoun: "hit" });
		expect(policyFor("find")).toMatchObject({ compacted: true, listNoun: "entry" });
		expect(policyFor("ls")).toMatchObject({ compacted: true, listNoun: "entry" });
		expect(policyFor("bash")).toMatchObject({ shell: true });
		expect(policyFor("powershell")).toMatchObject({ shell: true });
		expect(policyFor("read")).toMatchObject({ foldedError: true });
		expect(policyFor("mcp__fresh")).toEqual(policyFor("some_unknown_tool"));
	});

	test("reads list counts and shell outcomes through the typed adapters", () => {
		expect(listSummary("grep", { content: [{ type: "text", text: "No matches found" }] })).toEqual({
			count: 0,
			noun: "hit",
		});
		expect(listSummary("ls", { content: [{ type: "text", text: "(empty directory)" }] })).toEqual({
			count: 0,
			noun: "entry",
		});
		expect(listSummary("read", { content: [{ type: "text", text: "a file" }] })).toBeUndefined();
		const failed = shellOutcome(
			{ content: [{ type: "text", text: "\n\nCommand exited with code 7" }], details: undefined },
			{ isPartial: false, isError: true },
		);
		expect(failed).toMatchObject({ exit: 7, failed: true });
		const warning = shellOutcome(
			{
				content: [{ type: "text", text: "out" }],
				details: { truncation: { truncated: true, truncatedBy: "lines", outputLines: 2, totalLines: 9 } },
			},
			{ isPartial: false, isError: false, durationMs: 100 },
		);
		expect(warning.warnings).toEqual(["Truncated: showing 2 of 9 lines"]);
	});

	test("tolerates streaming base failures and reports unexpected ones", () => {
		const failures: Array<{ tool: string; phase: string; message: string }> = [];
		const report: ReportFailure = (tool, phase, error) => {
			failures.push({ tool, phase, message: error instanceof Error ? error.message : String(error) });
		};
		const base: Renderer = {
			renderCall() {
				throw new Error("call failed");
			},
			renderResult() {
				return new Container();
			},
		};
		const resolver = resolverFor("bash", base, report);
		const streaming = draw(resolver, { command: "x" }, undefined, { isPartial: true }, { state: {} });
		expect(plain(streaming.call)).toContain("bash x");
		expect(failures).toEqual([]);
		const settled = draw(resolver, { command: "x" }, undefined, { isPartial: false }, { state: {} });
		expect(plain(settled.call)).toContain("bash x");
		expect(failures).toEqual([{ tool: "bash", phase: "call", message: "call failed" }]);

		const resultFailures: Array<{ tool: string; phase: string; message: string }> = [];
		const resultBase: Renderer = {
			renderCall(_args, active, context) {
				const text = (context.lastComponent as Text | undefined) ?? new Text("", 0, 0);
				text.setText(active.fg("toolTitle", active.bold("grep")));
				return text;
			},
			renderResult() {
				throw new Error("result failed");
			},
		};
		const resultResolver = resolverFor("grep", resultBase, (tool, phase, error) => {
			resultFailures.push({ tool, phase, message: error instanceof Error ? error.message : String(error) });
		});
		const partial = draw(
			resultResolver,
			{ pattern: "x" },
			{ content: [{ type: "text", text: "hit" }] },
			{ isPartial: true },
			{ state: {} },
		);
		expect(plain(partial.body)).toContain("hit");
		expect(resultFailures).toEqual([]);
		const final = draw(
			resultResolver,
			{ pattern: "x" },
			{ content: [{ type: "text", text: "hit" }] },
			{},
			{ state: {} },
		);
		expect(plain(final.body)).toContain("hit");
		expect(resultFailures).toEqual([{ tool: "grep", phase: "result", message: "result failed" }]);
	});

	test("hands the host its own component back across repaints through the row state", () => {
		const seen: unknown[] = [];
		let created: Component | undefined;
		const base: Renderer = {
			renderCall(_args, active, context) {
				const previous = context.lastComponent;
				seen.push(previous);
				const text = (previous as Text | undefined) ?? new Text("", 0, 0);
				if (previous === undefined) created = text;
				text.setText(active.fg("toolTitle", active.bold("grep")));
				return text;
			},
			renderResult() {
				return new Container();
			},
		};
		const resolver = resolverFor("grep", base);
		const session: Session = { state: {} };
		draw(resolver, { pattern: "x" }, undefined, {}, session);
		draw(resolver, { pattern: "x" }, undefined, {}, session);
		expect(seen[0]).toBeUndefined();
		expect(seen[1]).toBe(created);
	});
});

describe("built-in command and file blocks", () => {
	test("bash puts exit status, duration and the host warning on the call line and strips them from the body", () => {
		const resolver = resolverFor("bash", hostShellBase("$"));
		const ok = draw(
			resolver,
			{ command: "cat big.log" },
			{
				content: [
					{
						type: "text",
						text: "line one\nline two\n\n[Showing lines 1-2 of 9. Full output: /tmp/pi-bash-x.log]",
					},
				],
				details: {
					truncation: { truncated: true, truncatedBy: "lines", outputLines: 2, totalLines: 9 },
					fullOutputPath: "/tmp/pi-bash-x.log",
				},
			},
			{ durationMs: 3400, width: 120 },
		);
		expect(plain(ok.call).trim()).toBe(
			"bash cat big.log · exit 0 · 3.4s · [Full output: /tmp/pi-bash-x.log. Truncated: showing 2 of 9 lines]",
		);
		expect(ok.call.join("\n")).toContain(open("warning"));
		const narrow = draw(
			resolver,
			{ command: "cat big.log" },
			{
				content: [
					{
						type: "text",
						text: "line one\nline two\n\n[Showing lines 1-2 of 9. Full output: /tmp/pi-bash-x.log]",
					},
				],
				details: {
					truncation: { truncated: true, truncatedBy: "lines", outputLines: 2, totalLines: 9 },
					fullOutputPath: "/tmp/pi-bash-x.log",
				},
			},
			{ durationMs: 3400 },
		);
		for (const line of textLines(narrow.call)) expect(line.length).toBeLessThanOrEqual(80);
		const narrowCall = plain(narrow.call).replace(/\s+/g, " ");
		expect(narrowCall).toContain("exit 0");
		expect(narrowCall).toContain("3.4s");
		expect(narrowCall).toContain("Truncated: showing 2 of 9 lines");
		const body = plain(ok.body);
		expect(body).toContain("line one");
		expect(body).not.toContain("Showing lines");
		expect(body).not.toContain("Truncated: showing");
		expect(body).not.toContain("Took");
		expect(body).not.toContain("host warning");

		const failed = draw(
			resolver,
			{ command: "false" },
			{ content: [{ type: "text", text: "boom\n\nCommand exited with code 2" }] },
			{ isError: true, durationMs: 120 },
		);
		expect(plain(failed.call).trim()).toBe("bash false · exit 2 · 120ms");
		expect(failed.call.join("\n")).toContain(open("error"));
		expect(plain(failed.body)).toContain("boom");
		expect(plain(failed.body)).not.toContain("Command exited with code");
	});

	test("powershell PS> prompt retypes like $ with its outcome on the call line", () => {
		const resolver = resolverFor("powershell", hostShellBase("PS>"));
		const drawn = draw(
			resolver,
			{ command: "Get-ChildItem" },
			{ content: [{ type: "text", text: "a.txt" }] },
			{ durationMs: 100 },
		);
		expect(plain(drawn.call).trim()).toBe("powershell Get-ChildItem · exit 0 · 100ms");
		expect(plain(drawn.call)).not.toContain("PS>");
		expect(drawn.call.join("\n")).toContain(open("muted"));
		expect(drawn.call.join("\n")).not.toContain(open("accent"));
	});

	test("write puts the success lines/bytes summary on the call line's first row only", () => {
		const resolver = resolverFor("write", hostWriteBase());
		const ok = draw(
			resolver,
			{ path: "src/a.ts", content: "a\nb" },
			{ content: [{ type: "text", text: "Successfully wrote to src/a.ts" }] },
		);
		const lines = textLines(ok.call);
		expect(lines[0]?.trim()).toBe("write src/a.ts · 2 lines · 3 B");
		expect(plain(ok.call).match(/3 B/g)).toHaveLength(1);
		expect(lines.slice(1).join("\n")).toContain("a");
		expect(lines.slice(1).join("\n")).toContain("b");

		const single = draw(
			resolver,
			{ path: "src/b.ts", content: "one line\n" },
			{ content: [{ type: "text", text: "Successfully wrote to src/b.ts" }] },
		);
		expect(textLines(single.call)[0]?.trim()).toBe("write src/b.ts · 1 line · 9 B");

		const failed = draw(
			resolver,
			{ path: "src/c.ts", content: "x" },
			{ content: [{ type: "text", text: "Permission denied" }] },
			{ isError: true },
		);
		expect(plain(failed.call)).not.toContain("line");
	});

	test("read renders its error lines folded in bad ink", () => {
		const resolver = resolverFor("read", hostReadBase());
		const error = {
			content: [{ type: "text", text: "Error: first sentence. Second sentence.\nThird line." }],
		};
		const collapsed = draw(resolver, { path: "src/missing.ts" }, error, { isError: true });
		const collapsedBody = plain(collapsed.body);
		expect(collapsedBody).toContain("first sentence.");
		expect(collapsedBody).toContain(EXPAND);
		expect(collapsedBody).not.toContain("Third line.");
		expect(collapsed.body.join("\n")).toContain(open("error"));
		expect(collapsed.body.join("\n")).not.toContain(open("toolOutput"));

		const expanded = draw(resolver, { path: "src/missing.ts" }, error, {
			isError: true,
			expanded: true,
		});
		expect(plain(expanded.body)).toContain("Third line.");
		expect(expanded.body.join("\n")).toContain(open("error"));
	});

	test("edit renders the host preview before its result, folds preview and settled errors, and adds a perceptible duration", () => {
		const previewDiff = "+1 const stale = true\n-1 const stale = false";
		const streaming = draw(
			resolverFor("edit", hostEditBase({ diff: previewDiff })),
			{ path: "src/a.ts", oldText: "stale = false", newText: "stale = true" },
			undefined,
			{ argsComplete: true, isPartial: true },
		);
		expect(plain(streaming.call)).toContain("edit src/a.ts");
		expect(plain(streaming.call)).toContain("1 + const stale = true");
		expect(plain(streaming.call)).toContain("1 - const stale = false");

		const previewError = draw(
			resolverFor("edit", hostEditBase({ error: "Could not find the exact text. Second sentence." })),
			{ path: "src/a.ts", oldText: "x", newText: "y" },
			undefined,
			{ argsComplete: true, isPartial: true },
		);
		const foldedPreview = plain(previewError.call);
		expect(foldedPreview).toContain("Could not find the exact text.");
		expect(foldedPreview).toContain(EXPAND);
		expect(foldedPreview).not.toContain("Second sentence.");
		expect(previewError.call.join("\n")).toContain(open("error"));

		const resolver = resolverFor("edit", hostEditBase({ diff: previewDiff }));
		const settledError = draw(
			resolver,
			{ path: "src/a.ts", oldText: "x", newText: "y" },
			{ content: [{ type: "text", text: "Error: first sentence. Second sentence.\nThird line." }] },
			{ isError: true, argsComplete: true, durationMs: 3200 },
		);
		const errorBody = plain(settledError.call);
		expect(errorBody).toContain("first sentence.");
		expect(errorBody).toContain(EXPAND);
		expect(errorBody).not.toContain("Third line.");
		expect(errorBody).not.toContain("stale = true");
		expect(settledError.call.join("\n")).toContain(open("error"));
		expect(plain(settledError.call)).toContain("3.2s");

		const quick = draw(
			resolver,
			{ path: "src/a.ts", oldText: "x", newText: "y" },
			{
				content: [{ type: "text", text: "done" }],
				details: { diff: "+1 const settled = true\n-1 const old = false" },
			},
			{ argsComplete: true, durationMs: 400 },
		);
		expect(plain(quick.call)).toContain("+1 −1");
		expect(plain(quick.call)).not.toContain("400ms");
		expect(plain(quick.call)).toContain("const settled = true");
		expect(plain(quick.call)).not.toContain("stale = true");
	});

	test("edit diff wraps wide glyphs by terminal columns and fits narrow widths", () => {
		const doc = readDiff("+1 const 漢字漢字漢字漢字漢字 = 1");
		for (const width of [20, 12, 8, 5]) {
			const lines = diffBody(doc, width, theme, { expanded: true });
			for (const line of lines) expect(visibleWidth(line)).toBeLessThanOrEqual(width);
		}
		const wrapped = diffBody(doc, 20, theme, { expanded: true });
		expect(textLines(wrapped).some((line) => line.includes("\\"))).toBe(true);
	});
});
