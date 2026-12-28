/**
 * A colour as channels, as contrast, as hue, as OKLab, and as a colour-blind reader sees it.
 *
 * The floor of the tree: strings in, numbers out, no Pi and no I/O. The palette law measures with
 * this arithmetic (`palette.test.ts` for the shipped themes, the team pack's face suite for its
 * page colours), so the definitions live once instead of beside each caller. The web palette itself
 * is read from the themes' `web-*` vars by `surface/web/tokens.ts`, not derived here.
 *
 * The two colour-vision matrices are Machado, Oliveira and Fernandes (2009) at severity 1.0, applied in
 * linear RGB where the model is defined. A simulation is not a promise about any one reader; it is the
 * floor a pair has to clear before a hue can be said to carry a meaning on its own.
 */

/** `#rrggbb` (or `#rgb`) as three channels, 0..255. */
export function channels(hex: string): [number, number, number] {
	const raw = hex.trim().replace("#", "");
	const full =
		raw.length === 3
			? raw
					.split("")
					.map((char) => char + char)
					.join("")
			: raw;
	return [0, 2, 4].map((at) => Number.parseInt(full.slice(at, at + 2), 16)) as [number, number, number];
}

/** A channel 0..255, linearized: IEC 61966-2-1's knee at 0.04045. */
function delinear(channel: number): number {
	return channel <= 0.0031308 ? channel * 12.92 : 1.055 * channel ** (1 / 2.4) - 0.055;
}

/** A linearized channel back to 0..255. */
function encode(channel: number): number {
	return Math.round(Math.min(1, Math.max(0, delinear(channel))) * 255);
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
