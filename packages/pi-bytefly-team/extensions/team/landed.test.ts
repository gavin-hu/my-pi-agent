/**
 * The landing transcript block: registered under its own custom type, sanitized, railed, and
 * wrapped so the `/reload` clause reaches every column without an ellipsis.
 */

import { describe, expect, test } from "bun:test";
import type { Theme } from "@earendil-works/pi-coding-agent";
import { type Component, visibleWidth } from "@earendil-works/pi-tui";
import { GLYPHS } from "@gavin-hu/pi-bytefly/lib/surface/tui/glyphs.ts";
import { LANDED_TYPE, registerLanded } from "./tui/landed.ts";

const theme = {
	fg: (_token: string, text: string) => text,
	bold: (text: string) => text,
	bg: (_token: string, text: string) => text,
} as unknown as Theme;

type Renderer = (
	message: { content: unknown },
	options: { expanded: boolean; outputPad: number },
	theme: Theme,
) => Component | undefined;

function setup(): Map<string, Renderer> {
	const renderers = new Map<string, Renderer>();
	const pi = {
		registerMessageRenderer: (customType: string, renderer: Renderer) => {
			renderers.set(customType, renderer);
		},
	} as unknown as Parameters<typeof registerLanded>[0];
	registerLanded(pi);
	return renderers;
}

function componentOf(content: unknown, outputPad = 0): Component | undefined {
	const renderer = setup().get(LANDED_TYPE);
	if (renderer === undefined) throw new Error("the landed renderer was not registered");
	return renderer({ content }, { expanded: false, outputPad }, theme);
}

function render(content: unknown, width: number, outputPad = 0): readonly string[] {
	const component = componentOf(content, outputPad);
	if (component === undefined) throw new Error("the landed renderer returned no component");
	return component.render(width);
}

const RECORD = [
	"board: Landed: merge 1a2b3c4d — land the card",
	"proof: 12 files changed, 340 insertions, 12 deletions",
	"reload: this merge took 2 modules out of the tree — /reload every pane opened before it, before its next team call: /reload src/old/a.ts, src/old/b.ts",
	"published: main",
	"branch: card-1889",
].join("\n");

function withoutRail(lines: readonly string[]): string {
	return lines
		.map((line) => line.replace(/^\s*(?:╎\s*)?/, ""))
		.join(" ")
		.replace(/\s+/g, " ")
		.trim();
}

describe("the landed transcript renderer", () => {
	test("registers under the landed custom type and keeps Pi's fallback for empty content", () => {
		expect(setup().has(LANDED_TYPE)).toBe(true);
		expect(componentOf("")).toBeUndefined();
		expect(componentOf("   \n  ")).toBeUndefined();
		expect(componentOf([{ type: "text", text: "board: landed" }])).toBeDefined();
	});

	test("wraps the reload clause under the rail at narrow and standard widths without clipping", () => {
		for (const width of [40, 80]) {
			const lines = render(RECORD, width, 1);
			expect(lines[0]).toStartWith(" board:");
			expect(lines.some((line) => line.startsWith(` ${GLYPHS.divider} `))).toBe(true);
			expect(lines.join("\n")).not.toContain("…");
			for (const line of lines) {
				expect(visibleWidth(line)).toBeLessThanOrEqual(width);
			}
			const text = withoutRail(lines);
			expect(text).toContain(
				"reload: this merge took 2 modules out of the tree — /reload every pane opened before it, before its next team call: /reload src/old/a.ts, src/old/b.ts",
			);
			expect(text).toContain("branch: card-1889");
		}
	});

	test("respects outputPad on both the headline and the railed body", () => {
		const lines = render("board: landed\npublished: main", 60, 2);
		expect(lines[0]).toStartWith("  board: landed");
		expect(lines.some((line) => line.startsWith(`  ${GLYPHS.divider} `))).toBe(true);
	});

	test("sanitizes control characters before painting the block", () => {
		const lines = render("board: Landed\u001b[31m red\u0007 done", 60, 0);
		const joined = lines.join("\n");
		expect(joined).not.toMatch(/[\u0000-\u0008\u000b-\u001f\u007f]/);
		expect(joined).toContain("red");
	});
});
