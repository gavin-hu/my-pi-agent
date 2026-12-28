/**
 * A theme document: the shape Pi's theme files declare, and what it means to resolve one of their
 * colour values.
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
	/** The HTML export's backgrounds, named as colours or vars. */
	readonly export?: Record<string, string | number>;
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
	if (!(value in theme.vars)) throw new Error(`unknown color value or var: ${value}`);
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
	return ink(theme, name === CANVAS ? theme.vars[CANVAS] : theme.colors[name]);
}
