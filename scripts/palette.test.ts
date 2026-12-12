/**
 * The palette's three copies: the cards, the covers, and the site.
 *
 * One palette is stated by the theme, derived by the kit (`lib/surface/web/tokens.ts`), and copied
 * into three stylesheets a browser opens without a module loader. `bun run sync:palette` writes
 * those copies; this suite is what holds them, and it is deliberately not the generator's own table:
 * a mapping imported from `scripts/palette.ts` could be wrong in both and agree with itself. So the
 * owners are stated here, the first case holds the chain all the way back to `themes/*.json`, and
 * the third proves the command writes what the sheets already say — a hand-edited copy is a red.
 */

import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { channels } from "@gavin-hu/pi-bytefly/lib/base/colour.ts";
import type { Appearance } from "@gavin-hu/pi-bytefly/lib/base/theme.ts";
import { WEB_THEME_TOKENS } from "@gavin-hu/pi-bytefly/lib/surface/web/tokens.ts";
import { type Copy, type Stylesheet, rewrite } from "./palette.ts";
import { repo } from "./theme.ts";

/** The kit's values, one map per appearance: the derivation the copies are written from. */
const KIT: Record<Appearance, Readonly<Record<string, string>>> = WEB_THEME_TOKENS;

/** The kit's rows that are a theme variable verbatim, and the variable each states. */
const PLAIN: ReadonlyArray<readonly [token: string, variable: string]> = [
	["--canvas", "canvas"],
	["--surface", "canvasSubtle"],
	["--text", "text"],
	["--muted", "muted"],
	["--accent", "accent"],
	["--accent-alt", "accentAlt"],
	["--accent-2", "code"],
	["--danger", "danger"],
	["--success-soft", "successBg"],
	["--danger-soft", "errorBg"],
];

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

/** The six channel triples a poster's tint is written from. */
const TINTED: readonly Copy[] = [
	["--border-rgb", "--border"],
	["--accent-rgb", "--accent"],
	["--accent-alt-rgb", "--accent-alt"],
	["--success-rgb", "--success"],
	["--warn-rgb", "--warn"],
	["--danger-rgb", "--danger"],
];

/** The site's palette, under the site's own names; its two mixes are its own and stated below. */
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

/** A copy's block, as the selector that opens it and the appearance it draws. */
interface Block {
	selector: string;
	appearance: Appearance;
	copies: readonly Copy[];
}

/** The copies each stylesheet states, as this suite reads them. */
const SHEETS: Readonly<Record<string, readonly Block[]>> = {
	"assets/cards/cards.css": [{ selector: ":root", appearance: "dark", copies: [...POSTER, ...TINTED] }],
	"assets/covers/covers.css": [{ selector: ":root", appearance: "dark", copies: [...POSTER, ...TINTED] }],
	"docs/assets/css/site.css": [
		{ selector: ":root", appearance: "light", copies: SITE },
		{ selector: ':root[data-theme="dark"]', appearance: "dark", copies: SITE },
	],
};

/** The site's two tokens no kit role owns: a mix of two kit tokens, and never a literal. */
const SITE_OWN = ["--border-soft", "--selection"] as const;

/** A colour as one spelling: a formatter's spacing cannot fail a copy, and `0.5` against `.5` neither. */
function normalize(value: string): string {
	return value
		.replace(/\s+/g, " ")
		.replace(/\(\s+/g, "(")
		.replace(/\s+\)/g, ")")
		.replace(/\s*,\s*/g, ",")
		.replace(/(^|[^\d])0\./g, "$1.")
		.trim();
}

/** One stylesheet's text, from the repository root the captures also read. */
function stylesheet(path: string): string {
	return readFileSync(join(repo, path), "utf-8");
}

/** The script's view of one stylesheet, built from this suite's own table. */
function sheetOf(path: string): Stylesheet {
	return {
		path,
		blocks: (SHEETS[path] ?? []).map(({ selector, appearance, copies }) => [selector, appearance, copies] as const),
	};
}

/** Every `--name: value;` declaration in one block, as the value each states. */
function blockTokens(css: string, selector: string): Map<string, string> {
	const at = css.indexOf(`${selector} {`);
	if (at < 0) return new Map();
	const body = css.slice(at, css.indexOf("}", at));
	return new Map(
		[...body.matchAll(/--([\w-]+):\s*([^;]+);/g)].map((match) => [match[1] ?? "", (match[2] ?? "").trim()]),
	);
}

/** What a copy must state: its owner's value, or the owner's channels where the copy is a triple. */
function expected(copy: Copy, appearance: Appearance): string {
	const [token, owner] = copy;
	const value = KIT[appearance][owner] ?? "";
	return token.endsWith("-rgb") ? channels(value).join(",") : value;
}

describe("the palette copies", () => {
	test("read the theme's own inks, through the kit's derivation", () => {
		// The first hop of the chain: the rows a theme variable owns verbatim are that variable, so a
		// theme edit reaches the kit without a step in between that this suite would have to guess at.
		// `--success` is not one of them — the kit steps it toward the text in light, where the theme's
		// green is 4.48:1 on the raised plane — so the derivation is `lib/surface/web/palette.test.ts`'s.
		const drifted = (["dark", "light"] as const).flatMap((appearance) => {
			const theme = JSON.parse(
				readFileSync(join(repo, `packages/pi-bytefly/themes/bytefly-${appearance}.json`), "utf-8"),
			) as {
				vars: Record<string, string>;
			};
			return PLAIN.flatMap(([token, variable]) =>
				KIT[appearance][token] === theme.vars[variable]
					? []
					: [
							`${appearance}: the kit's ${token} is ${KIT[appearance][token]}, vars.${variable} is ${theme.vars[variable]}`,
						],
			);
		});
		expect(drifted).toEqual([]);
	});

	test("carry the kit's value for every colour they state", () => {
		const drifted = Object.entries(SHEETS).flatMap(([path, blocks]) =>
			blocks.flatMap(({ selector, appearance, copies }) => {
				const tokens = blockTokens(stylesheet(path), selector);
				return copies.flatMap((copy) => {
					const [token] = copy;
					const stated = normalize(tokens.get(token.slice(2)) ?? "");
					const want = normalize(expected(copy, appearance));
					return stated === want ? [] : [`${path} ${selector}: ${token} is ${stated}, the kit's is ${want}`];
				});
			}),
		);
		expect(drifted, "run `bun run sync:palette`, or fix the copy's place in this table").toEqual([]);
	});

	test("are what sync:palette writes, so a second run changes nothing", () => {
		const changed = Object.entries(SHEETS).flatMap(([path]) => {
			const css = stylesheet(path);
			const { text, problems } = rewrite(css, sheetOf(path), KIT);
			if (problems.length > 0) return [`${path}: ${problems.join(", ")}`];
			return text === css ? [] : [`${path}: the file is not what \`bun run sync:palette\` writes`];
		});
		expect(changed).toEqual([]);
	});

	test("tell a hand edit from a generated one", () => {
		// One ink moved by a hand: the command restores it and reports nothing, because the value is the
		// only drift — a copy that is not what the command writes is a red above, and green after a run.
		const css = stylesheet("assets/cards/cards.css");
		const edited = css.replace(
			/--warn: (#[0-9a-fA-F]{6});/,
			(_all, hex: string) => `--warn: ${hex === "#000000" ? "#000001" : "#000000"};`,
		);
		expect(edited).not.toBe(css);
		const written = rewrite(edited, sheetOf("assets/cards/cards.css"), KIT);
		expect(written.problems).toEqual([]);
		expect(written.text).toBe(css);
	});

	test("carry a one-hex theme edit into all three stylesheets", () => {
		// `--danger` is the theme's `danger` verbatim in both appearances (the first case proves it), so
		// moving the variable in a theme file is exactly this edit to the derived map.
		const edited: Record<Appearance, Readonly<Record<string, string>>> = {
			dark: { ...KIT.dark, "--danger": "#123456" },
			light: { ...KIT.light, "--danger": "#123456" },
		};
		for (const path of Object.keys(SHEETS)) {
			const text = rewrite(stylesheet(path), sheetOf(path), edited).text;
			const poster = path.startsWith("assets/");
			expect(text, `${path}: the ink`).toContain("--danger: #123456;");
			if (poster) expect(text, `${path}: the tint`).toContain("--danger-rgb: 18, 52, 86;");
		}
	});

	test("name a declaration a stylesheet no longer carries instead of writing one", () => {
		const css = stylesheet("assets/cards/cards.css").replace(/\t--warn-rgb: [^;]+;\n/, "");
		const written = rewrite(css, sheetOf("assets/cards/cards.css"), KIT);
		expect(written.problems).toEqual(["assets/cards/cards.css: `:root` does not declare --warn-rgb"]);
	});

	test("name the site's colours the kit does not carry, rather than copying one", () => {
		const carried = new Set(Object.values(KIT.dark).map(normalize));
		const css = stylesheet("docs/assets/css/site.css");
		const copied = [":root", ':root[data-theme="dark"]'].flatMap((selector) => {
			const tokens = blockTokens(css, selector);
			return SITE_OWN.flatMap((token) => {
				const value = tokens.get(token.slice(2)) ?? "";
				return carried.has(normalize(value)) ? [`${selector}: ${token} is ${value}, which the kit carries`] : [];
			});
		});
		expect(copied).toEqual([]);
	});

	test("derive the site's own tokens from two kit tokens, not from a literal", () => {
		const MIX = /^color-mix\(in srgb,var\(--[\w-]+\) \d+%,var\(--[\w-]+\)\)$/;
		const css = stylesheet("docs/assets/css/site.css");
		const literal = [":root", ':root[data-theme="dark"]'].flatMap((selector) => {
			const tokens = blockTokens(css, selector);
			return SITE_OWN.flatMap((token) => {
				const value = tokens.get(token.slice(2)) ?? "";
				return MIX.test(normalize(value)) ? [] : [`${selector}: ${token} is ${value}, not a mix of two kit tokens`];
			});
		});
		expect(literal).toEqual([]);
	});

	test("take the design page's radius ladder, since the site is served as written", () => {
		// The site cannot import the kit, so its corners are a copy like its colours: three steps at the
		// page's sizes and the pill a chip wears, named the site's way, and no rule spelling one out.
		const css = stylesheet("docs/assets/css/site.css");
		const root = /:root \{([\s\S]*?)\n\}/.exec(css)?.[1] ?? "";
		for (const [token, want] of [
			["--radius", "8px"],
			["--radius-large", "12px"],
			["--radius-pill", "999px"],
		] as const)
			expect(root, token).toContain(`${token}: ${want};`);
		expect(
			[...css.matchAll(/border-radius:[^;}]+/g)]
				.map((match) => match[0])
				.filter((value) => !/var\(--radius(?:-large|-pill)?\)/.test(value)),
			"a corner spelled as a number",
		).toEqual([]);
	});
});
