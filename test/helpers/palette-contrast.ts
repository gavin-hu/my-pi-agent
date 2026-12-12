/**
 * What a colour pair must clear: the WCAG ratios the kit promises, and the pairs that carry them.
 *
 * The arithmetic lived in a test helper until the floors did too — a suite asked "is this readable"
 * with `4.5` typed beside it, and the kit's answer was nowhere a page could read. Both live here
 * now: {@link ratio} and {@link over} are the maths, {@link AA}, {@link AA_LARGE}, {@link STEP} and
 * {@link QUIET} are the floors, and {@link PAIRS} is the table of what this kit paints and what each
 * pair owes. A suite reads the table instead of restating a floor, so retuning a token cannot slip
 * past a number nobody updated.
 *
 * The ratio is the floor's — `lib/base/colour.ts` — and this module keeps only what is the kit's: the
 * opaque projection of a tint, and the floors. The floors are WCAG's except {@link STEP} and
 * {@link QUIET}, which are the kit's own: a raised plane has to be *visible* above the one below it,
 * and the faintest text colour has to stay a distinct step under the next one rather than a hundredth
 * away from a second name for one colour.
 */

import { ratio } from "@gavin-hu/pi-bytefly/lib/base/colour.ts";

/** Body text: WCAG AA for normal-size text, 4.5:1. */
export const AA = 4.5;

/** Large text, a control's own boundary, and a status colour read as UI: 3:1. */
export const AA_LARGE = 3;

/** A plane above another: more than the 1.09:1 a surface has against its canvas. */
export const STEP = 1.1;

/** The faintest text colour, as at most this share of the next one's ratio on the same plane. */
export const QUIET = 0.94;

/** One pairing the kit paints: what is drawn, on what, and the ratio it owes. */
export interface Pair {
	/** How the pair reads in a refusal: `text on canvas`. */
	on: string;
	/** The token drawn — a colour, or a border, or a label on a fill. */
	fg: string;
	/** The token underneath. */
	bg: string;
	/** The ratio it must clear. */
	floor: number;
}

/**
 * Everything the kit draws text or a UI boundary with, and against what.
 *
 * `text`, `muted`, `accent` and `dim` are read as words on every plane a page paints, so each owes
 * {@link AA} there; `success`, `danger` and `warn` are status colours read as UI, so they owe
 * {@link AA_LARGE} against the page's own plane; and a label on the accent fill is the one pairing
 * that must clear {@link AA} rather than {@link AA_LARGE}.
 *
 * `--border` and `--border-strong` are deliberately not rows. A page's hairline is a step off the
 * canvas rather than the 3:1 a control's boundary owes — a terminal draws its borders on a cell grid,
 * and a page reads that weight as a frame — so the pair is held where it is derived, in
 * `lib/surface/web/palette.test.ts`: to the two colours it mixes and to the band its ratio lands in
 * (1.3–1.6 dark, 1.1–1.4 light), with the strong rule a step above the hairline. A row here at
 * {@link AA_LARGE} would be a red the kit does not owe; a row at {@link STEP} would be the band's
 * weaker second name.
 */
export const PAIRS: readonly Pair[] = [
	...["--canvas", "--surface", "--raised"].flatMap((plane) => [
		{ on: `text on ${plane}`, fg: "--text", bg: plane, floor: AA },
		{ on: `muted on ${plane}`, fg: "--muted", bg: plane, floor: AA },
		{ on: `accent on ${plane}`, fg: "--accent", bg: plane, floor: AA },
		{ on: `dim on ${plane}`, fg: "--dim", bg: plane, floor: AA },
	]),
	...["--success", "--danger", "--warn"].map((token) => ({
		on: `${token} on canvas`,
		fg: token,
		bg: "--canvas",
		floor: AA_LARGE,
	})),
	{ on: "on-accent on accent", fg: "--on-accent", bg: "--accent", floor: AA },
	// The drawn task tick: a graphical object, so it owes AA_LARGE rather than AA. The image is
	// `--tick`, stroked in the canvas colour, which is why the pair is worth stating at all — a
	// literal white reached 2.54:1 on the dark theme's success green and nothing measured it.
	{ on: "canvas on success", fg: "--canvas", bg: "--success", floor: AA_LARGE },
];

/** `#rrggbb` (or `#rgb`) and `rgba(r,g,b,a)` as channels. */
function channels(colour: string): { rgb: [number, number, number]; alpha: number } {
	const hex = colour.trim();
	const rgba = /^rgba?\(([^)]+)\)$/.exec(hex);
	if (rgba !== null) {
		const parts = (rgba[1] as string).split(",").map((part) => Number.parseFloat(part.trim()));
		return { rgb: [parts[0] ?? 0, parts[1] ?? 0, parts[2] ?? 0], alpha: parts[3] ?? 1 };
	}
	const raw = hex.replace("#", "");
	const full =
		raw.length === 3
			? raw
					.split("")
					.map((char) => char + char)
					.join("")
			: raw;
	return {
		rgb: [0, 2, 4].map((at) => Number.parseInt(full.slice(at, at + 2), 16)) as [number, number, number],
		alpha: 1,
	};
}

/**
 * The contrast ratio between two colours, 1..21: the floor's own.
 *
 * Read here rather than written again, so a floor and the palette held to it cannot measure in two
 * arithmetics. Every value this is handed is hex: a translucent token is composited by {@link over}
 * first, which is why the alpha parsing below never reaches the ratio.
 */
export { ratio };

/** One colour laid over an opaque one: what a lane's tinted paper is. */
export function over(top: string, bottom: string): string {
	const { rgb, alpha } = channels(top);
	const base = channels(bottom).rgb;
	return `#${rgb
		.map((channel, at) =>
			Math.round(channel * alpha + (base[at] ?? 0) * (1 - alpha))
				.toString(16)
				.padStart(2, "0"),
		)
		.join("")}`;
}
