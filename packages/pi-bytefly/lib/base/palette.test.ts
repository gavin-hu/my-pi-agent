/**
 * The palettes this pack ships, held to the floors a reader leans on: contrast on every plane a
 * palette paints, role separation and colour-vision survival, grounds and syntax that stay apart,
 * a light canvas's hairline visible, and a reasoning scale of five real steps.
 *
 * The arithmetic is `./theme.ts`'s own, so the palette and the suite cannot measure in two
 * arithmetics. The shipped files state both their terminal palette and the web token set per
 * canvas; this suite reads every one of them, for every shipped theme.
 */

import { describe, expect, test } from "bun:test";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { asThemeDocument, distance, hueGap, isHex, ratio, resolve, simulate, type ThemeDocument } from "./theme.ts";

const AA = 4.5;
const AA_LARGE = 3;
const SEPARATION = 10;
const LUMEN_STEP = 1.5;
const CVD_STEP = 8;
const PLANE_STEP = 3;
const GROUND_STEP = 8;
const SEARCH_STEP = 4;
const KEYWORD_STEP = 10;
const NUMBER_STEP = 4;

type InkRole = "text" | "muted" | "dim" | "accent" | "signature" | "success" | "warn" | "danger";

interface Palette {
	readonly page: string;
	readonly appearance?: "dark" | "light";
	readonly ink: Readonly<Record<InkRole, string>>;
	readonly planes: Readonly<{ canvas: string; surface: string; raised: string }>;
	readonly soft: Readonly<{ success?: string; danger?: string; search?: string; warn?: string }>;
	readonly onAccent: string;
	readonly onSignature?: string;
	readonly insetInteractive?: string;
	readonly grounds?: Readonly<{ selection: string; search: string }>;
	readonly searchSoft?: string;
	readonly keyword?: string;
	readonly string?: string;
	readonly number?: string;
	readonly mdCode?: string;
	readonly diffRemoved?: string;
	readonly listBullet?: string;
	readonly thinking?: readonly string[];
	readonly frame?: Readonly<{ border: string; strong: string }>;
	readonly hues?: ReadonlyArray<readonly [string, string]>;
}

interface ShippedTheme {
	readonly stem: string;
	readonly appearance: string;
	readonly document: ThemeDocument;
	readonly vars: Record<string, string>;
}

const DIR = fileURLToPath(new URL("../../themes/", import.meta.url));
const shipped: ShippedTheme[] = readdirSync(DIR)
	.filter((file) => file.endsWith(".json"))
	.map((file) => {
		const stem = file.slice(0, -".json".length);
		const raw = JSON.parse(readFileSync(join(DIR, file), "utf8")) as {
			appearance?: unknown;
			vars?: Record<string, string>;
		};
		const document = asThemeDocument(raw);
		if (document === undefined) throw new Error(`${file} is not a theme document`);
		const vars = Object.fromEntries(Object.entries(raw.vars ?? {}).map(([key, value]) => [key, value]));
		return { stem, appearance: typeof raw.appearance === "string" ? raw.appearance : "dark", document, vars };
	})
	.sort((one, other) => one.stem.localeCompare(other.stem));

function need(vars: Record<string, string>, key: string): string {
	const value = vars[key];
	if (value === undefined) throw new Error(`theme is missing ${key}`);
	return value;
}

/** Every var a palette's colors and export maps reach, following alias chains. */
function referencedVars(theme: ShippedTheme): Set<string> {
	const reached = new Set<string>();
	const visit = (value: string | number): void => {
		if (typeof value !== "string" || value === "" || isHex(value)) return;
		if (/^oklch\(/i.test(value) || /^okhsl\(/i.test(value)) return;
		if (!(value in theme.vars) || reached.has(value)) return;
		reached.add(value);
		visit(theme.vars[value] ?? "");
	};
	for (const value of Object.values(theme.document.colors)) visit(value);
	for (const value of Object.values(theme.document.export ?? {})) visit(value);
	return reached;
}

/** One terminal palette: the vars its `colors` roles resolve through. */
function terminalOf(theme: ShippedTheme): Palette {
	const vars = theme.vars;
	const ink: Record<InkRole, string> = {
		text: need(vars, "text"),
		muted: need(vars, "muted"),
		dim: need(vars, "dim"),
		accent: need(vars, "accent"),
		signature: need(vars, "signature"),
		success: need(vars, "success"),
		warn: need(vars, "warning"),
		danger: need(vars, "danger"),
	};
	const hue = (token: string): string | undefined => {
		const value = theme.document.colors[token];
		if (value === undefined) return undefined;
		const resolved = resolve(theme.document, value);
		return typeof resolved === "string" && resolved.startsWith("#") ? resolved : undefined;
	};
	const hues: Array<readonly [string, string]> = [];
	for (const token of ["accent", "mdListBullet", "mdCode", "success", "warning"]) {
		const colour = hue(token);
		if (colour !== undefined) hues.push([token, colour]);
	}
	return {
		page: `${theme.stem} terminal`,
		appearance: theme.appearance === "light" ? "light" : "dark",
		ink,
		planes: {
			canvas: need(vars, "canvas"),
			surface: need(vars, "canvasSubtle"),
			raised: need(vars, "canvasRaised"),
		},
		soft: {
			success: need(vars, "successBg"),
			danger: need(vars, "errorBg"),
			search: need(vars, "searchBg"),
		},
		onAccent: need(vars, "canvas"),
		grounds: { selection: need(vars, "selectionBg"), search: need(vars, "searchBg") },
		keyword: need(vars, "syntaxKeyword"),
		string: need(vars, "syntaxString"),
		number: need(vars, "syntaxNumber"),
		mdCode: hue("mdCode"),
		diffRemoved: need(vars, "diffRemoved"),
		listBullet: hue("mdListBullet"),
		thinking: ["thinkingLow", "thinkingMedium", "thinkingHigh", "thinkingXhigh", "thinkingMax"]
			.map((token) => hue(token))
			.filter((colour): colour is string => colour !== undefined),
		hues,
	};
}

/** One web palette: a `<appearance>`'s `web-<appearance>-<token>` vars. */
function webOf(theme: ShippedTheme, appearance: string): Palette | undefined {
	const prefix = `web-${appearance}-`;
	const vars = theme.vars;
	if (vars[`${prefix}canvas`] === undefined) return undefined;
	const token = (name: string): string => need(vars, `${prefix}${name}`);
	return {
		page: `${theme.stem} web ${appearance}`,
		appearance: appearance === "light" ? "light" : "dark",
		ink: {
			text: token("text"),
			muted: token("muted"),
			dim: token("dim"),
			accent: token("accent"),
			signature: token("signature"),
			success: token("success"),
			warn: token("warn"),
			danger: token("danger"),
		},
		planes: { canvas: token("canvas"), surface: token("surface"), raised: token("raised") },
		soft: {
			success: token("success-soft"),
			danger: token("danger-soft"),
			search: token("search-soft"),
			warn: token("warn-soft"),
		},
		onAccent: token("on-accent"),
		onSignature: token("on-signature"),
		insetInteractive: token("inset-interactive"),
		searchSoft: token("search-soft"),
		keyword: token("tok-keyword"),
		string: token("tok-string"),
		number: token("tok-number"),
		mdCode: token("md-code"),
		thinking: ["low", "medium", "high", "xhigh", "max"].map((level) => token(`thinking-${level}`)),
		frame: { border: token("border"), strong: token("border-strong") },
	};
}

const palettes: Palette[] = shipped.flatMap((theme) => {
	const list: Palette[] = [terminalOf(theme)];
	for (const appearance of ["dark", "light"]) {
		const web = webOf(theme, appearance);
		if (web !== undefined) list.push(web);
	}
	return list;
});

/** The five roles that mean different things, by the ink each is painted in. */
const ROLE_INK: ReadonlyArray<readonly [role: string, ink: InkRole]> = [
	["brand", "accent"],
	["fly", "signature"],
	["ok", "success"],
	["warn", "warn"],
	["stop", "danger"],
];

/** Pairs a non-colour mark separates instead of a colour, each with its mark. */
const MARKED: ReadonlyArray<readonly [readonly [string, string], string]> = [
	[["brand", "fly"], "mark against link text"],
	[["ok", "warn"], "✓ against !"],
	[["warn", "stop"], "! against ✕"],
];
const waived = new Set(MARKED.map(([pair]) => [...pair].sort().join("|")));

function contrastProblems(palette: Palette): string[] {
	const problems: string[] = [];
	const say = (on: string, fg: string, bg: string, floor: number): void => {
		const got = ratio(fg, bg);
		if (got < floor) problems.push(`${palette.page}: ${on} is ${got.toFixed(2)}:1, under ${floor}:1`);
	};
	for (const [plane, colour] of [
		["canvas", palette.planes.canvas],
		["surface", palette.planes.surface],
		["raised", palette.planes.raised],
	] as const) {
		for (const role of ["text", "muted", "dim", "accent", "success", "warn"] as const) {
			say(`${role} on ${plane}`, palette.ink[role], colour, AA);
		}
		if (palette.mdCode !== undefined) say(`mdCode on ${plane}`, palette.mdCode, colour, AA);
		if (palette.appearance === "dark") say(`signature on ${plane}`, palette.ink.signature, colour, AA);
		say(`danger on ${plane}`, palette.ink.danger, colour, AA);
	}
	say("on-accent on accent", palette.onAccent, palette.ink.accent, AA);
	if (palette.onSignature !== undefined)
		say("on-signature on signature", palette.onSignature, palette.ink.signature, AA);
	say("canvas on success", palette.planes.canvas, palette.ink.success, AA_LARGE);
	if (palette.soft.success !== undefined) say("success on success-soft", palette.ink.success, palette.soft.success, AA);
	if (palette.soft.danger !== undefined) say("danger on danger-soft", palette.ink.danger, palette.soft.danger, AA);
	if (palette.soft.warn !== undefined) {
		say("warn on warn-soft", palette.ink.warn, palette.soft.warn, AA);
		say("text on warn-soft", palette.ink.text, palette.soft.warn, AA);
		say("muted on warn-soft", palette.ink.muted, palette.soft.warn, AA);
	}
	if (palette.soft.search !== undefined) {
		say("warn on search paper", palette.ink.warn, palette.soft.search, AA);
		say("text on search paper", palette.ink.text, palette.soft.search, AA);
	}
	if (palette.searchSoft !== undefined) {
		say("muted on search paper", palette.ink.muted, palette.searchSoft, AA);
		say("dim on search paper", palette.ink.dim, palette.searchSoft, AA);
	}
	if (palette.insetInteractive !== undefined)
		say("inset-interactive on canvas", palette.insetInteractive, palette.planes.canvas, AA_LARGE);
	return problems;
}

function distinctnessProblems(palette: Palette): string[] {
	const problems: string[] = [];
	for (let index = 0; index < ROLE_INK.length; index++) {
		for (let next = index + 1; next < ROLE_INK.length; next++) {
			const [one, oneInk] = ROLE_INK[index] as readonly [string, InkRole];
			const [other, otherInk] = ROLE_INK[next] as readonly [string, InkRole];
			const a = palette.ink[oneInk];
			const b = palette.ink[otherInk];
			if (hueGap(a, b) < SEPARATION && ratio(a, b) < LUMEN_STEP) {
				problems.push(
					`${palette.page}: ${one} → ${other} is ${hueGap(a, b).toFixed(1)}° and ${ratio(a, b).toFixed(2)}:1 apart`,
				);
			}
			if (waived.has([one, other].sort().join("|"))) continue;
			for (const kind of ["deutan", "protan"] as const) {
				const apart = distance(simulate(a, kind), simulate(b, kind));
				if (apart < CVD_STEP) {
					problems.push(
						`${palette.page}: ${one} → ${other} reads ${apart.toFixed(1)} apart to a ${kind === "deutan" ? "deuteranope" : "protanope"}`,
					);
				}
			}
		}
	}
	if (palette.hues !== undefined) {
		for (let index = 0; index < palette.hues.length; index++) {
			for (let next = index + 1; next < palette.hues.length; next++) {
				const [one, a] = palette.hues[index] as readonly [string, string];
				const [other, b] = palette.hues[next] as readonly [string, string];
				if (hueGap(a, b) < SEPARATION && ratio(a, b) < LUMEN_STEP) {
					problems.push(
						`${palette.page}: categorical ${one} → ${other} is ${hueGap(a, b).toFixed(1)}° and ${ratio(a, b).toFixed(2)}:1 apart`,
					);
				}
			}
		}
	}
	const syntaxPairs: Array<readonly [string, string, string | undefined, string]> = [
		["mdCode", "accent", palette.mdCode, palette.ink.accent],
		["listBullet", "accent", palette.listBullet, palette.ink.accent],
		["number", "warn", palette.number, palette.ink.warn],
		...((palette.page.startsWith("bytefly-cool")
			? ([
					["mdCode", "signature", palette.mdCode, palette.ink.signature],
					["mdCode", "danger", palette.mdCode, palette.ink.danger],
					["string", "success", palette.string, palette.ink.success],
					["keyword", "accent", palette.keyword, palette.ink.accent],
				] as const)
			: []) as ReadonlyArray<readonly [string, string, string | undefined, string]>),
	];
	if (palette.page.startsWith("bytefly-cool") && palette.diffRemoved !== undefined) {
		syntaxPairs.push(["mdCode", "diffRemoved", palette.mdCode, palette.diffRemoved]);
	}
	for (const [one, other, a, b] of syntaxPairs) {
		if (a === undefined) continue;
		if (hueGap(a, b) < SEPARATION && ratio(a, b) < LUMEN_STEP) {
			problems.push(
				`${palette.page}: ${one} → ${other} is ${hueGap(a, b).toFixed(1)}° and ${ratio(a, b).toFixed(2)}:1 apart`,
			);
		}
	}
	return problems;
}

function frameProblems(palette: Palette): string[] {
	if (palette.appearance !== "light" || palette.frame === undefined) return [];
	const problems: string[] = [];
	const hairline = ratio(palette.frame.border, palette.planes.canvas);
	if (hairline < 1.6)
		problems.push(`${palette.page}: light hairline is ${hairline.toFixed(2)}:1 on canvas, under 1.6:1`);
	const strong = ratio(palette.frame.strong, palette.planes.canvas);
	if (strong < 2) problems.push(`${palette.page}: light strong rule is ${strong.toFixed(2)}:1 on canvas, under 2:1`);
	return problems;
}

function thinkingProblems(palette: Palette): string[] {
	const problems: string[] = [];
	const steps = palette.thinking;
	if (steps === undefined) return [`${palette.page}: states no reasoning scale`];
	const distinct = new Set(steps);
	if (distinct.size < steps.length) {
		problems.push(`${palette.page}: reasoning scale has ${distinct.size} distinct values, not ${steps.length}`);
	}
	for (const [index, colour] of steps.entries()) {
		const got = ratio(colour, palette.planes.canvas);
		if (got < AA)
			problems.push(`${palette.page}: thinking step ${index} is ${got.toFixed(2)}:1 on canvas, under ${AA}:1`);
	}
	for (let index = 1; index < steps.length; index++) {
		const apart = distance(steps[index - 1] as string, steps[index] as string);
		if (apart < 2)
			problems.push(`${palette.page}: thinking steps ${index - 1} → ${index} are ${apart.toFixed(1)} apart, under 2`);
	}
	return problems;
}

function geometryProblems(palette: Palette): string[] {
	const problems: string[] = [];
	const say = (label: string, got: number, floor: number): void => {
		if (got < floor) problems.push(`${palette.page}: ${label} is ${got.toFixed(1)}, under ${floor}`);
	};
	say("canvas → surface", distance(palette.planes.canvas, palette.planes.surface), PLANE_STEP);
	say("surface → raised", distance(palette.planes.surface, palette.planes.raised), PLANE_STEP);
	if (palette.grounds !== undefined) {
		say(
			"selection background → search background",
			distance(palette.grounds.selection, palette.grounds.search),
			GROUND_STEP,
		);
	}
	if (palette.searchSoft !== undefined)
		say("search paper → surface", distance(palette.searchSoft, palette.planes.surface), SEARCH_STEP);
	if (palette.keyword !== undefined)
		say("keyword → accent", distance(palette.keyword, palette.ink.accent), KEYWORD_STEP);
	if (palette.number !== undefined) say("number → warn", distance(palette.number, palette.ink.warn), NUMBER_STEP);
	return problems;
}

describe("the palettes this pack ships", () => {
	test("reads every shipped file as a palette with the roles it paints", () => {
		expect(palettes.length).toBeGreaterThanOrEqual(3);
		for (const palette of palettes) {
			expect(Object.keys(palette.ink), palette.page).toHaveLength(8);
		}
	});

	test("keeps every ink at its contrast floor", () => {
		const problems = palettes.flatMap(contrastProblems);
		expect(problems, "a shipped palette no longer clears its contrast floor").toEqual([]);
	});

	test("keeps two roles with different meanings apart, and held through a colour-vision projection", () => {
		const problems = palettes.flatMap(distinctnessProblems);
		expect(problems, "two roles a reader must tell apart read as one colour").toEqual([]);
	});

	test("keeps planes, grounds and syntax a visible step apart", () => {
		const problems = palettes.flatMap(geometryProblems);
		expect(problems, "a plane, ground or syntax step is too close to its neighbour").toEqual([]);
	});

	test("keeps a light canvas's hairline and strong rule visible", () => {
		const problems = palettes.flatMap(frameProblems);
		expect(problems, "a light canvas's frame disappears into its paper").toEqual([]);
	});

	test("keeps bytefly-cool's ink ladder stepped and its syntax out of semantic inks", () => {
		for (const palette of palettes.filter((entry) => entry.page.startsWith("bytefly-cool"))) {
			expect(ratio(palette.ink.text, palette.ink.muted), `${palette.page}: text → muted`).toBeGreaterThanOrEqual(1.6);
			expect(ratio(palette.ink.muted, palette.ink.dim), `${palette.page}: muted → dim`).toBeGreaterThanOrEqual(1.25);
			expect(ratio(palette.ink.muted, palette.planes.canvas), `${palette.page}: muted ceiling`).toBeLessThanOrEqual(
				7.5,
			);
			expect(ratio(palette.ink.dim, palette.planes.canvas), `${palette.page}: dim ceiling`).toBeLessThanOrEqual(6.0);
		}
		for (const theme of shipped) {
			expect(theme.document.colors.syntaxFunction, `${theme.stem}: syntaxFunction aliases accent`).not.toBe("accent");
			expect(theme.document.colors.syntaxType, `${theme.stem}: syntaxType aliases warning`).not.toBe("warning");
			for (const appearance of ["dark", "light"]) {
				const prefix = `web-${appearance}-`;
				if (theme.vars[`${prefix}tok-keyword`] === undefined) continue;
				expect(theme.vars[`${prefix}tok-attr`], `${theme.stem} ${appearance}: tok-attr aliases accent`).not.toBe(
					theme.vars[`${prefix}accent`],
				);
				expect(theme.vars[`${prefix}tok-prop`], `${theme.stem} ${appearance}: tok-prop aliases accent`).not.toBe(
					theme.vars[`${prefix}accent`],
				);
				expect(theme.vars[`${prefix}tok-var`], `${theme.stem} ${appearance}: tok-var aliases warn`).not.toBe(
					theme.vars[`${prefix}warn`],
				);
			}
		}
	});

	test("keeps bytefly-cool's syntax inks readable on every plane and apart from keyword and string", () => {
		const problems: string[] = [];
		for (const theme of shipped.filter((entry) => entry.stem === "bytefly-cool")) {
			const terminalRoles = [
				"syntaxKeyword",
				"syntaxFunction",
				"syntaxType",
				"syntaxString",
				"syntaxNumber",
				"syntaxComment",
			];
			const terminalInks = terminalRoles.map((token) => {
				const resolved = resolve(theme.document, theme.document.colors[token] ?? "");
				return [token, typeof resolved === "string" ? resolved : undefined] as const;
			});
			for (const [token, colour] of terminalInks) {
				if (colour === undefined || !isHex(colour)) {
					problems.push(`${theme.stem} terminal ${token}: resolves to no measurable hex ink`);
					continue;
				}
				for (const plane of ["canvas", "canvasSubtle", "canvasRaised"]) {
					const got = ratio(colour, theme.vars[plane] as string);
					if (got < AA)
						problems.push(`${theme.stem} terminal ${token} on ${plane} is ${got.toFixed(2)}:1, under ${AA}:1`);
				}
			}
			const terminalByRole = Object.fromEntries(terminalInks);
			const fnInk = terminalByRole["syntaxFunction"];
			const keywordInk = terminalByRole["syntaxKeyword"];
			if (typeof fnInk === "string" && typeof keywordInk === "string" && distance(fnInk, keywordInk) < 8) {
				problems.push(`${theme.stem} terminal: syntaxFunction reads as syntaxKeyword`);
			}
			for (const appearance of ["dark", "light"]) {
				const prefix = `web-${appearance}-`;
				const names = ["comment", "keyword", "string", "number", "tag", "attr", "prop"];
				const inks = names.map((name) => [name, theme.vars[`${prefix}tok-${name}`] as string] as const);
				for (const [name, colour] of inks) {
					for (const plane of ["canvas", "surface", "raised"]) {
						const got = ratio(colour, theme.vars[`${prefix}${plane}`] as string);
						if (got < AA)
							problems.push(
								`${theme.stem} web ${appearance} tok-${name} on ${plane} is ${got.toFixed(2)}:1, under ${AA}:1`,
							);
					}
				}
				const byName = Object.fromEntries(inks);
				for (const [left, right] of [
					["tag", "string"],
					["attr", "keyword"],
					["prop", "keyword"],
				] as const) {
					if (distance(byName[left] ?? "", byName[right] ?? "") < 8) {
						problems.push(`${theme.stem} web ${appearance}: tok-${left} reads as tok-${right}`);
					}
				}
			}
		}
		expect(problems, "a syntax ink is too faint or collapses into its neighbour").toEqual([]);
	});

	test("keeps bytefly-cool's status inks clear of AA on raised and warn-soft", () => {
		const problems: string[] = [];
		for (const palette of palettes.filter((entry) => entry.page.startsWith("bytefly-cool"))) {
			for (const role of ["success", "danger"] as const) {
				const onRaised = ratio(palette.ink[role], palette.planes.raised);
				if (onRaised < AA)
					problems.push(`${palette.page}: ${role} on raised is ${onRaised.toFixed(2)}:1, under ${AA}:1`);
				if (palette.soft.warn !== undefined) {
					const onWarn = ratio(palette.ink[role], palette.soft.warn);
					if (onWarn < AA)
						problems.push(`${palette.page}: ${role} on warn-soft is ${onWarn.toFixed(2)}:1, under ${AA}:1`);
				}
			}
		}
		expect(problems, "a cool status ink has no headroom on a raised or warning paper").toEqual([]);
	});

	test("keeps the reasoning scale five real steps on every canvas", () => {
		const problems = palettes.flatMap(thinkingProblems);
		expect(problems, "a shipped palette's reasoning scale collapses or leaves its floor").toEqual([]);
	});

	test("keeps each file's own canvas and its web palette on one palette", () => {
		const MIRROR: ReadonlyArray<readonly [web: string, terminal: string]> = [
			["canvas", "canvas"],
			["surface", "canvasSubtle"],
			["raised", "canvasRaised"],
			["border-muted", "borderMuted"],
			["text", "text"],
			["muted", "muted"],
			["dim", "dim"],
			["accent", "accent"],
			["signature", "signature"],
			["sand", "human"],
			["success", "success"],
			["warn", "warning"],
			["danger", "danger"],
			["success-soft", "successBg"],
			["danger-soft", "errorBg"],
		];
		const drifted: string[] = [];
		for (const theme of shipped) {
			for (const [web, terminal] of MIRROR) {
				const webValue = theme.vars[`web-${theme.appearance}-${web}`];
				const termValue = theme.vars[terminal];
				if (webValue !== termValue) {
					drifted.push(
						`${theme.stem}: web-${theme.appearance}-${web} is ${webValue}, terminal ${terminal} is ${termValue}`,
					);
				}
			}
		}
		expect(drifted, "a theme file states its terminal and own-canvas web palette differently").toEqual([]);
	});

	test("names no terminal var no color or export role resolves through", () => {
		const dead: string[] = [];
		for (const theme of shipped) {
			const used = referencedVars(theme);
			for (const key of Object.keys(theme.vars)) {
				if (key.startsWith("web-")) continue;
				if (!used.has(key)) dead.push(`${theme.stem}: ${key} is referenced by no color or export role`);
			}
		}
		expect(dead, "a shipped theme states a var no role resolves through").toEqual([]);
	});
});
