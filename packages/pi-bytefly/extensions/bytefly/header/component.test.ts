/**
 * The header's closing blank.
 *
 * Pi's `quietStartup: true` branch swaps the built-in header out in place and adds no
 * `Spacer(1)` below it, and the first user message ahead of any transcript child gets
 * none either — so the blank that separates the header from the transcript is this
 * component's, below the help rows and below the rule on a short terminal.
 */

import { describe, expect, test } from "bun:test";
import type { Theme } from "@earendil-works/pi-coding-agent";
import { ByteflyHeader, type HeaderView } from "./component.ts";

function fakeTheme(): Theme {
	return {
		fg: (_token: string, text: string) => text,
		bold: (text: string) => text,
	} as unknown as Theme;
}

function renderHeader(rows: number | undefined): string[] {
	const view: HeaderView = { showVersion: true, halfBlocks: true, pad: 1, rows };
	return new ByteflyHeader(fakeTheme, () => view, "1.0.0").render(120);
}

describe("ByteflyHeader", () => {
	test("ends with a blank row under the help block", () => {
		const lines = renderHeader(40);
		expect(lines.at(-1)).toBe("");
		expect(lines.at(-2)).not.toBe("");
	});

	test("keeps the closing blank on a short terminal with no help rows", () => {
		const lines = renderHeader(10);
		expect(lines.at(-1)).toBe("");
		expect(lines.at(-2)).not.toBe("");
		expect(lines[0]).not.toBe("");
	});
});
