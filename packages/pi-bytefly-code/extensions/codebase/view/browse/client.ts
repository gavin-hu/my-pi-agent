/**
 * The first-party browser script, served as `/browse.js`.
 *
 * It is intentionally tiny and dependency-free: it only progressively enhances what the server
 * already rendered. The sidebar (its fold control, the lazy tree, the keyboard) is `tree.ts`, the
 * quick-open palette is `palette.ts`, and the live status block is `live-client.ts`; all are
 * fragments of this same IIFE, filled from `../browser/` below. What stays here is the shell:
 * sorting, wrapping, copying, the reading progress, and the page's keymap. Navigation works
 * without any of it.
 */

import { keysDialogScript } from "@gavin-hu/pi-bytefly/lib/surface/page/dialog.ts";
import { THEME_TOGGLE_JS } from "@gavin-hu/pi-bytefly/lib/surface/page/theme.ts";
import { keysClientJs } from "../../shell/keys.ts";
import { REVIEW, switchHref, VIEW_STORE_KEY } from "../../shell/views.ts";
import { browserSource, fillSource } from "../browser-source.ts";
import { LIVE_CLIENT_JS } from "./live-client.ts";
import { PALETTE_CLIENT_JS } from "./palette.ts";
import { TREE_CLIENT_JS } from "./tree.ts";

const VIEW_STORE = JSON.stringify(VIEW_STORE_KEY);

const browseSource = fillSource(browserSource("browse.js"), [
	["__TREE__", TREE_CLIENT_JS],
	["__VIEW_STORE__", VIEW_STORE],
	["__THEME_TOGGLE__", THEME_TOGGLE_JS],
	["__KEYS_DIALOG__", keysDialogScript("keys-open")],
	["__KEYS_CLIENT__", keysClientJs("browse")],
	["__PALETTE__", PALETTE_CLIENT_JS],
	["__REVIEW_HREF__", JSON.stringify(switchHref(REVIEW))],
	["__LIVE__", LIVE_CLIENT_JS],
]);

/** The module the page serves. */
export const CLIENT_JS = browseSource;

/**
 * Where the landing decision lives, and why it is a file rather than a tag.
 *
 * Every served page carries `script-src 'self'`, so an inline script never runs: the frame cannot
 * decide a view with a `<script>` it wrote itself, however early it puts it. A same-origin file may
 * be loaded without `defer`, which blocks the parser at that point — before the document is painted,
 * which is the whole requirement.
 */
export const LANDING_JS = fillSource(browserSource("browse-landing.js"), [["__VIEW_STORE__", VIEW_STORE]]);

/** The landing script with this page's two facts written into it. */
export function landingScript(hrefs: Readonly<Record<string, string>>, landing: string): string {
	return fillSource(LANDING_JS, [
		["__HREFS__", JSON.stringify(hrefs)],
		["__LANDING__", JSON.stringify(landing)],
	]);
}
