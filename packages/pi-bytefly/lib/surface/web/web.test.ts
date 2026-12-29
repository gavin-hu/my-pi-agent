/**
 * The Bytefly web brand system: tokens, the reset, components, the shell, and the sheet.
 * Assertions hold the markup/selector contract the pages and clients share; what the reader's
 * device says is `media.test.ts`, beside the module that words it.
 */

import { describe, expect, test } from "bun:test";
import { WEB_RESET_CSS } from "./reset.ts";
import { WEB_COMPONENTS_CSS } from "./components.ts";
import { WEB_LAYER_CSS, WEB_NOTES_CSS, WEB_NOTES_ROWS_CSS, WEB_SHELL_CSS } from "./shell.ts";
import { WEB_TURN_CSS } from "./components/turn.ts";
import { appHead, button, chip, docHead } from "../page/atoms.ts";
import { keysSheet } from "../page/controls.ts";
import { markIcon, TAB_TITLE_JS, tabTitle, themeToggle } from "../page/atoms.ts";
import { dialogScript, keysDialogScript } from "../page/dialog.ts";
import { THEME_TOGGLE_JS, WEB_THEME_STORAGE_KEY, themeScript, webThemeSlots } from "../page/theme.ts";
import { THEME_JS_PATH } from "../page/paths.ts";
import { INLINE_MODULE_JS } from "../../base/markdown/inline.ts";
import { RUNTIME_MODULE_JS } from "../page/client-script.ts";
import { chipNode, el } from "../page/client/dom.ts";
import { postJson } from "../page/client/http.ts";
import { typing } from "../page/client/keys.ts";
import { paintStatus } from "../page/client/status.ts";
import { raw } from "../../base/html.ts";
import { defaultShippedTheme, shippedThemes, type ShippedTheme } from "../../host/themes.ts";
import { defaultWebTokens, webThemeCss, webThemeTokens } from "./tokens.ts";

const THEME_JS = themeScript();
const WEB_THEME_CSS = webThemeCss();
const WEB_THEME_TOKENS = webThemeTokens();

const RUNTIME_BODY = RUNTIME_MODULE_JS.replace(/^export /gm, "");
const INLINE_BODY = INLINE_MODULE_JS.slice(
	INLINE_MODULE_JS.indexOf("\n\n") + 2,
	INLINE_MODULE_JS.lastIndexOf("\n\nexport { renderInline };"),
);

/** Every custom property the theme layer defines. */
const definedTokens = new Set([...WEB_THEME_CSS.matchAll(/--[a-z0-9-]+:/g)].map((match) => match[0].slice(0, -1)));

describe("web reset", () => {
	test("resets the body margin so the shell can fill the viewport", () => {
		expect(WEB_RESET_CSS).toContain("html,body{margin:0}");
	});

	test("normalises box sizing, and leaves hidden to the sheet's own line", () => {
		expect(WEB_RESET_CSS).toContain("*{box-sizing:border-box}");
		expect(WEB_RESET_CSS).not.toContain("[hidden]");
	});

	test("styles links from tokens, never literals", () => {
		expect(WEB_RESET_CSS).toContain("a{color:var(--accent)");
	});

	test("gives every focusable element one ring", () => {
		expect(WEB_RESET_CSS).toContain("outline:var(--focus-ring) solid var(--accent)");
		expect(WEB_RESET_CSS).toContain(":focus-visible");
	});

	test("carries the skip link and screen-reader helper", () => {
		expect(WEB_RESET_CSS).toContain(".skip{");
		expect(WEB_RESET_CSS).toContain(".skip:focus{");
		expect(WEB_RESET_CSS).toContain(".sr-only{");
	});
});

describe("web components", () => {
	test("uses only defined custom properties", () => {
		const used = new Set([...WEB_COMPONENTS_CSS.matchAll(/var\((--[a-z0-9-]+)\)/g)].map((match) => match[1]));
		for (const token of used) {
			expect(definedTokens.has(token), `undefined token ${token}`).toBe(true);
		}
	});

	test("draws every colour through a token", () => {
		// The kit is the one place a theme swap never reaches, so a literal here is a
		// colour that survives the toggle. Overlays are tokens too (`--scrim`); the only
		// encoded colour is the checkbox's `%23fff` data URI.
		expect(WEB_COMPONENTS_CSS).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
		expect(WEB_COMPONENTS_CSS).not.toContain("rgba(");
	});

	test("moves primary actions off the mark violet onto the accent", () => {
		expect(WEB_COMPONENTS_CSS).toContain(
			".bf-btn--primary{background:var(--accent);box-shadow:none;color:var(--on-accent);font-weight:var(--fw-bold)}",
		);
		expect(WEB_COMPONENTS_CSS).toContain(
			'.bf-thinking__level[aria-current="true"]{background:var(--accent);box-shadow:none;color:var(--on-accent);font-weight:var(--fw-extrabold)}',
		);
		expect(WEB_COMPONENTS_CSS).toContain(".bf-gauge__cells{color:var(--accent);font-variant-numeric:tabular-nums}");
		// The mark violet still paints the fly and the brand line, never a solid action or state fill.
		expect(WEB_COMPONENTS_CSS).not.toMatch(/background:var\(--signature\)/);
	});

	test("keeps the current thinking pill's label over its level ink", () => {
		expect(WEB_COMPONENTS_CSS.indexOf('.bf-thinking__level[aria-current="true"]{')).toBeGreaterThan(
			WEB_COMPONENTS_CSS.indexOf('.bf-thinking__level[data-level="max"]{'),
		);
	});

	test("leaves the shared focus ring on every input and control", () => {
		expect(WEB_COMPONENTS_CSS).not.toMatch(/outline\s*:\s*none/);
		expect(WEB_COMPONENTS_CSS).toContain(".bf-textarea{");
	});

	test("keeps ghost actions in the button face and primary hover off a brightness filter", () => {
		expect(WEB_COMPONENTS_CSS).not.toContain("filter:brightness");
		expect(WEB_COMPONENTS_CSS).toContain(
			".bf-btn--primary:hover{background:var(--accent);color:var(--on-accent);text-decoration:underline}",
		);
		expect(WEB_COMPONENTS_CSS).not.toMatch(/\.bf-btn--ghost\{[^}]*font:inherit/);
	});

	test("draws no border-left or border-top edge anywhere in the kit", () => {
		// The spinner's border-top-color is a decorative arc, not an edge, and is the one exception.
		const kit = [
			WEB_COMPONENTS_CSS.replace(WEB_TURN_CSS, ""),
			WEB_SHELL_CSS,
			WEB_NOTES_CSS,
			WEB_NOTES_ROWS_CSS,
			WEB_LAYER_CSS,
		].join("\n");
		expect(kit).not.toMatch(/border-(?:left|top)\s*:/);
		expect(WEB_COMPONENTS_CSS).toContain(
			".bf-comment--resolved{box-shadow:inset 0 0 0 1px var(--inset-container),inset 0 -2px 0 var(--success)}",
		);
	});

	test("rings an open menu trigger and caps the list in either direction", () => {
		expect(WEB_COMPONENTS_CSS).toContain(".bf-menu[open] .bf-menu__trigger{box-shadow:inset 0 0 0 1px var(--accent)");
		expect(WEB_COMPONENTS_CSS).toContain("max-height:min(320px,40vh);overflow-y:auto");
		expect(WEB_COMPONENTS_CSS).toContain(
			".bf-menu__list{position:absolute;top:100%;z-index:5;display:flex;flex-direction:column;gap:2px;max-width:calc(100vw - 2*var(--space-4));max-height:min(320px,40vh);overflow-y:auto;margin-top:6px;padding:var(--space-1);border:0;",
		);
		// A dialog's action row sits under a rule on what precedes it, never a border over itself.
		expect(WEB_COMPONENTS_CSS).not.toMatch(/border-(?:left|top)\s*:/);
	});

	test("gives the kit's small controls and inline buttons a finger's target", () => {
		expect(WEB_COMPONENTS_CSS).toContain(".bf-btn,.bf-tabs__item,.bf-field--button{min-height:44px}");
		expect(WEB_COMPONENTS_CSS).toContain(".bf-option,.bf-dialog__option{min-height:44px}");
		expect(WEB_COMPONENTS_CSS).toContain(".bf-sort{min-height:44px;min-width:44px}");
		expect(WEB_COMPONENTS_CSS).toContain(".bf-tree__row{min-height:44px}");
		expect(WEB_COMPONENTS_CSS).toContain(".bf-tree__tw--toggle::after{inset:-14px -16px}");
	});

	test("prints no glyph under the kit's smallest text step", () => {
		expect(WEB_COMPONENTS_CSS).not.toMatch(/font-size:(?:[0-9]|1[01])px/);
	});

	test("lets the table keep auto columns by default and leaves document prose flat", () => {
		expect(WEB_COMPONENTS_CSS).toContain(
			".bf-table{width:100%;border-collapse:collapse;table-layout:auto;font-size:var(--fs-md)}",
		);
		expect(WEB_COMPONENTS_CSS).toContain(
			".bf-md blockquote{margin-left:0;padding-left:0;padding-bottom:var(--space-1);color:var(--muted);box-shadow:inset 0 -2px 0 var(--border)}",
		);
		expect(WEB_COMPONENTS_CSS).toContain(
			".bf-md li.task{list-style:none;margin-left:-1.3em;padding-left:1.3em;text-indent:-1.3em}",
		);
		expect(WEB_COMPONENTS_CSS).toContain("@container (width <= 600px){.bf-md td{min-width:10em}}");
	});
});

/** The decoded SVG of every icon link in one markup string. */
function iconSvgs(markup: string): string[] {
	return [...markup.matchAll(/href="data:image\/svg\+xml,([^"]*)"/g)].map((match) =>
		decodeURIComponent(match[1] ?? ""),
	);
}

describe("web markup", () => {
	test("renders the shared document head", () => {
		const head = docHead({ title: "browse · <dir>" });
		expect(head).toContain('<meta charset="utf-8">');
		expect(head).toContain('name="color-scheme"');
		expect(head).toContain('<link rel="stylesheet" href="/app.css">');
		expect(head).not.toContain("<style>");
		expect(head).toContain(`src="${THEME_JS_PATH}"`);
		expect(head).toContain("&lt;dir&gt;");
	});

	test("links the brand mark as the tab icon, in the appearance the tab is in", () => {
		const head = docHead({ title: "browse" });
		// Two links, not one: an icon is its own document and cannot read the page's tokens,
		// so the appearance is chosen by the link rather than by a stylesheet.
		const links = head.split("\n").filter((line) => line.startsWith('<link rel="icon"'));
		expect(links).toHaveLength(2);
		expect(links[0]).not.toContain("media=");
		expect(links[1]).toContain('media="(prefers-color-scheme: light)"');
		for (const line of links) {
			// `data:` only, and one href per link: the page's CSP is `img-src 'self' data:`, so an
			// icon fetched from anywhere else would be a tab with no mark at all.
			expect(line.match(/href="/g)).toHaveLength(1);
			expect(line).toContain('href="data:image/svg+xml,');
		}
		expect(iconSvgs(head)).toHaveLength(2);
	});

	test("draws the tab icon from the same blocks as the lockup", () => {
		const icon = markIcon();
		// The shape is written once: a second copy is a mark that drifts the first time it is
		// redrawn, and the lockup and the tab would stop being the same mark.
		const rects = (svg: string) => svg.match(/<rect [^>]*\/>/g)?.join("");
		const lockup = appHead({ product: "board", subject: { label: "a", title: "a" }, facts: raw("") });
		for (const svg of iconSvgs(icon)) {
			expect(svg).toContain('viewBox="0 0 4 2"');
			expect(rects(svg)).toBe(rects(lockup));
		}
	});

	test("paints each icon with its own appearance's accent and mark", () => {
		const [dark = "", light = ""] = iconSvgs(markIcon());
		const darkTokens = defaultWebTokens("dark");
		const lightTokens = defaultWebTokens("light");
		expect(dark).toContain(darkTokens["--accent"]);
		expect(dark).toContain(darkTokens["--signature"]);
		expect(light).toContain(lightTokens["--accent"]);
		expect(light).toContain(lightTokens["--signature"]);
		expect(dark).not.toBe(light);
	});

	test("shapes a tab title as page, subject, count, and leaves out what a page lacks", () => {
		// One convention for the three served pages: the page's own name, lowercase and the
		// same word its lockup carries, then what it shows, then the count a reader opens the
		// tab for.
		expect(tabTitle("board", "my-pi-agent", "3 open")).toBe("board · my-pi-agent · 3 open");
		expect(tabTitle("board", "my-pi-agent")).toBe("board · my-pi-agent");
		expect(tabTitle("plan review", "Add rate limiting")).toBe("plan review · Add rate limiting");
		expect(tabTitle("browse", "src/billing")).toBe("browse · src/billing");
		// An empty part is not a part: a board that has nothing open is not "board · ".
		expect(tabTitle("board")).toBe("board");
		expect(tabTitle("board", "", "")).toBe("board");
	});

	test("hands the tab title's body to the bundle, safe to splice into a script", () => {
		// The board's count is live, so the page's script must build the same string.
		expect(TAB_TITLE_JS).toBe(String(tabTitle));
	});

	test("answers what the module answers once it is a script", () => {
		const browser = new Function(`return (${TAB_TITLE_JS});`)() as (
			product: string,
			subject?: string,
			count?: string,
		) => string;
		expect(browser("board", "my-pi-agent", "3 open")).toBe(tabTitle("board", "my-pi-agent", "3 open"));
		expect(browser("plan review", "Add rate limiting")).toBe(tabTitle("plan review", "Add rate limiting"));
		expect(browser("board")).toBe(tabTitle("board"));
	});

	test("serves the pre-paint theme from the one path the head asks for", () => {
		// The routers route this constant, so a page cannot point at a script no
		// route serves — which is what the literal in both routers allowed.
		expect(THEME_JS_PATH).toBe("/theme.js");
	});

	test("keeps the theme-toggle element contract", () => {
		const toggle = themeToggle();
		expect(toggle).toContain('id="theme-toggle"');
		expect(toggle).toContain('class="theme-glyph"');
		expect(toggle).toContain("bf-btn--icon");
	});

	test("escapes chip labels and applies the tone", () => {
		const rendered = chip({ label: "a<b", tone: "warn" });
		expect(rendered).toContain('class="bf-tag bf-tone--warn"');
		expect(rendered).toContain("a&lt;b");
	});

	test("renders a chip glyph as trusted markup", () => {
		const rendered = chip({ label: "ok", icon: raw("<svg></svg>") });
		expect(rendered).toContain("<svg></svg>");
	});

	test("escapes button labels and carries modifier attributes", () => {
		const rendered = button({ label: "Go", variant: "primary", pressed: true, attrs: { "data-x": "1" } });
		expect(rendered).toContain("bf-btn--primary");
		expect(rendered).toContain('aria-pressed="true"');
		expect(rendered).toContain('data-x="1"');
	});

	test("renders the shortcut sheet with one kbd per key", () => {
		const sheet = keysSheet([
			{ keys: "/ \u2318K", label: "Quick open" },
			{ keys: ["j", "k"], label: "Move <block> & comment" },
		]);
		expect(sheet).toContain('id="keys-dialog" hidden');
		expect(sheet).toContain('id="keys-close"');
		expect(sheet).toContain('<dl class="bf-keys">');
		expect(sheet).toContain('<kbd class="bf-kbd">/ \u2318K</kbd>');
		expect(sheet).toContain('<kbd class="bf-kbd">j</kbd> <kbd class="bf-kbd">k</kbd>');
		expect(sheet).toContain("Move &lt;block&gt; &amp; comment");
	});

	test("puts a note under the sheet, escaped like every other label", () => {
		// A rule that is not a key — what an open dialog keeps — belongs under the table, not
		// in a row of its own with a key nobody presses.
		const sheet = keysSheet([{ keys: "?", label: "this sheet" }], "A dialog keeps <t> for itself");
		expect(sheet).toContain('<p class="bf-keys__note">A dialog keeps &lt;t&gt; for itself</p>');
		expect(keysSheet([{ keys: "?", label: "this sheet" }])).not.toContain("bf-keys__note");
	});
});

describe("web theme runtime", () => {
	test("focuses a dialog's panel, or its autofocus target, through the native kit", () => {
		// The close button used to take the ring on every open, before the content.
		expect(dialogScript({ dialogId: "x" })).toContain('dialog.querySelector("[autofocus]")');
	});

	test("shares one storage key across the bootstrap and the toggle", () => {
		expect(THEME_JS).toContain(WEB_THEME_STORAGE_KEY);
		expect(THEME_TOGGLE_JS).toContain(WEB_THEME_STORAGE_KEY);
	});

	test("applies a saved theme before paint", () => {
		expect(THEME_JS).toContain("data-theme");
		expect(() => new Function(THEME_JS)).not.toThrow();
	});

	test("wires the toggle to the shared element contract", () => {
		expect(THEME_TOGGLE_JS).toContain('getElementById("theme-toggle")');
		expect(THEME_TOGGLE_JS).toContain(".theme-glyph");
		expect(THEME_TOGGLE_JS).toContain("prefers-color-scheme: light");
		expect(THEME_TOGGLE_JS).toContain("data-theme");
		expect(() => new Function(THEME_TOGGLE_JS)).not.toThrow();
	});

	test("derives one palette per stated canvas and every palette carries the same web tokens", () => {
		const themes = shippedThemes();
		const palettes = themes.flatMap((theme) => theme.palettes);
		const defaultDarkKey = defaultShippedTheme(themes, "dark")?.key ?? "dark";
		expect(Object.keys(WEB_THEME_TOKENS).sort()).toEqual(palettes.map((palette) => palette.key).sort());
		const reference = Object.keys(WEB_THEME_TOKENS[defaultDarkKey] ?? {}).sort();
		expect(reference.length).toBeGreaterThan(0);
		for (const palette of palettes) {
			const tokens = WEB_THEME_TOKENS[palette.key] ?? {};
			expect(Object.keys(tokens).sort(), palette.key).toEqual(reference);
			if (palette.key !== defaultDarkKey) {
				expect(WEB_THEME_CSS).toContain(`:root[data-theme="${palette.key}"]{`);
			}
		}
		for (const theme of themes) {
			for (const [name, value] of Object.entries(theme.document.vars)) {
				if (!name.startsWith("web-")) continue;
				const match = /^web-(dark|light)-(.+)$/.exec(name);
				if (match === null) throw new Error(`${theme.name}: ${name} is not a per-appearance web token`);
				const appearance = match[1] === "light" ? "light" : "dark";
				const key = appearance === theme.appearance ? theme.key : `${theme.key}-${appearance}`;
				expect(WEB_THEME_TOKENS[key]?.[`--${match[2]}`], `${theme.name} ${name}`).toBe(value);
			}
		}
		expect(WEB_THEME_TOKENS["cool-light"]).toBeDefined();
		expect(WEB_THEME_CSS).toContain(':root[data-theme="cool-light"]{');
		expect(WEB_THEME_TOKENS["warm-light"]).toBeDefined();
		expect(WEB_THEME_CSS).toContain(':root[data-theme="warm-light"]{');
	});

	test("resets paper to the light palette with a selector that outranks every active data-theme", () => {
		const print = WEB_THEME_CSS.slice(WEB_THEME_CSS.lastIndexOf("@media print{"));
		expect(print.startsWith("@media print{:root:root{")).toBe(true);
		expect(print).toContain("color-scheme:light");
		// The print selector has the same (0,2,0) specificity as every `:root[data-theme]` rule above
		// it, and lands after them, so a selected dark theme cannot keep its canvas on paper.
		const defaultLight = defaultWebTokens("light");
		for (const [token, value] of Object.entries(defaultLight)) {
			expect(print, `print light token ${token}`).toContain(`${token}:${value}`);
		}
	});

	test("maps Pi theme settings to light/dark palette slots without a per-theme table", () => {
		const themes = shippedThemes();
		expect(webThemeSlots(undefined, themes)).toEqual({ light: "cool-light", dark: "cool" });
		expect(webThemeSlots("system", themes)).toEqual({ light: "cool-light", dark: "cool" });
		expect(webThemeSlots("bytefly-warm", themes)).toEqual({ light: "warm-light", dark: "warm" });
		expect(webThemeSlots("bytefly-cool", themes)).toEqual({ light: "cool-light", dark: "cool" });
		expect(webThemeSlots("bytefly-cool/bytefly-warm", themes)).toEqual({ light: "cool-light", dark: "warm" });
		expect(webThemeSlots("bytefly-warm/bytefly-cool", themes)).toEqual({ light: "warm-light", dark: "cool" });
		expect(webThemeSlots("bytefly-gone", themes)).toEqual({ light: "cool-light", dark: "cool" });
		const dusk: ShippedTheme = {
			key: "dusk",
			name: "bytefly-dusk",
			appearance: "dark",
			document: { vars: { canvas: "#000000", "web-dark-canvas": "#000000" }, colors: {}, export: { pageBg: "canvas" } },
			palettes: [{ key: "dusk", appearance: "dark", tokens: { "--canvas": "#000000" } }],
		};
		const withDusk = [...themes, dusk];
		expect(webThemeSlots("bytefly-dusk", withDusk)).toEqual({ light: "cool-light", dark: "dusk", pin: "dark" });
		expect(webThemeSlots("bytefly-warm/bytefly-dusk", withDusk)).toEqual({ light: "warm-light", dark: "dusk" });
		expect(webThemeSlots("bytefly-gone/bytefly-dusk", withDusk)).toEqual({ light: "cool-light", dark: "dusk" });
	});

	test("themeScript names the slot keys, the active palette, and compiles", () => {
		const script = themeScript({ light: "light", dark: "dusk", pin: "dark" });
		expect(script).toContain("data-light-palette");
		expect(script).toContain("data-dark-palette");
		expect(script).toContain('"dusk"');
		expect(script).toContain('"light"');
		expect(script).toContain('"dark"');
		expect(script).toContain("localStorage");
		expect(() => new Function(script)).not.toThrow();
	});

	test("settles the tab icon by the light slot's palette key, not the literal name", () => {
		expect(THEME_JS).toContain('getAttribute("data-light-palette")');
		expect(THEME_TOGGLE_JS).toContain('getAttribute("data-light-palette")');
		expect(themeScript({ light: "warm-light", dark: "warm" })).toContain('r.setAttribute("data-light-palette",L)');
	});

	test("wires the shortcut sheet to the shared element contract", () => {
		const script = keysDialogScript("keys-open");
		expect(script).toContain('getElementById("keys-dialog")');
		expect(script).toContain('getElementById("keys-close")');
		expect(script).toContain('getElementById("keys-open")');
		expect(script).toContain("window.bfKeys");
		expect(() => new Function(script)).not.toThrow();
	});

	test("opens a sheet from the trigger it is handed", () => {
		// The sheet's ids are fixed; the trigger is whatever id the page's button wears.
		expect(keysDialogScript("keys-open")).toContain('getElementById("keys-open")');
		expect(keysDialogScript("a-page-trigger")).toContain('getElementById("a-page-trigger")');
	});

	test("opens natively, closes on Esc, and restores focus for any dialog", () => {
		const script = dialogScript({ dialogId: "approve-dialog", closeId: "approve-cancel", globalName: "bfApprove" });
		expect(script).toContain('getElementById("approve-dialog")');
		expect(script).toContain('getElementById("approve-cancel")');
		expect(script).toContain("window.bfApprove");
		expect(script).toContain("dialog.showModal()");
		// The browser owns sequential focus containment now: the kit's job is the top layer,
		// the explicit initial focus, Escape before the page, and a guard while it is open.
		expect(script).toContain('dialog.querySelector("[autofocus]")');
		expect(script).toContain("dialog.hidden = false;");
		expect(script).toContain('openerId !== "" ? document.getElementById(openerId)');
		expect(script).toContain('document.addEventListener("focusin"');
		expect(script).toContain("event.stopPropagation();");
		expect(() => new Function(script)).not.toThrow();
	});
});

describe("web client runtime", () => {
	test("carries each body once, and the string is safe to splice", () => {
		for (const fn of [el, chipNode, typing, paintStatus, postJson]) {
			expect(RUNTIME_BODY.split(String(fn)).length, String(fn).slice(0, 40)).toBe(2);
		}
	});

	test("a spliced bundle builds and answers the same as the module", () => {
		const made: Array<{ tag: string; className: string; textContent: string | null }> = [];
		const fakeHtml = {
			createElement(tag: string) {
				const node = { tag, className: "", textContent: null as string | null, title: "" };
				made.push(node);
				return node;
			},
		};
		const bundle = new Function(
			"globalThis",
			"fetch",
			`${RUNTIME_BODY}\nreturn { el: el, typing: typing, paintStatus: paintStatus, postJson: postJson };`,
		) as (
			g: unknown,
			f: unknown,
		) => {
			el: typeof el;
			typing: typeof typing;
			paintStatus: typeof paintStatus;
			postJson: typeof postJson;
		};
		const runtime = bundle({ document: fakeHtml }, async () => ({}));

		const node = runtime.el("span", "bf-chip", "billing-core");
		expect(node.textContent).toBe("billing-core");
		expect(made[0]?.className).toBe("bf-chip");
		expect(runtime.el("p").textContent).toBeNull();

		expect(runtime.typing({ tagName: "INPUT" })).toBe(true);
		expect(runtime.typing({ tagName: "textarea" })).toBe(true);
		expect(runtime.typing({ tagName: "div", isContentEditable: true })).toBe(true);
		expect(runtime.typing({ tagName: "body" })).toBe(false);
		expect(runtime.typing({})).toBe(false);

		runtime.paintStatus(node, "live \u00B7 3m", "saved");
		expect(node.className).toBe("bf-status bf-status--saved");
		expect(node.title).toBe("live \u00B7 3m");
		runtime.paintStatus(node, "");
		expect(node.className).toBe("bf-status");
		expect(node.textContent).toBe("");
	});

	test("reads the reply body on both branches, so a refusal keeps its reason", async () => {
		const calls: Array<{ url: string; init: RequestInit }> = [];
		const fakeFetch = async (url: string, init: RequestInit) => {
			calls.push({ url, init });
			return {
				ok: false,
				status: 409,
				json: async () => ({ error: "the plan changed on disk" }),
			};
		};
		const global = { document: { createElement: () => ({ className: "", textContent: null, title: "" }) } };
		const runtime = new Function("globalThis", "fetch", `${RUNTIME_BODY}\nreturn { postJson: postJson };`)(
			global,
			fakeFetch,
		) as { postJson: typeof postJson };
		const before = globalThis.fetch;
		Object.assign(globalThis, { fetch: fakeFetch });
		try {
			const result = await runtime.postJson("/api/feedback?token=t", { annotations: [] });
			expect(result).toEqual({ ok: false, status: 409, body: { error: "the plan changed on disk" } });
		} finally {
			Object.assign(globalThis, { fetch: before });
		}
		expect(calls[0]?.init.method).toBe("POST");
		expect(calls[0]?.init.headers).toEqual({ "Content-Type": "application/json" });
		expect(calls[0]?.init.body).toBe('{"annotations":[]}');
	});

	test("a body that is not JSON costs the reason, not the answer", async () => {
		const fakeFetch = async () => ({
			ok: true,
			status: 200,
			json: async () => {
				throw new Error("not json");
			},
		});
		const before = globalThis.fetch;
		Object.assign(globalThis, { fetch: fakeFetch });
		try {
			expect(await postJson("/api/x", {})).toEqual({ ok: true, status: 200, body: null });
		} finally {
			Object.assign(globalThis, { fetch: before });
		}
	});
});

describe("web markdown", () => {
	/** One node the renderer made: an element, or a text node when the tag is `#text`. */
	class FakeNode {
		children: FakeNode[] = [];
		href = "";
		target = "";
		rel = "";
		textContent: string | null = null;
		constructor(
			readonly tag: string,
			readonly className = "",
		) {}
		appendChild(child: FakeNode): void {
			this.children.push(child);
		}
	}

	/** What the fragment appends for one piece of inline Markdown. */
	function render(text: string): FakeNode {
		const container = new FakeNode("#root");
		const document = {
			createElement: (tag: string) => new FakeNode(tag),
			createTextNode: (value: string) => Object.assign(new FakeNode("#text"), { textContent: value }),
		};
		const location = { href: "http://127.0.0.1:7000/board?token=t" };
		const run = new Function(
			"el",
			"document",
			"location",
			`${INLINE_BODY}\nreturn { safeHref: safeHref, renderInline: renderInline };`,
		) as (
			el: (tag: string, className?: string) => FakeNode,
			doc: unknown,
			loc: unknown,
		) => {
			safeHref: (url: string, base: string) => string | null;
			renderInline: (into: FakeNode, text: string) => void;
		};
		const parsed = run((tag, className) => new FakeNode(tag, className), document, location);
		parsed.renderInline(container, text);
		return container;
	}

	/** The tag of each child, in the order the renderer appended it. */
	function tags(node: FakeNode): string[] {
		return node.children.map((child) => child.tag);
	}

	test("crosses as source, and appends text nodes and four atoms only", () => {
		// The bundle is a template literal, so a backtick or an interpolation would end the
		// script; and the point of the renderer is that it never assembles markup.
		expect(INLINE_BODY).not.toContain("`");
		expect(INLINE_BODY).not.toContain("${");
		expect(INLINE_BODY).not.toContain("innerHTML");
		expect(INLINE_BODY).not.toContain("<code");
		expect(INLINE_BODY).toContain("function renderInline(");
		expect(INLINE_BODY).toContain("function safeHref(");

		const made = render("`retry` **twice** *soon* [docs](https://example.com/x)");
		expect(tags(made)).toEqual(["code", "#text", "strong", "#text", "em", "#text", "a"]);
		expect(made.children[0]?.textContent).toBe("retry");
		expect(made.children[2]?.textContent).toBe("twice");
		expect(made.children[4]?.textContent).toBe("soon");
		const link = made.children[6];
		expect(link?.textContent).toBe("docs");
		expect(link?.href).toBe("https://example.com/x");
		expect(link?.target).toBe("_blank");
		expect(link?.rel).toBe("noreferrer noopener");
	});

	test("keeps a target it cannot vouch for as text, not as a link", () => {
		// The URL parser strips a tab or a newline, so a target that only looks relative is
		// cross-origin once parsed: it must stay text, like every scheme but three.
		for (const target of [
			"javascript:alert(1)",
			"data:text/html,hi",
			"//evil.example/x",
			"https://user:pass@example.com/",
			"/\t/evil.example",
		]) {
			const source = `[x](${target})`;
			const made = render(source);
			// A refused target is text, whole: an unbalanced parenthesis in one only splits the
			// run of text nodes, and joining it back is what the reader sees.
			expect(
				tags(made).filter((tag) => tag === "a"),
				target,
			).toEqual([]);
			expect(made.children.map((child) => child.textContent).join(""), target).toBe(source);
		}
	});

	test("resolves a same-origin target and leaves markup as text", () => {
		// A page's own paths are the one relative target it may hand a source at: the note
		// and the plan both get a working link to the page they are read on.
		const relative = render("[files](/files?p=docs)");
		expect(tags(relative)).toEqual(["a"]);
		expect(relative.children[0]?.href).toBe("http://127.0.0.1:7000/files?p=docs");

		// `renderInline` never parses: an HTML tag a person typed is a sentence about one.
		const markup = render("<b>hi</b> and <script>x</script>");
		expect(tags(markup)).toEqual(["#text"]);
		expect(markup.children[0]?.textContent).toBe("<b>hi</b> and <script>x</script>");
	});
});
