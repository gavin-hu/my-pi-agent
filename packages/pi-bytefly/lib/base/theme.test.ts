/**
 * The theme document, resolved: four facts a reader of a theme file leans on, each anchored.
 *
 * The module exists because four readers walked a theme's `vars` their own way, so what is proved here
 * is that the walk has one answer: a literal stays itself, a var name follows to its colour, a chain
 * that reaches itself is refused by name rather than by the stack, and an index no ratio can measure
 * says so. The shipped files are checked too — every theme file is a document whose name matches its
 * stem and whose tokens resolve, so a renamed palette cannot leave a file pointing at nothing, and
 * every theme covers the Pi roles the transcript components bytefly does not own still read.
 */

import { describe, expect, test } from "bun:test";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { type ThemeDocument, type ThemeFile, asThemeDocument, ink, inkOn, resolve } from "./theme.ts";

/** A palette to resolve against, written the way a theme file writes one. */
const theme: ThemeDocument = {
	vars: { canvas: "#0d1117", accent: "#35d0e0", alias: "accent", ring: "ring" },
	colors: { accent: "accent", text: "#c9d1d9", gold: "ring", plain: "" },
	export: { pageBg: "canvas", cardBg: "canvas", infoBg: "canvas" },
};

describe("a theme's colour values", () => {
	test("leaves a literal, an empty value and an index as they are", () => {
		expect(resolve(theme, "#35d0e0")).toBe("#35d0e0");
		expect(resolve(theme, "#abc")).toBe("#abc");
		expect(resolve(theme, "")).toBe("");
		expect(resolve(theme, 42)).toBe(42);
	});

	test("follows a var name, and a var that names another", () => {
		expect(resolve(theme, "accent")).toBe("#35d0e0");
		expect(resolve(theme, "alias")).toBe("#35d0e0");
	});

	test("refuses a name the theme does not declare", () => {
		expect(() => resolve(theme, "nope")).toThrow("unknown color value or var: nope");
	});

	test("refuses a chain that reaches itself, naming the path", () => {
		expect(() => resolve(theme, "ring")).toThrow("circular var reference: ring -> ring");
	});

	test("reads a colour as six digits, and the terminal's own as nothing", () => {
		expect(ink(theme, "#abc")).toBe("#aabbcc");
		expect(ink(theme, "#c9d1d9")).toBe("#c9d1d9");
		expect(ink(theme, "")).toBeUndefined();
		expect(ink(theme, undefined)).toBeUndefined();
	});

	test("refuses an index, because no ratio can read one", () => {
		expect(() => ink(theme, 42)).toThrow("theme uses 256-color index 42, which has no fixed luminance");
	});

	test("reads a surface from the canvas var or from a token's own colour", () => {
		expect(inkOn(theme, "canvas")).toBe("#0d1117");
		expect(inkOn(theme, "text")).toBe("#c9d1d9");
		expect(inkOn(theme, "plain")).toBeUndefined();
	});
});

describe("a theme file, narrowed", () => {
	test("is a document when its three maps are there", () => {
		const document = { vars: { canvas: "#0d1117" }, colors: {}, export: { pageBg: "canvas" } };
		expect(asThemeDocument(document)?.vars.canvas).toBe("#0d1117");
	});

	test("is nothing when a map is missing, or the value is not one", () => {
		expect(asThemeDocument({ vars: {}, colors: {} })).toBeUndefined();
		expect(asThemeDocument({ vars: {}, colors: {}, export: [] })).toBeUndefined();
		expect(asThemeDocument(null)).toBeUndefined();
		expect(asThemeDocument("bytefly-cool")).toBeUndefined();
	});

	test("is nothing when a map's value has the wrong shape", () => {
		expect(asThemeDocument({ vars: { canvas: 1 }, colors: {}, export: {} })).toBeUndefined();
		expect(asThemeDocument({ vars: {}, colors: { text: true }, export: {} })).toBeUndefined();
		expect(asThemeDocument({ vars: {}, colors: {}, export: { pageBg: {} } })).toBeUndefined();
	});
});

describe("the palettes this pack ships", () => {
	const dir = fileURLToPath(new URL("../../themes/", import.meta.url));
	const files = readdirSync(dir)
		.filter((file) => file.endsWith(".json"))
		.map((file) => file.slice(0, -".json".length))
		.sort();

	test("covers both canvases with a shipped file", () => {
		const canvasesOf = (file: ThemeFile): Set<string> => {
			const canvases = new Set<string>();
			for (const name of Object.keys(file.vars)) {
				const match = /^web-(dark|light)-/.exec(name);
				if (match?.[1] !== undefined) canvases.add(match[1]);
			}
			return canvases;
		};
		const filesWithBoth = files.filter((name) => {
			const file = JSON.parse(readFileSync(join(dir, `${name}.json`), "utf8")) as ThemeFile;
			const canvases = canvasesOf(file);
			return canvases.has("dark") && canvases.has("light");
		});
		expect(filesWithBoth.length).toBeGreaterThan(0);
	});

	test("reads every shipped file as a theme document whose name matches its stem and resolves", () => {
		for (const name of files) {
			const file = JSON.parse(readFileSync(join(dir, `${name}.json`), "utf8")) as ThemeFile;
			const document = asThemeDocument(file);
			if (!document) throw new Error(`${name}.json is not a theme document`);
			expect(file.name).toBe(name);
			expect(["dark", "light"]).toContain(file.appearance);
			for (const value of [...Object.values(document.colors), ...Object.values(document.export ?? {})]) {
				expect(resolve(document, value)).toBeDefined();
			}
		}
	});

	/**
	 * The Pi color roles read by transcript components bytefly does not render itself:
	 * `UserMessageComponent` / `AssistantMessageComponent`, the Markdown those messages and the
	 * fallback custom/skill/summary bodies share, `CustomMessageComponent`, the skill/branch/compaction
	 * boxes, `CompactedHistoryNoticeComponent`, `BashExecutionComponent`, `ToolExecutionComponent`'s
	 * fallback and diff roles, and the chat status rows (`dim` / `warning` / `error`). Keeping them in
	 * every shipped file keeps those surfaces in the bytefly palette without replacing the host.
	 */
	const TRANSCRIPT_ROLES = [
		"userMessageBg",
		"userMessageText",
		"thinkingText",
		"text",
		"muted",
		"dim",
		"error",
		"warning",
		"success",
		"accent",
		"border",
		"borderMuted",
		"mdHeading",
		"mdLink",
		"mdLinkUrl",
		"mdCode",
		"mdCodeBlock",
		"mdCodeBlockBorder",
		"mdQuote",
		"mdQuoteBorder",
		"mdHr",
		"mdListBullet",
		"customMessageBg",
		"customMessageLabel",
		"customMessageText",
		"bashMode",
		"toolPendingBg",
		"toolSuccessBg",
		"toolErrorBg",
		"toolTitle",
		"toolOutput",
		"toolDiffAdded",
		"toolDiffRemoved",
		"toolDiffContext",
		"syntaxComment",
		"syntaxKeyword",
		"syntaxFunction",
		"syntaxVariable",
		"syntaxString",
		"syntaxNumber",
		"syntaxType",
		"syntaxOperator",
		"syntaxPunctuation",
	] as const;

	test("covers every Pi role the default transcript components read, with only customMessageBg transparent", () => {
		for (const name of files) {
			const file = JSON.parse(readFileSync(join(dir, `${name}.json`), "utf8")) as ThemeFile;
			const document = asThemeDocument(file);
			if (!document) throw new Error(`${name}.json is not a theme document`);
			const missing = TRANSCRIPT_ROLES.filter((role) => document.colors[role] === undefined);
			expect(missing, `${name}.json is missing transcript role(s)`).toEqual([]);
			const empty = TRANSCRIPT_ROLES.filter(
				(role) => role !== "customMessageBg" && resolve(document, document.colors[role] ?? "") === "",
			);
			expect(empty, `${name}.json leaves a transcript role empty`).toEqual([]);
			expect(resolve(document, document.colors.customMessageBg ?? ""), `${name}.json paints the fallback box`).toBe("");
		}
	});
});
