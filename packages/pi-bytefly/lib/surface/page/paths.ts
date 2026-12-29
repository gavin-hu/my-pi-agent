/**
 * The routes the page kit's markup and the served routers agree on.
 *
 * Kept as a leaf without look or host imports so a router checking one path does not evaluate the
 * page assembly or theme files.
 */

/** Where a page's one stylesheet answers inside its mount. */
export const PAGE_CSS_PATH = "/app.css";

/** Where both routers serve the theme bootstrap script; `docHead` emits the same path. */
export const THEME_JS_PATH = "/theme.js";
