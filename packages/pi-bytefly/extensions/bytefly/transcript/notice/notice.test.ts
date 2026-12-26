/**
 * The transcript notice block: the headline and its railed rows, the cap with
 * its `… N more` note, the sanitization of every field, and the renderer
 * registration that leaves a details-less message to Pi.
 */

import { describe, expect, test } from "bun:test";
import type { ExtensionAPI, Theme } from "@earendil-works/pi-coding-agent";
import { stripTerminalSequences, visibleWidth } from "@earendil-works/pi-tui";
import { NOTICE_TYPE, type NoticeDetails } from "@gavin-hu/pi-bytefly/lib/host/notice.ts";
import { createPadStore } from "../../pad.ts";
import { DEFAULT_RAIL_GLYPH, createRailSource } from "../../chrome.ts";
import { NoticeComponent, noticeLines } from "./component.ts";
import { NOTICE_CONFIG } from "./config.ts";
import { registerNotice } from "./register.ts";

function recordingTheme(): { theme: Theme; paints: Array<{ token: string; text: string }> } {
	const paints: Array<{ token: string; text: string }> = [];
	const theme = {
		fg: (token: string, text: string) => {
			paints.push({ token, text });
			return text;
		},
		bold: (text: string) => text,
		bg: (_token: string, text: string) => text,
	} as unknown as Theme;
	return { theme, paints };
}

function details(overrides: Partial<NoticeDetails> = {}): NoticeDetails {
	return {
		source: "bytefly",
		title: "Records with no rate",
		severity: "info",
		items: [{ label: "a/b", detail: "2 records" }],
		...overrides,
	};
}

describe("noticeLines", () => {
	test("draws the headline and the railed rows within the width", () => {
		const { theme } = recordingTheme();
		const lines = noticeLines(details(), theme, 60);
		const joined = lines.map((line) => stripTerminalSequences(line)).join("\n");
		expect(joined).toContain("bytefly");
		expect(joined).toContain("Records with no rate");
		expect(joined).toContain("a/b");
		expect(joined).toContain("2 records");
		for (const line of lines) expect(visibleWidth(line)).toBeLessThanOrEqual(60);
	});

	test("caps the rows and counts the rest", () => {
		const { theme } = recordingTheme();
		const items = Array.from({ length: NOTICE_CONFIG.maxItems + 2 }, (_, index) => ({
			label: `row-${index}`,
		}));
		const lines = noticeLines(details({ items }), theme, 80);
		const joined = stripTerminalSequences(lines.join("\n"));
		expect(joined).toContain(`row-${NOTICE_CONFIG.maxItems - 1}`);
		expect(joined).not.toContain(`row-${NOTICE_CONFIG.maxItems}`);
		expect(joined).toContain("… 2 more");
	});

	test("sanitizes every untrusted field", () => {
		const { theme } = recordingTheme();
		const lines = noticeLines(
			{
				source: "src\u001b[31m",
				title: "ti\u0007tle",
				severity: "info",
				items: [{ label: "la\u001bbel", detail: "de\u0007tail" }],
			},
			theme,
			80,
		);
		const joined = lines.join("\n");
		expect(joined).not.toContain("\u001b");
		expect(joined).not.toContain("\u0007");
	});

	test("paints the headline title by the notice's severity and the rail by the worst row", () => {
		const plain = recordingTheme();
		noticeLines(details({ severity: "warn" }), plain.theme, 80);
		expect(plain.paints.some((paint) => paint.token === "warning" && paint.text === "Records with no rate")).toBe(true);

		const bad = recordingTheme();
		noticeLines(details({ severity: "info", items: [{ label: "x", severity: "bad" }] }), bad.theme, 80);
		// The rail glyph is the last paint the block makes, and it carries the worst row.
		expect(bad.paints.at(-1)?.token).toBe("error");
		const info = recordingTheme();
		noticeLines(details(), info.theme, 80);
		expect(info.paints.at(-1)?.token).toBe("muted");
	});

	test("indents the headline by the pad and places the rail in the body's first column", () => {
		const { theme } = recordingTheme();
		const free = noticeLines(details(), theme, 80, 0);
		const padded = noticeLines(details(), theme, 80, 2);
		expect(stripTerminalSequences(free[0] ?? "").startsWith("bytefly")).toBe(true);
		expect((padded[0] ?? "").startsWith("  ")).toBe(true);
		expect(stripTerminalSequences(padded[1] ?? "").startsWith(`  ${DEFAULT_RAIL_GLYPH}`)).toBe(true);
		expect(stripTerminalSequences(free[1] ?? "").startsWith(DEFAULT_RAIL_GLYPH)).toBe(true);
	});
});

describe("NoticeComponent", () => {
	test("renders the same lines for a width and drops the memo on invalidate", () => {
		const { theme } = recordingTheme();
		const component = new NoticeComponent(details(), theme, 0, DEFAULT_RAIL_GLYPH);
		const first = component.render(60);
		expect(component.render(60)).toEqual(first);
		component.invalidate();
		expect(component.render(60)).toEqual(first);
	});
});

describe("registerNotice", () => {
	test("registers the shared notice type and leaves a details-less message to Pi", () => {
		const renderers = new Map<string, (message: unknown, options: unknown, theme: Theme) => unknown>();
		const pi = {
			registerMessageRenderer: (
				type: string,
				renderer: (message: unknown, options: unknown, theme: Theme) => unknown,
			) => {
				renderers.set(type, renderer);
			},
		} as unknown as ExtensionAPI;
		registerNotice(pi, createPadStore(2), createRailSource("+"));
		const renderer = renderers.get(NOTICE_TYPE);
		expect(renderer).toBeDefined();
		const { theme } = recordingTheme();
		expect(renderer?.({ details: undefined }, { outputPad: 0 }, theme)).toBeUndefined();

		const component = renderer?.({ details: details() }, { outputPad: 0 }, theme);
		expect(component).toBeInstanceOf(NoticeComponent);
	});
});
