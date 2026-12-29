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
import {
	asThemeDocument,
	channels,
	distance,
	hue,
	hueGap,
	ink,
	inkOn,
	linear,
	luminance,
	mix,
	oklab,
	ratio,
	resolve,
	simulate,
	type ThemeDocument,
	type ThemeFile,
	withAlpha,
} from "./theme.ts";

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

	test("refuses a name the theme does not declare, including inherited prototype names", () => {
		expect(() => resolve(theme, "nope")).toThrow("unknown color value or var: nope");
		expect(() => resolve(theme, "toString")).toThrow("unknown color value or var: toString");
	});

	test("refuses a non-hex value in the colour arithmetic instead of producing NaN", () => {
		expect(() => channels("not-a-colour")).toThrow("not a hex colour");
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

/**
 * The colour arithmetic: the metric that other suites measure with, held to facts anyone can check.
 *
 * A helper that quietly measured nothing would let every floor in the pack pass by default, so each
 * case here is an anchor rather than an implementation detail: black against white is 21:1 and 100 in
 * OKLab, a hue is the one the wheel says, an arc is the shorter one, and a simulation collapses the pair
 * a colour-blind reader loses while it keeps the pair they do not.
 */
describe("the colour arithmetic", () => {
	test("reads a hex as channels, in both spellings", () => {
		expect(channels("#0d1117")).toEqual([13, 17, 23]);
		expect(channels("#fff")).toEqual([255, 255, 255]);
		expect(channels(" #7bd88f ")).toEqual([123, 216, 143]);
	});

	test("linearizes on IEC's knee, so black stays black and white stays white", () => {
		expect(linear("#000000")).toEqual([0, 0, 0]);
		expect(linear("#ffffff")).toEqual([1, 1, 1]);
		expect(luminance("#ffffff")).toBeCloseTo(1, 5);
		expect(luminance("#000000")).toBeCloseTo(0, 5);
	});

	test("puts WCAG's two anchors where WCAG puts them", () => {
		expect(ratio("#ffffff", "#000000")).toBeCloseTo(21, 1);
		expect(ratio("#0d1117", "#0d1117")).toBeCloseTo(1, 5);
		// The brand's accent on its own canvas, which is the number the palette is read against.
		expect(ratio("#7aa2ff", "#0d1117")).toBeCloseTo(7.6, 1);
	});

	test("carries the ledger the palette is presented on, measured rather than quoted", () => {
		// Every role against the canvas it is drawn on, in both appearances. These are the numbers a
		// presentation cites, so they live here rather than in a hand: a retune that moves one fails
		// here instead of in prose nobody re-reads.
		const rows: ReadonlyArray<readonly [string, string, number]> = [
			["brand", "#7aa2ff", 7.61],
			["fly", "#ffd866", 13.76],
			["ok", "#7ed491", 10.56],
			["warn", "#ffab70", 10.19],
			["stop", "#ff7b72", 7.51],
		];
		const lightRows: ReadonlyArray<readonly [string, string, number]> = [
			["brand", "#0e7490", 5.36],
			["fly", "#8a6100", 5.54],
			["ok", "#1a7f4b", 5.02],
			["warn", "#9d4b00", 6.1],
			["stop", "#c81e3c", 5.67],
		];
		for (const [role, ink, on] of rows) expect(ratio(ink, "#0d1117"), `dark ${role}`).toBeCloseTo(on, 1);
		for (const [role, ink, on] of lightRows) expect(ratio(ink, "#ffffff"), `light ${role}`).toBeCloseTo(on, 1);
	});

	test("mixes toward the second colour, and returns the inputs at the ends", () => {
		expect(mix("#161b22", "#c9d1d9", 0)).toBe("#161b22");
		expect(mix("#161b22", "#c9d1d9", 1)).toBe("#c9d1d9");
		// The raised plane the web kit derives from the dark theme's surface and text.
		expect(mix("#161b22", "#c9d1d9", 0.06)).toBe("#21262d");
	});

	test("states each role's hue, as the wheel does", () => {
		expect(hue("#35d0e0")).toBeCloseTo(185.6, 1);
		expect(hue("#ffc857")).toBeCloseTo(40.4, 1);
		expect(hue("#7bd88f")).toBeCloseTo(132.9, 1);
		expect(hue("#ea7f28")).toBeCloseTo(26.9, 1);
		expect(hue("#ff6b6b")).toBeCloseTo(0, 1);
		// Grey has no hue; 0 is the answer rather than NaN.
		expect(hue("#808080")).toBe(0);
	});

	test("measures the shorter arc, never the subtraction", () => {
		// The light theme's stop sits at 349.4° and its warn at 28.7°: 39.3° apart, not 320.7°.
		expect(hueGap("#c81e3c", "#9d4b00")).toBeCloseTo(39.25, 1);
		expect(hueGap("#9d4b00", "#c81e3c")).toBeCloseTo(39.25, 1);
		// The one this card exists to separate: gold against the amber it used to sit beside.
		expect(hueGap("#ffc857", "#e3b341")).toBeCloseTo(1.87, 1);
		expect(hueGap("#ffc857", "#ea7f28")).toBeCloseTo(13.45, 1);
		expect(hueGap("#35d0e0", "#35d0e0")).toBe(0);
	});

	test("spans black to white in OKLab, so a distance is a step a reader can see", () => {
		expect(distance("#000000", "#ffffff")).toBeCloseTo(100, 0);
		expect(distance("#ffc857", "#ea7f28")).toBeGreaterThan(8);
		// Two inks a hundredth apart are one ink: the plateau a gate is for.
		expect(distance("#ffc857", "#ffc957")).toBeLessThan(1);
	});

	test("names the space it returns, so a caller can read it back", () => {
		const [lightness, , other] = oklab("#ffc857");
		expect(lightness).toBeGreaterThan(0.8);
		// A gold sits on the yellow-blue axis with a positive b, which is what survives a deutan projection.
		expect(other).toBeGreaterThan(0.1);
	});

	test("simulates a deficiency as a colour, not as a number", () => {
		expect(simulate("#ff6b6b", "deutan")).toMatch(/^#[0-9a-f]{6}$/);
		expect(simulate("#ff6b6b", "deutan")).not.toBe(simulate("#ff6b6b", "protan"));
		expect(simulate("#000000", "deutan")).toBe("#000000");
		expect(simulate("#ffffff", "deutan")).toBe("#ffffff");
	});

	test("states a translucent colour as the theme's own at a share", () => {
		// A page's tinted row and a card's paper are both one theme colour at an alpha, so the spelling
		// is `rgba()` of the same channels — in either hex spelling, and with the share as given.
		expect(withAlpha("#35d0e0", 0.08)).toBe("rgba(53,208,224,0.08)");
		expect(withAlpha("#fff", 1)).toBe("rgba(255,255,255,1)");
		expect(withAlpha("#0d1117", 0)).toBe("rgba(13,17,23,0)");
	});

	test("collapses the pair a deutan reader loses, and keeps the pair they do not", () => {
		const apart = (kind: "deutan" | "protan", one: string, other: string): number =>
			distance(simulate(one, kind), simulate(other, kind));
		// Stop against ok is the classic red-green collapse: closer once simulated than before.
		expect(apart("deutan", "#ff6b6b", "#7bd88f")).toBeLessThan(distance("#ff6b6b", "#7bd88f"));
		// Cyan against gold moves on the blue-yellow axis, which survives, so it keeps its step.
		expect(apart("deutan", "#35d0e0", "#ffc857")).toBeGreaterThan(8);
		expect(apart("protan", "#35d0e0", "#ffc857")).toBeGreaterThan(8);
	});
});
