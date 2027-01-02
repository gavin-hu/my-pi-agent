/**
 * The palette copies: the landing page, the posting cards and the design plate carry hand-authored
 * copies of the theme's colours, and the landing screenshots carry a stamp of the theme files they
 * were captured from. Every copy is pinned to `bytefly-cool.json`/`bytefly-warm.json` here so a theme
 * retune cannot leave a reader looking at an older palette.
 */

import { describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { channels } from "../packages/pi-bytefly/lib/base/theme.ts";

/** The repository root: this suite sits in `scripts/`. */
const REPO = join(import.meta.dir, "..");

interface ThemeFile {
	readonly vars: Record<string, string>;
}

function theme(name: string): ThemeFile {
	return JSON.parse(readFileSync(join(REPO, "packages", "pi-bytefly", "themes", `${name}.json`), "utf8")) as ThemeFile;
}

const COOL = theme("bytefly-cool");
const WARM = theme("bytefly-warm");

function value(themeFile: ThemeFile, token: string): string {
	const found = themeFile.vars[token];
	if (found === undefined) throw new Error(`missing theme token ${token}`);
	return found;
}

function normalise(input: string): string {
	return input.replace(/\s+/g, " ").trim().toLowerCase();
}

function properties(block: string): Record<string, string> {
	const out: Record<string, string> = {};
	for (const match of block.matchAll(/--([a-z0-9-]+)\s*:\s*([^;}]+)(?:;|$)/g)) {
		const name = match[1];
		const valueText = match[2];
		if (name !== undefined && valueText !== undefined) out[name] = normalise(valueText);
	}
	return out;
}

function rgbChannels(hex: string): string {
	return channels(hex).join(", ");
}

function cssBlock(source: string, selector: string): string {
	const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
	const match = new RegExp(`${escaped}\\s*\\{([^}]*)\\}`).exec(source);
	if (match?.[1] === undefined) throw new Error(`missing CSS block ${selector}`);
	return match[1];
}

const SITE_TOKENS: ReadonlyArray<readonly [string, string]> = [
	["canvas", "canvas"],
	["surface", "surface"],
	["raised", "raised"],
	["text", "text"],
	["muted", "muted"],
	["dim", "dim"],
	["accent", "accent"],
	["signature", "signature"],
	["sand", "sand"],
	["success", "success"],
	["warn", "warn"],
	["danger", "danger"],
	["border", "border"],
	["border-strong", "border-strong"],
	["inset-chip", "inset-chip"],
	["inset-container", "inset-container"],
	["accent-soft", "accent-soft"],
	["on-accent", "on-accent"],
	["code-plane", "code-plane"],
	["success-soft", "success-soft"],
	["danger-soft", "danger-soft"],
	["warn-soft", "warn-soft"],
	["search-soft", "search-soft"],
];

const CARD_TOKENS: ReadonlyArray<readonly [string, string]> = [
	["canvas", "canvas"],
	["surface", "surface"],
	["raised", "raised"],
	["text", "text"],
	["muted", "muted"],
	["dim", "dim"],
	["accent", "accent"],
	["accent-alt", "signature"],
	["accent-2", "sand"],
	["success", "success"],
	["warn", "warn"],
	["danger", "danger"],
];

const CARD_RGB: ReadonlyArray<readonly [string, string]> = [
	["border-rgb", "border"],
	["accent-rgb", "accent"],
	["accent-alt-rgb", "signature"],
	["success-rgb", "success"],
	["warn-rgb", "warn"],
	["danger-rgb", "danger"],
];

const PLATE_TOKENS: ReadonlyArray<readonly [string, string]> = [
	["canvas", "canvas"],
	["surface", "surface"],
	["raised", "raised"],
	["border-muted", "border-muted"],
	["text", "text"],
	["muted", "muted"],
	["dim", "dim"],
	["accent", "accent"],
	["signature", "signature"],
	["sand", "sand"],
	["success", "success"],
	["warn", "warn"],
	["danger", "danger"],
	["search-soft", "search-soft"],
	["success-soft", "success-soft"],
	["danger-soft", "danger-soft"],
	["warn-soft", "warn-soft"],
	["border", "border"],
	["border-strong", "border-strong"],
	["inset-interactive", "inset-interactive"],
	["inset-container", "inset-container"],
	["inset-chip", "inset-chip"],
	["accent-soft", "accent-soft"],
	["on-accent", "on-accent"],
	["on-signature", "on-signature"],
	["code-plane", "code-plane"],
	["md-code", "md-code"],
	["tok-comment", "tok-comment"],
	["tok-keyword", "tok-keyword"],
	["tok-string", "tok-string"],
	["tok-number", "tok-number"],
	["tok-literal", "tok-literal"],
	["tok-tag", "tok-tag"],
	["tok-attr", "tok-attr"],
	["tok-prop", "tok-prop"],
	["tok-var", "tok-var"],
	["thinking-off", "thinking-off"],
	["thinking-minimal", "thinking-minimal"],
	["thinking-low", "thinking-low"],
	["thinking-medium", "thinking-medium"],
	["thinking-high", "thinking-high"],
	["thinking-xhigh", "thinking-xhigh"],
	["thinking-max", "thinking-max"],
];

describe("the landing page's palette copy", () => {
	test("matches the cool and warm theme files in every palette block", () => {
		const html = readFileSync(join(REPO, "site", "index.html"), "utf8");
		const slots: ReadonlyArray<readonly [string, ThemeFile, string]> = [
			[":root,\n:root[data-theme=\"cool\"]", COOL, "dark"],
			[":root[data-theme=\"cool-light\"]", COOL, "light"],
			[":root[data-theme=\"warm\"]", WARM, "dark"],
			[":root[data-theme=\"warm-light\"]", WARM, "light"],
		];
		for (const [selector, themeFile, appearance] of slots) {
			const declared = properties(cssBlock(html, selector));
			for (const [siteVar, token] of SITE_TOKENS) {
				expect(declared[siteVar], `${selector} --${siteVar}`).toBe(
					normalise(value(themeFile, `web-${appearance}-${token}`)),
				);
			}
		}
	});
});

describe("the posting cards' and covers' palette copies", () => {
	for (const file of ["cards/cards.css", "covers/covers.css"]) {
		test(`${file} matches bytefly-cool.json`, () => {
			const source = readFileSync(join(REPO, "assets", file), "utf8");
			const declared = properties(cssBlock(source, ":root"));
			for (const [cssVar, token] of CARD_TOKENS) {
				expect(declared[cssVar], `${file} --${cssVar}`).toBe(
					normalise(value(COOL, `web-dark-${token}`)),
				);
			}
			for (const [cssVar, token] of CARD_RGB) {
				expect(declared[cssVar], `${file} --${cssVar}`).toBe(rgbChannels(value(COOL, `web-dark-${token}`)));
			}
		});
	}
});

describe("the design plate's palette copy", () => {
	test("matches bytefly-cool.json for both canvases", () => {
		const html = readFileSync(join(REPO, "packages", "pi-bytefly", "themes", "bytefly-design.html"), "utf8");
		for (const [appearance, selector] of [
			["dark", ".t-dark"],
			["light", ".t-light"],
		] as const) {
			const declared = properties(cssBlock(html, selector));
			for (const [plateVar, token] of PLATE_TOKENS) {
				expect(declared[plateVar], `${selector} --${plateVar}`).toBe(
					normalise(value(COOL, `web-${appearance}-${token}`)),
				);
			}
		}
		const dark = html.slice(html.indexOf('<article class="plate t-dark">'), html.indexOf('<article class="plate t-light">'));
		expect(dark).toContain(`<b>border</b><code>${value(COOL, "border")}</code>`);
		expect(html).toContain(`<b>border</b><code>${value(COOL, "web-light-border")}</code>`);
	});
});

describe("the landing captures' palette stamp", () => {
	test("matches the theme files the shots were stated from", () => {
		const stampPath = join(REPO, "site", "assets", "screens", "palette-stamp.json");
		const stamp = JSON.parse(readFileSync(stampPath, "utf8")) as Record<string, string>;
		for (const [name, themeFile] of [
			["bytefly-cool", COOL],
			["bytefly-warm", WARM],
		] as const) {
			const digest = createHash("sha256").update(JSON.stringify(themeFile.vars)).digest("hex");
			expect(stamp[name], `${name}: run bun run capture:site after a palette retune`).toBe(digest);
		}
	});
});
