/**
 * The codebase page's served kit: the shared page kit plus the two shell helpers Browse and Review
 * both import, and the two word rules they read.
 */

import { PAGE_KIT_MODULES, kitRoutes } from "@gavin-hu/pi-bytefly/lib/surface/page/kit.ts";
import { moduleSource } from "@gavin-hu/pi-bytefly/lib/base/page-source.ts";
import { PATH_REF_MODULE_JS, PLURAL_MODULE_JS } from "@gavin-hu/pi-bytefly/lib/base/text.ts";
import { keyAction } from "../shell/keys.ts";
import { SIDE_FOLD_MODULE_JS } from "../shell/side.ts";
import { fileState, railNoteText, splitPath, stateWord } from "./review/labels.ts";
import { CODE_WRAP_MODULE_JS } from "./wrap.ts";

/** The review page's label rules as one served module, so page and client share one source. */
const REVIEW_LABELS_MODULE_JS = [stateWord, splitPath, fileState, railNoteText].map(moduleSource).join("\n\n");

/** The module sources served at `/kit/*` beside `/browse.js` and `/review.js`. */
export const CODEBASE_KIT_MODULES: Readonly<Record<string, string>> = {
	...PAGE_KIT_MODULES,
	"code.js": CODE_WRAP_MODULE_JS,
	"side.js": SIDE_FOLD_MODULE_JS,
	"text.js": [PLURAL_MODULE_JS, PATH_REF_MODULE_JS].join("\n\n"),
	"labels.js": REVIEW_LABELS_MODULE_JS,
	"keys.js": moduleSource(keyAction),
};

/** The kit routes the codebase handler answers once its mount prefix has been stripped. */
export const CODEBASE_KIT_ROUTES: Readonly<Record<string, string>> = kitRoutes("/kit/", CODEBASE_KIT_MODULES);
