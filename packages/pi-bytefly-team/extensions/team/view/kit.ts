/** The Team board's served kit routes: the shared page modules plus its class table under `/kit/*`. */

import { kitRoutes, PAGE_KIT_MODULES } from "@gavin-hu/pi-bytefly/lib/surface/page/kit.ts";
import { namesScript } from "../page/names.ts";
import { BOARD_CLASS } from "./names.ts";

const BOARD_CLASSES_MODULE = namesScript(BOARD_CLASS).replace(/^var N = /, "export const N = ");

/** The page's kit sources: the shared modules and its own class table. */
export const BOARD_KIT_MODULES: Readonly<Record<string, string>> = {
	...PAGE_KIT_MODULES,
	"classes.js": BOARD_CLASSES_MODULE,
};

/** The kit routes the board handler answers before its token guard. */
export const BOARD_KIT_ROUTES: Readonly<Record<string, string>> = kitRoutes("/kit/", BOARD_KIT_MODULES);
