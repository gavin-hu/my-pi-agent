/**
 * The review page's client: one script, no build step, assembled from the browser template and
 * typed fragments.
 *
 * The template lives as `../browser/review.js` and imports the shared kit from `./kit/*.js`; the
 * page's own code is spliced into its one IIFE: the shared state helpers (`client-state.ts`), the
 * drafts and the comments (`client-drafts.ts`, `client-comments.ts`), the composer and send dialog
 * (`client-composer.ts`), the reveal and the place (`client-reveal.ts`, `client-place.ts`), the rail
 * filter and hunk jumps (`client-filter.ts`), the whole-file link (`client-viewfile.ts`), the wiring
 * and keys (`client-keys.ts`), and the stream (`client-live.ts`).
 * It is one closure and not a namespace because the fragments share state — `cursor`, `anchor`,
 * `currentFile`, `restoring`, `expectedScroll` — and a second copy of any of it is what a page split
 * across `window.*` objects always drifts into. The root builds one context holding that state and
 * the sibling calls bound to it, so no fragment owns a name another reads and the root has no
 * per-capability adapter to keep in step.
 *
 * The review arrives as the `#rv-data` island, so a comment is written into the document with
 * `textContent` and never as markup. Drafts are this tab's, one per line: an unsent composer's
 * text is kept in sessionStorage against its anchor and the diff it was typed on, so a reload
 * brings back every one whose line is still drawn, and a moved one says where it came from.
 * A write always carries the page's `rev`, never a record's — the server draws the line or not.
 */

import { dialogScript, keysDialogScript } from "@gavin-hu/pi-bytefly/lib/surface/page/dialog.ts";
import { THEME_TOGGLE_JS } from "@gavin-hu/pi-bytefly/lib/surface/page/theme.ts";
import { VIEW_STORE_KEY } from "../../shell/views.ts";
import { browserSource, fillSource } from "../browser-source.ts";
import { REVIEW_COMMENTS_JS } from "./client-comments.ts";
import { REVIEW_COMPOSER_JS } from "./client-composer.ts";
import { REVIEW_DRAFTS_JS } from "./client-drafts.ts";
import { REVIEW_FILTER_JS } from "./client-filter.ts";
import { BROWSE_HREF, REVIEW_KEY_ROWS, REVIEW_KEYS_CLIENT_JS } from "./client-keys.ts";
import { REVIEW_LIVE_JS } from "./client-live.ts";
import { REVIEW_PLACE_JS } from "./client-place.ts";
import { REVIEW_REVEAL_JS } from "./client-reveal.ts";
import { REVIEW_STATE_JS } from "./client-state.ts";
import { REVIEW_VIEWFILE_JS } from "./client-viewfile.ts";

const reviewSource = fillSource(browserSource("review.js"), [
	["__KEY_ROWS__", JSON.stringify(REVIEW_KEY_ROWS)],
	["__BROWSE_HREF__", JSON.stringify(BROWSE_HREF)],
	["__STATE__", REVIEW_STATE_JS],
	["__DRAFTS__", REVIEW_DRAFTS_JS],
	["__COMMENTS__", REVIEW_COMMENTS_JS],
	["__COMPOSER__", REVIEW_COMPOSER_JS],
	["__REVEAL__", REVIEW_REVEAL_JS],
	["__VIEWFILE__", REVIEW_VIEWFILE_JS],
	["__PLACE__", REVIEW_PLACE_JS],
	["__FILTER__", REVIEW_FILTER_JS],
	["__KEYS__", REVIEW_KEYS_CLIENT_JS],
	["__LIVE__", REVIEW_LIVE_JS],
	["__VIEW_STORE__", JSON.stringify(VIEW_STORE_KEY)],
	["__THEME_TOGGLE__", THEME_TOGGLE_JS],
	["__SEND_DIALOG__", dialogScript({ dialogId: "rv-send-dialog", closeId: "rv-send-close", globalName: "rvSend" })],
	["__KEYS_DIALOG__", keysDialogScript("keys-open")],
]);

/** The page's script, as the browser receives it. */
export const REVIEW_CLIENT_JS = reviewSource;
