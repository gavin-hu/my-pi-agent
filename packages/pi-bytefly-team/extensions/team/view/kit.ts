/** The Team board's served kit routes: the shared page modules under `/kit/*` beside `/app.js`. */

import { kitRoutes } from "@gavin-hu/pi-bytefly/lib/surface/page/kit.ts";

export const BOARD_KIT_ROUTES: Readonly<Record<string, string>> = kitRoutes("/kit/");
