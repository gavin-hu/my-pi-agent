/**
 * Transcript rendering for the `code` tool: call subject, collapsed summary,
 * expanded output, errors and the running marker.
 */

import { describe, expect, test } from "bun:test";
import type { AgentToolResult } from "@earendil-works/pi-agent-core";
import type { Theme } from "@earendil-works/pi-coding-agent";
import { expandHint } from "@gavin-hu/pi-bytefly/lib/surface/tui/glyphs.ts";
import { codeCallSubject, renderCodeCall, renderCodeResult } from "./render.ts";
import type { CodeArgs, CodeDetails } from "./schema.ts";

const plainTheme = {
	fg: (_token: string, text: string) => text,
	bold: (text: string) => text,
	bg: (_token: string, text: string) => text,
} as unknown as Theme;
const HINT = expandHint(plainTheme);

function result(details: CodeDetails, isError = false): AgentToolResult<unknown> {
	return {
		content: [{ type: "text", text: details.error ?? details.output ?? "" }],
		details,
		...(isError ? { isError: true } : {}),
	} as unknown as AgentToolResult<unknown>;
}

function draw(details: CodeDetails, expanded: boolean, isError = false): string[] {
	const args: Partial<CodeArgs> = { action: details.action, query: "auth" };
	const component = renderCodeResult(result(details, isError), { expanded, isPartial: false }, plainTheme, {
		lastComponent: undefined,
		args,
		state: undefined,
		invalidate: () => {},
	});
	return [...component.render(80)];
}

describe("code render", () => {
	test("call subject names the action, operand and useful options", () => {
		expect(codeCallSubject({ action: "explore", query: "auth", maxFiles: 3 })).toBe("explore auth max-files 3");
		expect(codeCallSubject({ action: "search", query: "login", kind: "function", limit: 5 })).toBe(
			"search login kind function limit 5",
		);
		expect(codeCallSubject({ action: "node", file: "auth.ts", offset: 10, limit: 20 })).toBe(
			"node auth.ts from 10 limit 20",
		);
		const call = renderCodeCall({ action: "explore", query: "auth" }, plainTheme, {
			argsComplete: true,
		});
		expect(call.render(80)[0]).toContain("code explore auth");
	});

	test("collapsed shows the summary and expand hint; expanded shows output rows", () => {
		const details: CodeDetails = {
			action: "explore",
			argv: ["explore", "auth", "--path", "/repo"],
			exitCode: 0,
			output: "auth.ts:12-120 login session\nsession.ts:4-40 createSession",
		};
		const collapsed = draw(details, false);
		expect(collapsed).toHaveLength(1);
		expect(collapsed[0]).toContain("explore auth");
		expect(collapsed[0]).toContain("2 lines");
		expect(collapsed[0]).toContain(HINT);
		const expanded = draw(details, true);
		expect(expanded.join("\n")).toContain("auth.ts:12-120 login session");
		expect(expanded.join("\n")).not.toContain(HINT);
	});

	test("expanded shows every row and a successful warning", () => {
		const output = Array.from({ length: 15 }, (_, index) => `line-${index + 1}`).join("\n");
		const details: CodeDetails = {
			action: "explore",
			argv: ["explore", "auth", "--path", "/repo"],
			exitCode: 0,
			output,
			warning: "Results truncated at 10",
		};
		const collapsed = draw(details, false);
		expect(collapsed).toHaveLength(1);
		expect(collapsed.join("\n")).not.toContain("Results truncated");
		const expanded = draw(details, true).join("\n");
		expect(expanded).toContain("Results truncated at 10");
		expect(expanded).toContain("line-1");
		expect(expanded).toContain("line-15");
	});

	test("errors use the shared error row", () => {
		const details: CodeDetails = {
			action: "search",
			argv: [],
			exitCode: 1,
			error: "first sentence. Second sentence.\nThird line.",
		};
		const collapsed = draw(details, false, true);
		expect(collapsed.join("\n")).toContain("first sentence.");
		expect(collapsed.join("\n")).toContain(HINT);
		expect(collapsed.join("\n")).not.toContain("Third line.");
		const expanded = draw(details, true, true);
		expect(expanded.join("\n")).toContain("Third line.");
	});

	test("the running marker names the action while partial", () => {
		const component = renderCodeResult(
			result({ action: "search", argv: [], exitCode: 0 }),
			{ expanded: false, isPartial: true },
			plainTheme,
			{ lastComponent: undefined, args: { action: "search" }, state: undefined, invalidate: () => {} },
		);
		expect(component.render(80).join("\n")).toContain("Running code search");
	});
});
