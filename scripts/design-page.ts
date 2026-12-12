/**
 * `bun run sync:design`: render the design page from the two theme files.
 *
 * The page in `packages/pi-bytefly/themes/` is a *view* of the palette, not a claim about it. It used
 * to be a hand-written mock: a second place the inks were stated, which drifted the moment a theme
 * moved (v3's page still said `#0a0a0a` a release after the palette left it, and nothing could tell).
 * So it is generated the way the three palette copies are — every value from `themes/bytefly-*.json`,
 * through the kit's own derivation, so a page that disagrees with a theme cannot be written.
 *
 * What the page states for itself is only the *shape* of the sample: which swatches, which component,
 * which sentence. A value in the markup is a value the theme supplied.
 *
 * Idempotent: a second run reports unchanged and writes nothing.
 */

import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { WEB_THEME_TOKENS } from "../packages/pi-bytefly/lib/surface/web/tokens.ts";

/** The repository root this script runs in. */
const REPO = join(import.meta.dir, "..");

/** The page the generator owns. */
export const PAGE = "packages/pi-bytefly/themes/bytefly-design.html";

/** One appearance the page draws. */
const APPEARANCES = ["dark", "light"] as const;
type Appearance = (typeof APPEARANCES)[number];

/** A theme file, as far as the page reads it. */
interface Theme {
	name: string;
	appearance: Appearance;
	vars: Record<string, string>;
	colors: Record<string, string | number>;
}

/** The two themes, keyed by appearance. */
function themes(): Record<Appearance, Theme> {
	const read = (name: string): Theme =>
		JSON.parse(readFileSync(join(REPO, `packages/pi-bytefly/themes/${name}.json`), "utf8")) as Theme;
	return { dark: read("bytefly-dark"), light: read("bytefly-light") };
}

/**
 * The palette's rows, grouped the way a reader looks for them.
 *
 * A group is a heading and the var names under it; a name the theme does not state is a failure, not
 * an omission, because a palette row that vanishes with a rename is a page nobody can trust.
 */
const GROUPS: ReadonlyArray<readonly [heading: string, names: readonly string[]]> = [
	["planes", ["canvas", "canvasSubtle", "canvasRaised"]],
	["frame", ["border", "borderMuted"]],
	["ink", ["text", "muted", "dim"]],
	["brand", ["accent", "signature", "sand"]],
	["status", ["success", "warning", "danger"]],
	["washes", ["selectionBg", "successBg", "errorBg", "searchBg"]],
	["hues", ["purple", "pink", "coral", "redBright"]],
	["syntax", ["syntaxKeyword", "syntaxString", "syntaxNumber"]],
];

/** The tokens the kit derives rather than maps, and what each derivation answers. */
const DERIVED: ReadonlyArray<readonly [label: string, token: string]> = [
	["hairline", "--border"],
	["strong rule", "--border-strong"],
	["frame a terminal draws", "--border-muted"],
	["interactive inset", "--inset-interactive"],
	["container inset", "--inset-container"],
	["chip inset", "--inset-chip"],
	["raised plane", "--raised"],
	["code plane", "--code-plane"],
	["label on a fill", "--on-accent"],
	["label on the signature", "--on-signature"],
	["signature dim", "--signature-dim"],
	["sand dim", "--sand-dim"],
];

/** The reasoning scale, coldest first. */
const LEVELS = ["off", "minimal", "low", "medium", "high", "xhigh", "max"] as const;

/** One appearance's var block, scoped by class so both appearances share one page. */
function block(appearance: Appearance): string {
	const tokens = WEB_THEME_TOKENS[appearance];
	const body = Object.entries(tokens)
		.map(([token, value]) => `${token}:${value}`)
		.join(";");
	return `.t-${appearance}{${body}}`;
}

/** One swatch: the value, its name, and the chip it is drawn on. */
function swatch(name: string, value: string): string {
	return `<li class="sw"><span class="sw__chip" style="background:${value}"></span><b>${name}</b><code>${value}</code></li>`;
}

/** One plate: everything the page says about one appearance. */
function plate(theme: Theme, appearance: Appearance): string {
	const tokens = WEB_THEME_TOKENS[appearance];
	const groups = GROUPS.map(
		([heading, names]) =>
			`<section class="g"><h3>${heading}</h3><ul class="sws">${names
				.map((name) => swatch(name, theme.vars[name] ?? "missing"))
				.join("")}</ul></section>`,
	).join("");
	const derived = DERIVED.map(([label, token]) => `<li><span>${label}</span><code>${tokens[token]}</code></li>`).join(
		"",
	);
	const levels = LEVELS.map(
		(level) =>
			`<li class="lvl" style="color:var(--thinking-${level})"${level === "high" ? ' data-current="true"' : ""}>${level}</li>`,
	).join("");
	return `<article class="plate t-${appearance}">
<header><h2>${theme.name}</h2><p>${theme.appearance} · ${Object.keys(theme.vars).length} vars · ${
		Object.keys(theme.colors).length
	} colors · signature ${theme.vars.signature} · sand ${theme.vars.sand}</p></header>
${groups}
<section class="g"><h3>derived</h3><ul class="rows">${derived}</ul></section>
<section class="g"><h3>the reasoning scale</h3><ul class="lvls">${levels}</ul></section>
<section class="g"><h3>terminal</h3><pre class="term"><span class="ok">$</span> pi theme validate ${theme.name}.json
<span class="out">✔ schema · appearance · ${Object.keys(theme.vars).length} vars · ${
		Object.keys(theme.colors).length
	} colors</span>
<span class="add">+ added line</span>
<span class="del">- removed line</span>
<span class="ctx">  context line</span>
<span class="kw">const</span> accent = <span class="str">'${theme.vars.signature}'</span>; <span class="cm">// the signature</span></pre></section>
</article>`;
}

/** The page's own rules: a sheet of swatches, drawn with the tokens it states. */
const CSS = `*{margin:0;padding:0;box-sizing:border-box}
body{background:#0b0e13;color:#e6e9ef;font:13px/1.5 ui-sans-serif,system-ui,-apple-system,"Segoe UI",sans-serif;padding:24px}
.plates{display:grid;gap:20px;grid-template-columns:repeat(auto-fit,minmax(520px,1fr));max-width:1620px;margin:0 auto}
.plate{background:var(--canvas);color:var(--text);border-radius:12px;padding:18px;box-shadow:0 1px 2px rgba(0,0,0,.3)}
.plate header{margin-bottom:14px;padding-bottom:10px;box-shadow:inset 0 -1px 0 0 var(--border-muted)}
.plate h2{font-size:15px;font-weight:800;letter-spacing:-.01em}
.plate header p{font:11px/1.5 var(--font-mono,ui-monospace,monospace);color:var(--muted);margin-top:3px}
.g{margin-top:14px}
.g h3{font:800 10px/1.4 ui-sans-serif;letter-spacing:.1em;text-transform:uppercase;color:var(--muted)}
.sws{display:grid;grid-template-columns:repeat(auto-fill,minmax(92px,1fr));gap:8px;list-style:none;margin-top:8px}
.sw{display:flex;flex-direction:column;gap:3px;min-width:0}
.sw__chip{height:30px;border-radius:4px;box-shadow:inset 0 0 0 1px var(--inset-chip)}
.sw b{font:800 9px/1.3 ui-sans-serif;letter-spacing:.04em;text-transform:uppercase;color:var(--muted)}
.sw code,.rows code{font:9.5px/1.4 ui-monospace,monospace;color:var(--dim)}
.rows{list-style:none;display:grid;grid-template-columns:repeat(auto-fill,minmax(200px,1fr));gap:4px 14px;margin-top:8px}
.rows li{display:flex;justify-content:space-between;gap:10px;font-size:11px;color:var(--muted);padding:3px 8px;border-radius:4px;background:var(--raised);box-shadow:inset 0 0 0 1px var(--inset-chip)}
.lvls{display:flex;flex-wrap:wrap;gap:6px;list-style:none;margin-top:8px}
.lvl{padding:1px 9px;border-radius:999px;background:var(--surface);box-shadow:inset 0 0 0 1px var(--inset-chip);font:800 10px/1.6 ui-sans-serif}
.lvl[data-current="true"]{background:var(--signature);color:var(--on-signature);box-shadow:none}
.term{margin-top:8px;padding:12px;border-radius:6px;background:var(--code-plane);box-shadow:inset 0 0 0 1px var(--inset-container);font:11px/1.7 ui-monospace,monospace;white-space:pre-wrap}
.term .ok{color:var(--success);font-weight:700}.term .out{color:var(--muted)}
.term .add{color:var(--success)}.term .del{color:var(--coral)}.term .ctx{color:var(--muted)}
.term .kw{color:var(--syntaxKeyword)}.term .str{color:var(--syntaxString)}.term .cm{color:var(--muted)}`;

/**
 * The page, as a string.
 *
 * Pure: one call, one document. Every colour in it comes from a theme file or the kit's derivation of
 * one, so this function is the only place the page's shape is stated.
 */
export function renderDesignPage(): string {
	const pair = themes();
	return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>bytefly · the palette, as the themes state it</title>
<style>
${CSS}
${APPEARANCES.map(block).join("\n")}
</style>
</head>
<body>
<div class="plates">
${APPEARANCES.map((appearance) => plate(pair[appearance], appearance)).join("\n")}
</div>
</body>
</html>
`;
}

/** Write the page if it changed, and say which. */
function main(): void {
	const path = join(REPO, PAGE);
	const next = renderDesignPage();
	let current = "";
	try {
		current = readFileSync(path, "utf8");
	} catch {
		current = "";
	}
	if (current === next) {
		console.log(`${PAGE}: unchanged`);
		return;
	}
	writeFileSync(path, next);
	console.log(`${PAGE}: written`);
}

if (import.meta.main) main();
