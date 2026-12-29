/**
 * A theme document: the shape Pi's theme files declare, what it means to resolve one of their
 * colour values, and the colour arithmetic the palette law measures with.
 *
 * A theme is two maps — `vars`, the colours a palette names, and `colors`, the token each of Pi's
 * roles resolves through — plus an `export` map for the HTML export's own backgrounds. Reading one is
 * a resolution, not a lookup: a token holds either a literal colour, the empty string (the terminal's
 * own default), or the name of a var, and a var may name another. So the places that read a theme
 * file — the web kit's palette and the suites that hold the shipped files — ask this module instead of
 * each carrying its own copy of the walk.
 *
 * Value-only, and the floor's: the shape and the resolution are declared here, and nothing is read.
 * A theme file is opened by whoever has a machine to open it with — `host/themes.ts` for the shipped
 * set — so this module could be lifted out of the package whole, which is the reason `lib/base/`
 * exists at all.
 */

import { asRecord } from "./value.ts";

/** The two appearances a shipped palette draws. */
export type Appearance = "dark" | "light";

/**
 * A theme document, as far as anything here reads it.
 *
 * `vars` is a colour by name and this pack's two files state hex throughout. A token is not the
 * same thing: Pi's schema lets one be a
 * 256-colour index (0-255), which the terminal picks and no ratio can measure, so `colors` admits the
 * number and the resolution reports it rather than guessing at a colour.
 */
export interface ThemeDocument {
	/** Each named colour a token may resolve through, as this pack writes one: a hex string. */
	readonly vars: Record<string, string>;
	/** Pi's role -> colour value, which is a literal, a var name, an index, or empty for the default. */
	readonly colors: Record<string, string | number>;
	/** The HTML export's backgrounds, named as colours or vars; the document constructor requires them. */
	readonly export: Record<string, string | number>;
}

/** A theme file: a document, and the identity Pi reads from the same file. */
export interface ThemeFile extends ThemeDocument {
	/** The published schema the document points at. */
	readonly $schema?: string;
	/** Pi's key for the palette, which is the file's stem. */
	readonly name: string;
	/** The appearance the palette's canvas is designed for. */
	readonly appearance: string;
	/**
	 * The HTML export's backgrounds. Pi's schema leaves this out of `required`, and a file this pack
	 * ships states it anyway: a capture that photographs a page needs a page colour, so
	 * {@link asThemeDocument} refuses a document without one rather than drawing on `undefined`.
	 */
	readonly export: Record<string, string | number>;
}

/** A map whose every value is a string, rebuilt so the type is carried by the data. */
function stringRecord(value: unknown): Record<string, string> | undefined {
	const record = asRecord(value);
	if (record === undefined) return undefined;
	const out: Record<string, string> = {};
	for (const [key, entry] of Object.entries(record)) {
		if (typeof entry !== "string") return undefined;
		out[key] = entry;
	}
	return out;
}

/** A map whose every value is a colour string or a 256-colour index. */
function scalarRecord(value: unknown): Record<string, string | number> | undefined {
	const record = asRecord(value);
	if (record === undefined) return undefined;
	const out: Record<string, string | number> = {};
	for (const [key, entry] of Object.entries(record)) {
		if (typeof entry !== "string" && typeof entry !== "number") return undefined;
		out[key] = entry;
	}
	return out;
}

/**
 * `value` as a theme document, or `undefined` when one of its maps is missing or a value has the
 * wrong shape.
 *
 * Untrusted input: a capture reads a file off disk, so a missing `export` or a non-string `vars`
 * entry is a refusal a caller can name rather than a failure three functions further on.
 */
export function asThemeDocument(value: unknown): ThemeDocument | undefined {
	const document = asRecord(value);
	if (document === undefined) return undefined;
	const vars = stringRecord(document.vars);
	const colors = scalarRecord(document.colors);
	const exported = scalarRecord(document.export);
	if (vars === undefined || colors === undefined || exported === undefined) return undefined;
	return { vars, colors, export: exported };
}

/**
 * Whether a value is a colour spelled as hex: `#rrggbb`, or `#rgb`.
 *
 * The one form every reader here can measure, and the reason `vars` is typed as a string: a theme that
 * states a colour by name states it this way, while a token may be an index instead.
 */
export function isHex(value: string): boolean {
	return /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(value);
}

/**
 * A colour value with its var references followed.
 *
 * A literal — a hex, or a functional `oklch()`/`okhsl()` Pi accepts — is returned as it stands, and so
 * is the empty string, which is a token asking for the terminal's own colour. A number is a
 * 256-colour index. Anything else is a var name: it must be declared, and a var that reaches itself
 * is refused by name, because a cycle would otherwise recurse until the stack ran out.
 */
export function resolve(theme: ThemeDocument, value: string | number, seen: readonly string[] = []): string | number {
	if (typeof value === "number") return value;
	if (value === "" || isHex(value)) return value;
	if (/^oklch\(/i.test(value) || /^okhsl\(/i.test(value)) return value;
	if (!Object.hasOwn(theme.vars, value)) throw new Error(`unknown color value or var: ${value}`);
	if (seen.includes(value)) throw new Error(`circular var reference: ${[...seen, value].join(" -> ")}`);
	return resolve(theme, theme.vars[value] ?? "", [...seen, value]);
}

/**
 * A colour value as six-digit hex, or `undefined` when the token asks for the terminal's default.
 *
 * The one form a contrast ratio can be measured in, so this is where an index no ratio can read is
 * refused by name: the terminal picks that colour, and a caller comparing two of them would be
 * comparing nothing.
 */
export function ink(theme: ThemeDocument, value: string | number | undefined): string | undefined {
	if (value === undefined) return undefined;
	const resolved = resolve(theme, value);
	if (resolved === "") return undefined;
	if (typeof resolved !== "string")
		throw new Error(`theme uses 256-color index ${resolved}, which has no fixed luminance`);
	if (resolved.length !== 4) return resolved;
	return `#${[...resolved.slice(1)].map((digit) => digit.repeat(2)).join("")}`;
}

/** The variable that names the terminal canvas, which no color token stands for. */
const CANVAS = "canvas";

/**
 * The ink a role is painted on: the canvas variable, or the token's own colour.
 *
 * A surface is named either way — `canvas` is a var because no Pi token stands for it — so a caller
 * asking "what does this token sit on" hands the name here rather than deciding which map to search.
 * Named for the colour and not for the surface, because a surface is what a page or a pane means by
 * the word: `plan`'s key surface is a set of controls, not an ink.
 */
export function inkOn(theme: ThemeDocument, name: string): string | undefined {
	if (name === CANVAS) return ink(theme, Object.hasOwn(theme.vars, CANVAS) ? theme.vars[CANVAS] : undefined);
	return ink(theme, Object.hasOwn(theme.colors, name) ? theme.colors[name] : undefined);
}

/** `#rrggbb` (or `#rgb`) as three channels, 0..255; another value is refused rather than turned into NaN. */
export function channels(hex: string): [number, number, number] {
	const value = hex.trim();
	if (!isHex(value)) throw new Error(`not a hex colour: ${hex}`);
	const raw = value.replace("#", "");
	const full =
		raw.length === 3
			? raw
					.split("")
					.map((char) => char + char)
					.join("")
			: raw;
	return [0, 2, 4].map((at) => Number.parseInt(full.slice(at, at + 2), 16)) as [number, number, number];
}

/** A linear channel back to sRGB 0..1: IEC 61966-2-1's gamma encode. */
function encodeGamma(channel: number): number {
	return channel <= 0.0031308 ? channel * 12.92 : 1.055 * channel ** (1 / 2.4) - 0.055;
}

/** An sRGB-encoded channel back to 0..255. */
function encode(channel: number): number {
	return Math.round(Math.min(1, Math.max(0, encodeGamma(channel))) * 255);
}

/** The channels linearized, for every space below. */
export function linear(hex: string): [number, number, number] {
	return channels(hex).map((channel) => {
		const value = channel / 255;
		return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
	}) as [number, number, number];
}

/** WCAG 2 relative luminance. */
export function luminance(hex: string): number {
	const [red, green, blue] = linear(hex);
	return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

/** WCAG contrast ratio, 1..21. */
export function ratio(a: string, b: string): number {
	const [lighter, darker] = [luminance(a), luminance(b)].sort((left, right) => right - left) as [number, number];
	return (lighter + 0.05) / (darker + 0.05);
}

/**
 * `#rrggbb` mixed toward another colour: `t` of the way from `a` to `b`.
 *
 * A derived token is a step between two colours the theme states, so the step is arithmetic rather than a
 * hand-picked value that can drift from its inputs. Rounded per channel, so `t` 0 and 1 return `a` and `b`.
 */
export function mix(a: string, b: string, t: number): string {
	const [from, to] = [channels(a), channels(b)];
	const between = (at: number): string =>
		Math.round((from[at] ?? 0) + ((to[at] ?? 0) - (from[at] ?? 0)) * t)
			.toString(16)
			.padStart(2, "0");
	return `#${between(0)}${between(1)}${between(2)}`;
}

/**
 * `#rrggbb` (or `#rgb`) at an alpha, as the `rgba(...)` a stylesheet writes.
 *
 * A translucent token is one of the theme's colours at a share, not a colour of its own — a selected
 * row's tint, a card's paper — so the share is the literal and the colour stays the theme's, which is
 * what keeps a page and its terminal on one palette.
 */
export function withAlpha(hex: string, alpha: number): string {
	const [red, green, blue] = channels(hex);
	return `rgba(${red},${green},${blue},${alpha})`;
}

/** HSL hue in degrees, 0..360. Grey has no hue, so it takes 0. */
export function hue(hex: string): number {
	const [red, green, blue] = channels(hex);
	const [high, low] = [Math.max(red, green, blue), Math.min(red, green, blue)];
	const span = high - low;
	if (span === 0) return 0;
	const sector =
		high === red ? (green - blue) / span : high === green ? 2 + (blue - red) / span : 4 + (red - green) / span;
	return (sector * 60 + 360) % 360;
}

/** The shorter arc between two hues, 0..180: `#c81e3c` (349°) is 39° from `#9d4b00` (29°), not 320°. */
export function hueGap(a: string, b: string): number {
	const apart = Math.abs(hue(a) - hue(b)) % 360;
	return apart > 180 ? 360 - apart : apart;
}

/** A colour in OKLab, whose euclidean distance is the perceptual one. */
export function oklab(hex: string): [number, number, number] {
	const [red, green, blue] = linear(hex);
	const [long, medium, short] = [
		Math.cbrt(0.4122214708 * red + 0.5363325363 * green + 0.0514459929 * blue),
		Math.cbrt(0.2119034982 * red + 0.6806995451 * green + 0.1073969566 * blue),
		Math.cbrt(0.0883024619 * red + 0.2817188376 * green + 0.6299787005 * blue),
	] as [number, number, number];
	return [
		0.2104542553 * long + 0.793617785 * medium - 0.0040720468 * short,
		1.9779984951 * long - 2.428592205 * medium + 0.4505937099 * short,
		0.0259040371 * long + 0.7827717662 * medium - 0.808675766 * short,
	];
}

/** How far apart two colours read, in OKLab distance ×100: 100 is black against white. */
export function distance(a: string, b: string): number {
	const [one, other] = [oklab(a), oklab(b)];
	return Math.hypot(one[0] - other[0], one[1] - other[1], one[2] - other[2]) * 100;
}

/** The two colour-vision deficiencies a palette is held against, each the severity-1.0 Machado matrix. */
const MATRICES: Record<
	"deutan" | "protan",
	readonly [number, number, number, number, number, number, number, number, number]
> = {
	deutan: [0.367322, 0.860646, -0.227968, 0.280085, 0.672501, 0.047413, -0.01182, 0.04294, 0.968881],
	protan: [0.152286, 1.052583, -0.204868, 0.114503, 0.786281, 0.099216, -0.003882, -0.048116, 1.051998],
};

/** A colour as a reader with deuteranopia or protanopia sees it, back as `#rrggbb`. */
export function simulate(hex: string, kind: "deutan" | "protan"): string {
	const [red, green, blue] = linear(hex);
	const m = MATRICES[kind];
	const project = (row: number): number =>
		(m[row * 3] ?? 0) * red + (m[row * 3 + 1] ?? 0) * green + (m[row * 3 + 2] ?? 0) * blue;
	return `#${[project(0), project(1), project(2)].map((channel) => encode(channel).toString(16).padStart(2, "0")).join("")}`;
}
