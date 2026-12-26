/**
 * The user-message nameplate: its two-row shape at a width, the widths that
 * drop it, and the single Markdown transformer Pi keeps for the extension.
 */

import { describe, expect, test } from "bun:test";
import type { ExtensionAPI, MarkdownTransformContext } from "@earendil-works/pi-coding-agent";
import { visibleWidth } from "@earendil-works/pi-tui";
import { MESSAGE_CONFIG } from "./config.ts";
import { nameplate, styleMessage, styleUserMessage } from "./format.ts";
import { registerUserMessage } from "./register.ts";

function context(messageType: string, availableWidth = 20): MarkdownTransformContext {
	return { messageType, availableWidth } as unknown as MarkdownTransformContext;
}

describe("nameplate", () => {
	test("is the label padded to the width with a full-width rule after it", () => {
		const plate = nameplate(20);
		expect(plate).toBe(
			`## ${MESSAGE_CONFIG.label}${" ".repeat(20 - visibleWidth(MESSAGE_CONFIG.label))}${MESSAGE_CONFIG.ruleGlyph.repeat(20)}`,
		);
		expect(plate?.startsWith(`## ${MESSAGE_CONFIG.label}`)).toBe(true);
	});

	test("is dropped when not even the label fits", () => {
		expect(nameplate(2)).toBeUndefined();
		expect(nameplate(0)).toBeUndefined();
		expect(nameplate(visibleWidth(MESSAGE_CONFIG.label))).toBeDefined();
	});
});

describe("styleUserMessage and styleMessage", () => {
	test("puts the nameplate above a non-empty user message", () => {
		const out = styleUserMessage("hello", context("user", 20));
		expect(out.startsWith(`## ${MESSAGE_CONFIG.label}`)).toBe(true);
		expect(out.endsWith("\n\nhello")).toBe(true);
	});

	test("leaves an empty message, another role and a too-narrow width alone", () => {
		expect(styleUserMessage("   ", context("user", 20))).toBe("   ");
		expect(styleUserMessage("hello", context("assistant", 20))).toBe("hello");
		expect(styleUserMessage("hello", context("user", 1))).toBe("hello");
	});

	test("the dispatcher marks user messages and passes every other role through", () => {
		expect(styleMessage("hello", context("user", 20))).toContain(MESSAGE_CONFIG.label);
		expect(styleMessage("hello", context("assistant", 20))).toBe("hello");
	});
});

describe("registerUserMessage", () => {
	test("registers exactly one Markdown transformer that styles like the formatter", () => {
		const transformers: Array<(markdown: string, context: MarkdownTransformContext) => string> = [];
		const pi = {
			registerMarkdownTransformer: (transformer: (markdown: string, context: MarkdownTransformContext) => string) => {
				transformers.push(transformer);
			},
		} as unknown as ExtensionAPI;
		registerUserMessage(pi);
		expect(transformers).toHaveLength(1);
		expect(transformers[0]?.("hello", context("user", 20))).toBe(styleMessage("hello", context("user", 20)));
	});
});
