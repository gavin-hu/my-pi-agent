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

function fakeTheme(tokens: string[] = []): Theme {
	return {
		fg: (token: string, text: string) => {
			tokens.push(token);
			return text;
		},
		bold: (text: string) => text,
	} as unknown as Theme;
}

function renderHeader(rows: number | undefined, tokens?: string[]): string[] {
	const view: HeaderView = { showVersion: true, halfBlocks: true, pad: 1, rows };
	return new ByteflyHeader(
		() => fakeTheme(tokens),
		() => view,
		"1.0.0",
	).render(120);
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

	test("paints the mark's second tone with the theme signature, not a category hue", () => {
		const tokens: string[] = [];
		renderHeader(40, tokens);
		expect(tokens).toContain("accent");
		expect(tokens).toContain("borderAccent");
		expect(tokens).not.toContain("mdListBullet");
	});

	test("splits the rule's lead between the two brand tones", () => {
		const view: HeaderView = { showVersion: true, halfBlocks: true, pad: 1, rows: 40 };
		const theme = {
			fg: (token: string, text: string) => (text === "" ? "" : `{${token}:${text}}`),
			bold: (text: string) => text,
		} as unknown as Theme;
		const lines = new ByteflyHeader(
			() => theme,
			() => view,
			"1.0.0",
		).render(80);
		const rule = lines.find((line) => line.includes("─"));
		expect(rule).toContain("{accent:──}");
		expect(rule).toContain("{borderAccent:──}");
	});
});
