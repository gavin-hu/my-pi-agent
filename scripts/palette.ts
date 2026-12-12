/**
 * `bun run sync:palette`: write the palette copies from the theme they copy.
 *
 * Three stylesheets restate the palette because the medium cannot import it — a card or a cover is
 * opened from `file://`, where there is no module loader, and Pages serves the site's sheet as
 * written. So a recolour used to be a hunt through three sheets, and a value one digit off rendered
 * a tint no colour on the page belonged to.
 *
 * Every value here comes from `lib/surface/web/tokens.ts` — the kit's own derivation of
 * `themes/bytefly-*.json` — and never from a copy: a generator that read a copy to decide what to
 * write would make its own suite vacuous. What it writes is a value, in place, inside one named
 * block: the sheets are hand-structured as well as hand-valued, so the site's two `color-mix()`
 * tokens, the posters' `--line` alphas, the fonts, and every layout token are left byte for byte.
 * That is what makes a second run write nothing, and a recolour's diff the recolour.
 *
 * `scripts/palette.test.ts` holds the result: the same three sheets, and a table of which kit token
 * owns each copy, stated there rather than imported from here.
 */

import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { channels } from "@gavin-hu/pi-bytefly/lib/base/colour.ts";
import type { Appearance } from "@gavin-hu/pi-bytefly/lib/base/theme.ts";
import { WEB_THEME_TOKENS } from "@gavin-hu/pi-bytefly/lib/surface/web/tokens.ts";

/** The repository root this script runs in. */
const REPO = join(import.meta.dir, "..");

/** A kit token's value, by the name the kit states it under. */
export type Tokens = Readonly<Record<string, string>>;

/** One copy: the token a stylesheet declares, and the kit token that owns it. */
export type Copy = readonly [token: string, owner: string];

/** A stylesheet, and the blocks its palette lives in — the appearance each one draws. */
export interface Stylesheet {
	/** Repository-relative, as the error messages and the suite spell it. */
	readonly path: string;
	readonly blocks: ReadonlyArray<readonly [selector: string, appearance: Appearance, copies: readonly Copy[]]>;
}

/** The posters' palette: the kit's dark tokens, one appearance by construction. */
const POSTER: readonly Copy[] = [
	["--canvas", "--canvas"],
	["--surface", "--surface"],
	["--raised", "--raised"],
	["--text", "--text"],
	["--muted", "--muted"],
	["--dim", "--dim"],
	["--accent", "--accent"],
	["--accent-alt", "--accent-alt"],
	["--accent-2", "--accent-2"],
	["--danger", "--danger"],
	["--warn", "--warn"],
	["--success", "--success"],
];

/**
 * The six channel triples a poster's tint is one alpha away from.
 *
 * A triple is derived from its colour rather than copied beside it, so a border that moves cannot
 * leave a tint rendering an ink nobody states. `--border` itself is written as alphas only.
 */
const TINTED: readonly Copy[] = [
	["--border-rgb", "--border"],
	["--accent-rgb", "--accent"],
	["--accent-alt-rgb", "--accent-alt"],
	["--success-rgb", "--success"],
	["--warn-rgb", "--warn"],
	["--danger-rgb", "--danger"],
];

/**
 * The site's palette: the kit's two appearances, under the site's own names.
 *
 * `--border-soft` and `--selection` are absent on purpose — they are `color-mix()` of two kit
 * tokens, the parser's input rather than its output — and so are the site's layout tokens.
 */
const SITE: readonly Copy[] = [
	["--canvas", "--canvas"],
	["--canvas-subtle", "--surface"],
	["--canvas-inset", "--raised"],
	["--text", "--text"],
	["--muted", "--muted"],
	["--dim", "--dim"],
	["--border", "--border"],
	["--border-strong", "--border-strong"],
	["--accent", "--accent"],
	["--accent-soft", "--accent-soft"],
	["--success", "--success"],
	["--success-soft", "--success-soft"],
	["--warning", "--warn"],
	["--warning-soft", "--search-soft"],
	["--danger", "--danger"],
	["--danger-soft", "--danger-soft"],
	["--mark", "--accent-alt"],
	["--code-text", "--text"],
	["--scrim", "--scrim"],
	["--shadow", "--shadow-1"],
];

/** The three copies, each with the block its palette lives in. */
export const STYLESHEETS: readonly Stylesheet[] = [
	{ path: "assets/cards/cards.css", blocks: [[":root", "dark", [...POSTER, ...TINTED]]] },
	{ path: "assets/covers/covers.css", blocks: [[":root", "dark", [...POSTER, ...TINTED]]] },
	{
		path: "docs/assets/css/site.css",
		blocks: [
			[":root", "light", SITE],
			[':root[data-theme="dark"]', "dark", SITE],
		],
	},
];

/**
 * A value as the sheets and `biome format` both spell it: a comma and a space, a leading zero.
 *
 * The kit writes `rgba(14,116,144,0.06)` and `.45` because a formatter is not its job. Spelling is
 * the generator's, or else a sync would undo the formatter and the formatter would undo the sync,
 * and a second run could never write nothing.
 */
function spelled(value: string): string {
	return value
		.replace(/(^|[^\d])\.(\d)/g, "$10.$2")
		.replace(/,(?=\S)/g, ", ")
		.replace(/\s+/g, " ")
		.trim();
}

/** One copy's value, or why it has none. */
function valueOf(copy: Copy, tokens: Tokens): { value: string } | { problem: string } {
	const [token, owner] = copy;
	const raw = tokens[owner];
	if (raw === undefined) return { problem: `${token} copies ${owner}, which the kit does not state` };
	if (!token.endsWith("-rgb")) return { value: spelled(raw) };
	if (!/^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(raw)) {
		return { problem: `${token} is a channel triple, and ${owner} is ${raw}, which no triple can state` };
	}
	return { value: channels(raw).join(", ") };
}

/** A block's body: where it starts and where it ends, or `undefined` when the sheet lost it. */
function blockBounds(css: string, selector: string): { start: number; end: number } | undefined {
	const at = css.indexOf(`${selector} {`);
	if (at < 0) return undefined;
	const end = css.indexOf("}", at);
	if (end < 0) return undefined;
	return { start: at + selector.length + 2, end };
}

/**
 * One stylesheet's new text, with every copy's value written in place, and the ones it could not
 * make: a block the sheet no longer opens that way, a declaration it no longer carries, a kit token
 * no copy can read.
 */
export function rewrite(
	css: string,
	sheet: Stylesheet,
	tokens: Readonly<Record<Appearance, Tokens>>,
): { text: string; problems: readonly string[] } {
	const problems: string[] = [];
	let text = css;
	for (const [selector, appearance, copies] of sheet.blocks) {
		const block = blockBounds(text, selector);
		if (block === undefined) {
			problems.push(`${sheet.path}: no \`${selector} {\` block`);
			continue;
		}
		let body = text.slice(block.start, block.end);
		for (const copy of copies) {
			const [token] = copy;
			const declaration = new RegExp(`(--${token.slice(2)}:[ \\t]*)([^;]*)(;)`);
			if (!declaration.test(body)) {
				problems.push(`${sheet.path}: \`${selector}\` does not declare ${token}`);
				continue;
			}
			const found = valueOf(copy, tokens[appearance]);
			if ("problem" in found) {
				problems.push(`${sheet.path}: ${found.problem}`);
				continue;
			}
			body = body.replace(
				declaration,
				(_all, head: string, _old: string, tail: string) => `${head}${found.value}${tail}`,
			);
		}
		text = `${text.slice(0, block.start)}${body}${text.slice(block.end)}`;
	}
	return { text, problems };
}

/** Every stylesheet the map holds a change for, against the tokens it draws. */
export function syncPalette(
	files: ReadonlyMap<string, string>,
	tokens: Readonly<Record<Appearance, Tokens>>,
): { written: Map<string, string>; problems: readonly string[] } {
	const written = new Map<string, string>();
	const problems: string[] = [];
	for (const sheet of STYLESHEETS) {
		const css = files.get(sheet.path);
		if (css === undefined) {
			problems.push(`${sheet.path}: the stylesheet is gone`);
			continue;
		}
		const { text, problems: found } = rewrite(css, sheet, tokens);
		problems.push(...found);
		if (text !== css) written.set(sheet.path, text);
	}
	return { written, problems };
}

if (import.meta.main) {
	const files = new Map(
		STYLESHEETS.map((sheet) => [sheet.path, readFileSync(join(REPO, sheet.path), "utf-8")] as const),
	);
	const { written, problems } = syncPalette(files, WEB_THEME_TOKENS);
	if (problems.length > 0) {
		for (const problem of problems) console.error(problem);
		console.error(`${problems.length} copy(ies) could not be written; nothing was changed.`);
		process.exit(1);
	}
	for (const sheet of STYLESHEETS) {
		const next = written.get(sheet.path);
		const copies = sheet.blocks.reduce((total, [, , list]) => total + list.length, 0);
		if (next === undefined) {
			console.log(`${sheet.path}: ${copies} value(s), unchanged`);
			continue;
		}
		writeFileSync(join(REPO, sheet.path), next);
		console.log(`${sheet.path}: ${copies} value(s), rewritten`);
	}
}
