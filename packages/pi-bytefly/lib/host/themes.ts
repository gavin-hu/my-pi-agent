/**
 * The shipped theme files, as the machine reads them.
 *
 * Pi loads every `themes/*.json` through the package manifest, and both the terminal and the web
 * surfaces need the same list. This reader is the one place that turns the directory into values:
 * the file stem names the theme, its `name` field is Pi's key, its `appearance` picks the web
 * derivation, and its `document` carries terminal colors and `web-*` vars. A new theme file is
 * discovered here without a source edit; a malformed one fails naming the file.
 */

import { readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { type Appearance, asThemeDocument, type ThemeDocument } from "../base/theme.ts";
import { asRecord } from "../base/value.ts";
import { readJson } from "./files.ts";

/** One theme file under `packages/pi-bytefly/themes/`. */
export interface ShippedTheme {
	/** The CSS palette key: the theme name without the `bytefly-` prefix. */
	readonly key: string;
	/** Pi's theme name, as the file declares it. */
	readonly name: string;
	/** The canvas the theme is designed for. */
	readonly appearance: Appearance;
	/** The document's `vars`, `colors`, and `export` maps. */
	readonly document: ThemeDocument;
}

/** The package's shipped themes directory, beside this host layer. */
const THEMES_DIR = fileURLToPath(new URL("../../themes/", import.meta.url));

/** Whether a string is a valid theme name and its key for web CSS. */
function keyOf(name: string): string {
	return name.startsWith("bytefly-") ? name.slice("bytefly-".length) : name;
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
			return { key: keyOf(name), name, appearance, document };
		});
}

/**
 * The theme a web slot falls back to for `appearance`: `bytefly-<appearance>` when shipped, else the
 * first theme of that appearance. `undefined` only when the directory has no theme of that canvas.
 */
export function defaultShippedTheme(themes: readonly ShippedTheme[], appearance: Appearance): ShippedTheme | undefined {
	return (
		themes.find((theme) => theme.name === `bytefly-${appearance}` && theme.appearance === appearance) ??
		themes.find((theme) => theme.appearance === appearance)
	);
}
