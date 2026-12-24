/**
 * The browser theme runtime shared by the Bytefly web surfaces: the storage
 * key, the pre-paint bootstrap, and the header toggle wiring.
 *
 * The palette slots come from the shipped theme files (`host/themes.ts`): a Pi
 * `theme` setting names a single theme or a `light/dark` pair, and the slots
 * keep the palette keys of the default light and dark canvases. The browser
 * still stores only its `light|dark` appearance choice; the selected dark slot
 * may be any dark-appearance shipped theme (`bytefly-warm`, a future
 * `bytefly-cool`, …), so no theme name lives in this module.
 *
 * Value-only: string constants with no state. The element contract
 * (`#theme-toggle`, `.theme-glyph`) and the storage key are the agreement
 * between the server-rendered pages and this script.
 */

import type { Appearance } from "../../base/theme.ts";
import { defaultShippedTheme, shippedThemes, type ShippedTheme } from "../../host/themes.ts";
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

const DEFAULT_SLOTS: WebThemeSlots = { light: "light", dark: "dark" };

/** The shipped theme key a slot falls back to for `appearance`. */
function defaultKey(themes: readonly ShippedTheme[], appearance: Appearance): string {
	return defaultShippedTheme(themes, appearance)?.key ?? appearance;
}

/**
 * Resolve a Pi `theme` setting into the light/dark palette slots a page paints.
 *
 * A `light/dark` pair maps by each name's shipped theme when its appearance matches the slot;
 * unknown names fall back to the slot defaults. A single shipped theme fills its appearance slot,
 * leaves the other at its default, and pins the page to that appearance. Unset, `system`, and
 * unknown names fall back to both defaults with no pin. The optional `themes` list exists so a
 * suite can prove a future shipped theme resolves without a code table.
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
		const light = themes.find((theme) => theme.name === lightName && theme.appearance === "light")?.key ?? lightDefault;
		const dark = themes.find((theme) => theme.name === darkName && theme.appearance === "dark")?.key ?? darkDefault;
		return { light, dark };
	}
	const single = themes.find((theme) => theme.name === value);
	if (single === undefined) return { light: lightDefault, dark: darkDefault };
	if (single.appearance === "light") return { light: single.key, dark: darkDefault, pin: "light" };
	return { light: lightDefault, dark: single.key, pin: "dark" };
}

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
	'function markIcons(t){var d=document.getElementById("tab-mark-dark"),l=document.getElementById("tab-mark-light");if(!d||!l)return;var ink=t==="light";d.media=ink?"not all":"";l.media=ink?"":"not all";}';

/**
 * A tiny head script that applies the session's palette slots before the body is painted.
 *
 * The slot keys are written onto `documentElement` (`data-light-palette`/`data-dark-palette`) so the
 * toggle script reads them without another request; `data-theme` holds the active palette key. A
 * stored `light|dark` choice picks the matching slot; otherwise a single-theme `pin` picks its
 * appearance and a default page follows the system preference. `markIcons` settles the tab from the
 * chosen palette key.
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
