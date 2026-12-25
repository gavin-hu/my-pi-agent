/**
 * The shipped theme files, as the machine reads them.
 *
 * Pi loads every `themes/*.json` through the package manifest, and both the terminal and the web
 * surfaces need the same list. This reader is the one place that turns the directory into values:
 * the file stem names the theme, its `name` field is Pi's key, its `appearance` is the terminal
 * canvas, and its `document` carries terminal colors and per-appearance web tokens
 * (`web-<appearance>-<token>` vars). A new theme file is discovered here without a source edit; a
 * malformed one fails naming the file.
 */

import { readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { type Appearance, asThemeDocument, type ThemeDocument } from "../base/theme.ts";
import { asRecord } from "../base/value.ts";
import { readJson } from "./files.ts";

/** One web palette a theme file states, for the canvas it draws. */
export interface ShippedPalette {
	/**
	 * The CSS palette key: the theme key for the file's own appearance (`warm`), and
	 * `<key>-<appearance>` for the other canvas a file states (`warm-light`).
	 */
	readonly key: string;
	/** The canvas the palette draws. */
	readonly appearance: Appearance;
	/** The palette's CSS custom properties: `--<token>` to its value. */
	readonly tokens: Readonly<Record<string, string>>;
}

/** One theme file under `packages/pi-bytefly/themes/`. */
export interface ShippedTheme {
	/** The CSS palette key of the file's own appearance: the theme name without `bytefly-`. */
	readonly key: string;
	/** Pi's theme name, as the file declares it. */
	readonly name: string;
	/** The terminal canvas the theme is designed for. */
	readonly appearance: Appearance;
	/** The document's `vars`, `colors`, and `export` maps. */
	readonly document: ThemeDocument;
	/** Every web palette the file states, its own appearance's first. */
	readonly palettes: readonly ShippedPalette[];
}

/** The package's shipped themes directory, beside this host layer. */
const THEMES_DIR = fileURLToPath(new URL("../../themes/", import.meta.url));

/** The two canvases a theme file may state web tokens for. */
const APPEARANCES: readonly Appearance[] = ["dark", "light"];

/** Whether a string is a valid theme name and its key for web CSS. */
function keyOf(name: string): string {
	return name.startsWith("bytefly-") ? name.slice("bytefly-".length) : name;
}

/** One appearance's `web-<appearance>-<token>` vars, as `--<token>` to value. */
function webTokensOf(file: string, vars: ThemeDocument["vars"], appearance: Appearance): Record<string, string> {
	const prefix = `web-${appearance}-`;
	const tokens: Record<string, string> = {};
	for (const [name, value] of Object.entries(vars)) {
		if (!name.startsWith(prefix)) continue;
		if (typeof value !== "string") throw new Error(`${file}: web token ${name} must be a string`);
		tokens[`--${name.slice(prefix.length)}`] = value;
	}
	return tokens;
}

/** The two sets must name the same tokens, or one canvas paints with an empty property. */
function assertSameTokens(
	file: string,
	own: Record<string, string>,
	other: Record<string, string>,
	ownAppearance: Appearance,
): void {
	const missing = Object.keys(own).filter((token) => !(token in other));
	const extra = Object.keys(other).filter((token) => !(token in own));
	if (missing.length > 0 || extra.length > 0) {
		throw new Error(
			`${file}: web tokens differ between ${ownAppearance} and the other appearance` +
				`${missing.length > 0 ? ` (missing ${missing.join(", ")})` : ""}${extra.length > 0 ? ` (extra ${extra.join(", ")})` : ""}`,
		);
	}
}

/** The web palettes a theme file states, its own appearance's first. */
function palettesOf(file: string, key: string, appearance: Appearance, vars: ThemeDocument["vars"]): ShippedPalette[] {
	const own = webTokensOf(file, vars, appearance);
	if (Object.keys(own).length === 0) throw new Error(`${file}: states no web-${appearance}- tokens`);
	const palettes: ShippedPalette[] = [{ key, appearance, tokens: own }];
	for (const other of APPEARANCES) {
		if (other === appearance) continue;
		const tokens = webTokensOf(file, vars, other);
		if (Object.keys(tokens).length === 0) continue;
		assertSameTokens(file, own, tokens, appearance);
		palettes.push({ key: `${key}-${other}`, appearance: other, tokens });
	}
	return palettes;
}

/**
 * Every shipped theme file, in sorted file order.
 *
 * Throws when a file is missing its theme maps or is not a JSON object, naming the file so a broken
 * theme fails at the reader instead of rendering empty tokens on a page.
 */
export function shippedThemes(): ShippedTheme[] {
	return readdirSync(THEMES_DIR)
		.filter((file) => file.endsWith(".json"))
		.sort()
		.map((file) => {
			const raw = readJson(join(THEMES_DIR, file));
			const document = asThemeDocument(raw);
			if (raw === undefined || document === undefined) throw new Error(`${file} is not a theme document`);
			const record = asRecord(raw) ?? {};
			const stem = file.slice(0, -".json".length);
			const name = typeof record.name === "string" && record.name !== "" ? record.name : stem;
			const appearance: Appearance = record.appearance === "light" ? "light" : "dark";
			const key = keyOf(name);
			const palettes = palettesOf(file, key, appearance, document.vars);
			return { key, name, appearance, document, palettes };
		});
}

/** The palette key a shipped theme states for `appearance`, or `undefined` when it states none. */
export function paletteKey(theme: ShippedTheme, appearance: Appearance): string | undefined {
	return theme.palettes.find((palette) => palette.appearance === appearance)?.key;
}

/**
 * The theme a web slot falls back to for `appearance`: `bytefly-<appearance>` when shipped and
 * stating that canvas, else `bytefly-cool` when shipped and stating it, else the first theme that
 * states it. `undefined` only when no theme states that canvas.
 */
export function defaultShippedTheme(themes: readonly ShippedTheme[], appearance: Appearance): ShippedTheme | undefined {
	return (
		themes.find((theme) => theme.name === `bytefly-${appearance}` && paletteKey(theme, appearance) !== undefined) ??
		themes.find((theme) => theme.name === "bytefly-cool" && paletteKey(theme, appearance) !== undefined) ??
		themes.find((theme) => paletteKey(theme, appearance) !== undefined)
	);
}
