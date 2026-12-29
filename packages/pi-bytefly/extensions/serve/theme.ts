/**
 * The session's theme palette for served `/theme.js`.
 *
 * Every page router owns its `/theme.js` route, its method and `Host` guards, and its headers, and
 * serves the static default script. This wrapper runs that handler first and replaces only the body
 * of an already-accepted 200 `/theme.js` reply with the session's slot-aware script; refusals,
 * missing routes, and every other path pass through unchanged. `serve` reads Pi's live `theme`
 * setting for each request, so a theme switch is picked up on the next page load.
 */

import type { LoopbackHandler } from "@gavin-hu/pi-bytefly/lib/surface/http/mount.ts";
import { scriptResponse } from "@gavin-hu/pi-bytefly/lib/surface/http/response.ts";
import { themeScript, webThemeSlots } from "@gavin-hu/pi-bytefly/lib/surface/page/theme.ts";
import { THEME_JS_PATH } from "@gavin-hu/pi-bytefly/lib/surface/page/paths.ts";

/** Wrap `handler` so a successful `/theme.js` reply carries the session's palette slots. */
export function withThemeScript(handler: LoopbackHandler, theme: () => string | undefined): LoopbackHandler {
	return async (request) => {
		const reply = await handler(request);
		if (request.url.split("?")[0] !== THEME_JS_PATH) return reply;
		if (reply.result.status !== 200 || typeof reply.result.body !== "string") return reply;
		// Rebuild through the asset response so the validator follows the session's current body.
		const fresh = scriptResponse(themeScript(webThemeSlots(theme())));
		return {
			...reply,
			result: { ...reply.result, headers: { ...reply.result.headers, ...fresh.headers }, body: fresh.body },
		};
	};
}
