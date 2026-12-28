/**
 * The quick-open palette: a fuzzy path search over `/api/files`.
 *
 * Its browser body lives in `../browser/browse-palette.js`; the page's keymap opens it through
 * `window.bfPalette`, the same contract shape as `window.bfKeys`.
 */

import { browserSource } from "../browser-source.ts";

/** The quick-open palette fragment, read on demand. */
export function paletteClientJs(): string {
	return browserSource("browse-palette.js");
}
