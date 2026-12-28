/**
 * The quick-open palette: a fuzzy path search over `/api/files`.
 *
 * Its browser body lives in `../browser/browse-palette.js`; the page's keymap opens it through
 * `window.bfPalette`, the same contract shape as `window.bfKeys`.
 */

import { browserSource } from "../browser-source.ts";

export const PALETTE_CLIENT_JS = browserSource("browse-palette.js");
