/**
 * The browser theme runtime shared by the Bytefly web surfaces: the storage
 * key, the pre-paint bootstrap, and the header toggle wiring.
 *
 * Value-only: string constants with no state. The element contract
 * (`#theme-toggle`, `.theme-glyph`) and the storage key are the agreement
 * between the server-rendered pages and this script.
 */

import { INPUT_MODALITY_JS } from "./modality.ts";

/** localStorage key for the browser's explicit light/dark choice, shared by both surfaces. */
export const WEB_THEME_STORAGE_KEY = "pi-web-theme";

/**
 * Where both routers serve {@link THEME_JS}. `docHead` emits the same path, so
 * the script tag and the route cannot drift apart.
 */
export const THEME_JS_PATH = "/theme.js";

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
 * A tiny head script that applies the saved theme before the body is painted,
 * so an explicit choice does not flash the system theme on load. Served at
 * {@link THEME_JS_PATH} and shared by both pages.
 *
 * A saved choice also settles the tab: the markup answers the *system* (`markIcon`), and a stored
 * choice is a different fact, so both directions are written — a page stored dark on a light system
 * would otherwise leave both icons applying and the last one winning.
 */
export const THEME_JS = `(function(){${MARK_ICONS_JS}${INPUT_MODALITY_JS}try{var t=localStorage.getItem("${WEB_THEME_STORAGE_KEY}");if(t==="light"||t==="dark"){document.documentElement.setAttribute("data-theme",t);markIcons(t);}}catch(e){}})();`;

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
  function effective() {
    return document.documentElement.getAttribute("data-theme") || system();
  }
  function paintGlyph(theme) {
    var glyph = button.querySelector(".theme-glyph");
    if (glyph) glyph.textContent = theme === "light" ? "\u2600" : "\u263E";
    var label = theme === "light" ? "Switch to dark theme" : "Switch to light theme";
    button.setAttribute("aria-label", label);
    button.title = label;
    markIcons(theme);
  }

  var explicit = stored();
  paintGlyph(explicit || effective());
  button.addEventListener("click", function () {
    var next = effective() === "light" ? "dark" : "light";
    document.documentElement.setAttribute("data-theme", next);
    set(next);
    paintGlyph(next);
  });
  if (!explicit && window.matchMedia) {
    var query = window.matchMedia("(prefers-color-scheme: light)");
    var sync = function () { if (!stored()) paintGlyph(system()); };
    if (query.addEventListener) query.addEventListener("change", sync);
    else if (query.addListener) query.addListener(sync);
  }
})();`;
