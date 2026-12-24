/**
 * The browser theme runtime shared by the Bytefly web surfaces: the storage
 * key, the pre-paint bootstrap, and the header toggle wiring.
 *
 * The palette slots come from the shipped theme files (`host/themes.ts`): each
 * file states one web palette per canvas it draws, and a Pi `theme` setting
 * names a single theme or a `light/dark` pair. A single theme that states both
 * canvases fills both slots and follows the system like a pair; one that states
 * only its own appearance pins the page to that canvas and leaves the other at
 * its default. The browser still stores only its `light|dark` appearance
 * choice, so no theme name lives in this module.
 *
 * Value-only: string constants with no state. The element contract
 * (`#theme-toggle`, `.theme-glyph`) and the storage key are the agreement
 * between the server-rendered pages and this script.
 */

import type { Appearance } from "../../base/theme.ts";
import { defaultShippedTheme, paletteKey, shippedThemes, type ShippedTheme } from "../../host/themes.ts";
import { INPUT_MODALITY_JS } from "./modality.ts";

/** localStorage key for the browser's explicit light/dark choice, shared by both surfaces. */
export const WEB_THEME_STORAGE_KEY = "pi-web-theme";

/**
 * Where both routers serve {@link THEME_JS}. `docHead` emits the same path, so
 * the script tag and the route cannot drift apart.
 */
export const THEME_JS_PATH = "/theme.js";

/** One page's palette slots: the light and dark CSS palette keys, and an optional pinned appearance. */
export interface WebThemeSlots {
	/** The palette key painted for the light appearance. */
	readonly light: string;
	/** The palette key painted for the dark appearance. */
	readonly dark: string;
	/** Set for a single-theme Pi setting: the appearance the page opens on before any stored choice. */
	readonly pin?: "light" | "dark";
}

/** The shipped palette key a slot falls back to for `appearance`. */
function defaultKey(themes: readonly ShippedTheme[], appearance: Appearance): string {
	const theme = defaultShippedTheme(themes, appearance);
	return theme === undefined ? appearance : (paletteKey(theme, appearance) ?? appearance);
}

/**
 * Resolve a Pi `theme` setting into the light/dark palette slots a page paints.
 *
 * A `light/dark` pair maps each name to its palette for that slot when the shipped theme states
 * it; unknown names and names without that canvas fall back to the slot defaults. A single shipped
 * theme that states both canvases fills both slots with no pin, so the page follows the system
 * like a pair. One that states only its own appearance fills that slot, leaves the other at its
 * default, and pins the page to its appearance. Unset, `system`, and unknown names fall back to
 * both defaults with no pin. The optional `themes` list exists so a suite can prove a future
 * shipped theme resolves without a code table.
 */
export function webThemeSlots(
	setting: string | undefined,
	themes: readonly ShippedTheme[] = shippedThemes(),
): WebThemeSlots {
	const lightDefault = defaultKey(themes, "light");
	const darkDefault = defaultKey(themes, "dark");
	const value = typeof setting === "string" ? setting.trim() : "";
	if (value === "" || value === "system") return { light: lightDefault, dark: darkDefault };
	if (value.includes("/")) {
		const [lightName = "", darkName = ""] = value.split("/");
		const lightTheme = themes.find((theme) => theme.name === lightName && paletteKey(theme, "light") !== undefined);
		const darkTheme = themes.find((theme) => theme.name === darkName && paletteKey(theme, "dark") !== undefined);
		const light = lightTheme === undefined ? lightDefault : (paletteKey(lightTheme, "light") ?? lightDefault);
		const dark = darkTheme === undefined ? darkDefault : (paletteKey(darkTheme, "dark") ?? darkDefault);
		return { light, dark };
	}
	const single = themes.find((theme) => theme.name === value);
	if (single === undefined) return { light: lightDefault, dark: darkDefault };
	const lightPalette = paletteKey(single, "light");
	const darkPalette = paletteKey(single, "dark");
	const slots = { light: lightPalette ?? lightDefault, dark: darkPalette ?? darkDefault };
	return lightPalette !== undefined && darkPalette !== undefined ? slots : { ...slots, pin: single.appearance };
}

/** The default slots, resolved from the shipped files so this module spells no palette key. */
const DEFAULT_SLOTS: WebThemeSlots = webThemeSlots(undefined);

/**
 * The tab's two icons, pointed at one appearance.
 *
 * A `media` attribute is a query the browser parses, so the icon that does **not** win says
 * `not all` rather than nothing: an empty attribute means *apply*, which is the opposite. The two
 * ids are the markup's (`markIcon`), and a page that wrote neither — or wrote one — is left alone
 * rather than throwing on a head it cannot read.
 *
 * Splice this into a script, do not import it: it is one rule, and both scripts are served apart.
 */
const MARK_ICONS_JS =
	'function markIcons(t){var d=document.getElementById("tab-mark-dark"),l=document.getElementById("tab-mark-light");if(!d||!l)return;var L=document.documentElement.getAttribute("data-light-palette")||"light";var ink=t===L;d.media=ink?"not all":"";l.media=ink?"":"not all";try{var m=d.getAttribute("data-mark");if(!m)return;var s=getComputedStyle(document.documentElement);var a=s.getPropertyValue("--accent").trim();var b=s.getPropertyValue("--signature").trim();if(!a||!b)return;var h="data:image/svg+xml,"+encodeURIComponent(decodeURIComponent(m).replace("%TOP%",a).replace("%BOTTOM%",b));d.href=h;l.href=h;}catch(e){}}';

/**
 * A tiny head script that applies the session's palette slots before the body is painted.
 *
 * The slot keys are written onto `documentElement` (`data-light-palette`/`data-dark-palette`) so the
 * toggle script reads them without another request; `data-theme` holds the active palette key. A
 * stored `light|dark` choice picks the matching slot; otherwise a single-canvas theme's `pin` picks
 * its appearance and a page with both canvases follows the system preference. `markIcons` settles
 * the tab from whether the chosen palette key is the light slot's and recolours the tab mark from
 * the active palette's `--accent` and `--signature`, so a theme other than the default keeps its
 * own mark in the tab.
 */
export function themeScript(slots: WebThemeSlots = DEFAULT_SLOTS): string {
	const light = JSON.stringify(slots.light);
	const dark = JSON.stringify(slots.dark);
	const pin = slots.pin === undefined ? "null" : JSON.stringify(slots.pin);
	return `(function(){${MARK_ICONS_JS}${INPUT_MODALITY_JS}var L=${light},D=${dark},P=${pin};try{var r=document.documentElement;r.setAttribute("data-light-palette",L);r.setAttribute("data-dark-palette",D);var s=localStorage.getItem("${WEB_THEME_STORAGE_KEY}"),k;if(s==="light"||s==="dark"){k=s==="light"?L:D;}else if(P){k=P==="light"?L:D;}else{var m=window.matchMedia&&window.matchMedia("(prefers-color-scheme: light)").matches;k=m?L:D;}r.setAttribute("data-theme",k);markIcons(k);}catch(e){}})();`;
}

/** The static bootstrap the routers serve when no session theme is supplied (also the default slots). */
export const THEME_JS = themeScript();

/**
 * The toggle wiring both clients embed. It finds `#theme-toggle`, paints its
 * `.theme-glyph` (sun/moon), follows the system until the user makes a choice,
 * and remembers that choice under the shared key.
 *
 * The glyph, its label and the tab's icon are one paint ({@link MARK_ICONS_JS}): a reader who
 * toggles the page is looking at three answers to the same question, and two of them used to be
 * the operating system's.
 */
export const THEME_TOGGLE_JS = String.raw`(function () {
  ${MARK_ICONS_JS}
  var key = "${WEB_THEME_STORAGE_KEY}";
  var button = document.getElementById("theme-toggle");
  if (!button) return;

  function get() {
    try { return window.localStorage.getItem(key); } catch (error) { return null; }
  }
  function set(value) {
    try { window.localStorage.setItem(key, value); } catch (error) { /* private mode */ }
  }
  function system() {
    return window.matchMedia && window.matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark";
  }
  function stored() {
    var value = get();
    return value === "light" || value === "dark" ? value : null;
  }
  function lightPalette() {
    return document.documentElement.getAttribute("data-light-palette") || "light";
  }
  function darkPalette() {
    return document.documentElement.getAttribute("data-dark-palette") || "dark";
  }
  function paletteFor(appearance) {
    return appearance === "light" ? lightPalette() : darkPalette();
  }
  function appearanceOf(theme) {
    return theme === lightPalette() ? "light" : "dark";
  }
  function effective() {
    return document.documentElement.getAttribute("data-theme") || paletteFor(system());
  }
  function paintGlyph(theme) {
    var appearance = appearanceOf(theme);
    var glyph = button.querySelector(".theme-glyph");
    if (glyph) glyph.textContent = appearance === "light" ? "\u2600" : "\u263E";
    var label = appearance === "light" ? "Switch to dark theme" : "Switch to light theme";
    button.setAttribute("aria-label", label);
    button.title = label;
    markIcons(theme);
  }

  var current = effective();
  if (!document.documentElement.getAttribute("data-theme")) {
    document.documentElement.setAttribute("data-theme", current);
  }
  paintGlyph(current);
  button.addEventListener("click", function () {
    var next = appearanceOf(effective()) === "light" ? darkPalette() : lightPalette();
    document.documentElement.setAttribute("data-theme", next);
    set(appearanceOf(next));
    paintGlyph(next);
  });
  if (!stored() && window.matchMedia) {
    var query = window.matchMedia("(prefers-color-scheme: light)");
    var sync = function () {
      if (stored()) return;
      var next = paletteFor(system());
      document.documentElement.setAttribute("data-theme", next);
      paintGlyph(next);
    };
    if (query.addEventListener) query.addEventListener("change", sync);
    else if (query.addListener) query.addListener(sync);
  }
})();`;
