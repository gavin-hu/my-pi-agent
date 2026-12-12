/**
 * The one body this package draws: `edit`'s diff.
 *
 * The host's renderer wraps a long row outside its number and mark fields, so a
 * continuation arrives with neither; `result.details.diff` carries both fields
 * intact, so the block reads that and draws its own grid. These cases hold the
 * seam: the pack draws when a diff is there, the host draws when it is not, and
 * the diff appears exactly once.
 */

import { describe, expect, test } from "bun:test";
import { stripTerminalSequences, Text, visibleWidth } from "@earendil-works/pi-tui";
import { createFakePi, fakeTheme, toolRenderContext } from "../../../../../test/helpers/fakes.ts";
import { registerToolBlocks } from "./register.ts";

const ARGS = { path: "src/greet.ts", edits: [{ oldText: "a", newText: "b" }] };

const DIFF = [
	" 1 export function greet(name: string) {",
	"-2   return `Hello, ${name}!`;",
	"+2   return `Hello, ${name}, welcome back!`;",
	" 3 }",
].join("\n");

/** A base renderer that says where it was asked, and records that it was. */
function baseRenderer(seen: string[]): {
	renderCall: () => Text;
	renderResult: () => Text;
} {
	return {
		renderCall: () => {
			seen.push("call");
			return new Text("HOST CALL", 0, 0);
		},
		renderResult: () => {
			seen.push("result");
			return new Text("HOST RESULT", 0, 0);
		},
	};
}

/** The block, drawn once at a width, with the theme's escapes stripped. */
function draw(details: unknown, width = 80): { lines: string[]; seen: string[] } {
	const seen: string[] = [];
	const { pi, toolRenderers } = createFakePi();
	registerToolBlocks(pi);
	const wrapped = toolRenderers[0]?.("edit", () => baseRenderer(seen) as never);
	const state: Record<string, unknown> = {};
	const context = toolRenderContext({ args: ARGS, state, outputPad: 0 });
	const call = wrapped?.renderCall?.(ARGS, fakeTheme, context);
	const result = wrapped?.renderResult?.(
		{ content: [], details },
		{ expanded: false, isPartial: false },
		fakeTheme,
		context,
	);
	const lines = [...(call?.render(width) ?? []), ...(result?.render(width) ?? [])].map((line) =>
		stripTerminalSequences(line),
	);
	return { lines, seen };
}

describe("drawing the diff", () => {
	test("draws the grid itself: headline with its size, then railed rows", () => {
		const { lines, seen } = draw({ diff: DIFF });
		expect(seen, "the host's renderer is not asked for a diff the pack draws").toEqual([]);
		expect(lines[0]).toContain("edit src/greet.ts");
		expect(lines[0]).toContain("+1 \u22121");
		expect(lines.slice(1).every((line) => line.startsWith("\u254e") || line.trimStart().startsWith("\u254e"))).toBe(
			true,
		);
		expect(lines.slice(1).join("\n"), "a removed row keeps its mark").toContain("2 - ");
		expect(lines.slice(1).join("\n"), "an added row keeps its mark").toContain("2 + ");
	});

	test("draws the diff once: the result half says nothing under it", () => {
		const seen: string[] = [];
		const { pi, toolRenderers } = createFakePi();
		registerToolBlocks(pi);
		const wrapped = toolRenderers[0]?.("edit", () => baseRenderer(seen) as never);
		const state: Record<string, unknown> = {};
		const context = toolRenderContext({ args: ARGS, state, outputPad: 0 });
		wrapped?.renderCall?.(ARGS, fakeTheme, context);
		const result = wrapped?.renderResult?.(
			{ content: [], details: { diff: DIFF } },
			{ expanded: false, isPartial: false },
			fakeTheme,
			context,
		);
		expect(result?.render(80)).toEqual([]);
	});

	test("keeps every row inside the width, at the widths a block is drawn at", () => {
		for (const width of [80, 48, 40]) {
			const { lines } = draw({ diff: DIFF }, width);
			for (const line of lines)
				expect(visibleWidth(line), `${JSON.stringify(line)} at ${width}`).toBeLessThanOrEqual(width);
			expect(
				lines.some((line) => line.includes("\u2026")),
				`nothing is cut at ${width}`,
			).toBe(false);
		}
	});
});

describe("falling back to the host", () => {
	test("a result with no diff is handed to the host's renderer", () => {
		const { lines, seen } = draw({});
		expect(seen).toEqual(["result"]);
		expect(lines[0]).toContain("edit src/greet.ts");
		expect(lines.join("\n")).toContain("HOST RESULT");
	});

	test("an empty diff is no diff", () => {
		const { lines, seen } = draw({ diff: "" });
		expect(seen).toEqual(["result"]);
		expect(lines.join("\n")).toContain("HOST RESULT");
	});
});
