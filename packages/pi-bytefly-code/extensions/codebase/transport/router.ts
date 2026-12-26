/**
 * The one request handler the codebase page mounts.
 *
 * Two drawings, one prefix: a request is judged once — the envelope, fail-closed — answered by the
 * page itself where the fact is the page's (`/theme.js`, the one stream), and handed to the view
 * whose namespace it names. The diff answers under `review` and its four write routes; everything
 * else is the tree, including the root, which is why the tree's router is the fallback rather than
 * a branch of equal rank.
 *
 * The diff's router is asked with its namespace stripped, so its table stays written against `/`
 * and `/new` exactly as it was when the diff had a prefix of its own: the address moved, the table
 * did not.
 */

import {
	envelopeRefusal,
	jsonError,
	LOOPBACK_HOSTS,
	type LoopbackHandler,
	type LoopbackReply,
	type LoopbackRequest,
	parseRequestUrl,
	scriptResponse,
	type ServeResponse,
} from "@gavin-hu/pi-bytefly/lib/surface/http/index.ts";
import { THEME_JS, THEME_JS_PATH, THEME_TOGGLE_JS } from "@gavin-hu/pi-bytefly/lib/surface/page/theme.ts";
import { CODEBASE, LANDING_PATH, REVIEW, switchHref, THEME_TOGGLE_PATH, VIEWS } from "../shell/views.ts";
import { landingScript } from "../view/browse/client.ts";
import { CODEBASE_KIT_ROUTES } from "../view/kit.ts";
import { kitModuleSource } from "@gavin-hu/pi-bytefly/lib/surface/page/kit.ts";

/** Where the page's one stream hangs: both views follow it, and a subscriber's key says which. */
export const EVENTS_PATH = "/events";

/** The diff's write routes: named here because their namespace is the page's, not the view's. */
const REVIEW_WRITES: readonly string[] = ["/api/comment", "/api/drop", "/api/reviewed", "/api/send"];

/** The tree's request router, with the mount's prefix already stripped by `serve`. */
export type BrowseRoute = (
	method: string,
	url: string,
	headers: Record<string, string | string[] | undefined>,
) => Promise<ServeResponse>;

/** What the page's handler needs of it. */
export interface PageRoutingDeps {
	/** The tree: the fallback, and the owner of the root. */
	browse: BrowseRoute;
	/** The diff, asked with `review` stripped from the path. */
	review: LoopbackHandler;
	/** The page's one stream, or the reason it has none. */
	events: (request: LoopbackRequest) => LoopbackReply;
}

/** Whether a path belongs to the diff's namespace, its script, or its writes rather than the tree's. */
function ownsReview(pathname: string): boolean {
	const namespace = `/${REVIEW.path}`;
	if (pathname === namespace || pathname.startsWith(`${namespace}/`)) return true;
	if (pathname === REVIEW.client) return true;
	return REVIEW_WRITES.some((route) => pathname === route);
}

/**
 * The path a view router is asked with: its namespace stripped, `/` when that was all of it, and
 * untouched when the path was never inside the namespace — the client script and the four writes
 * sit at paths the diff's table expects them at.
 */
function withoutNamespace(pathname: string, query: string): string {
	const namespace = `/${REVIEW.path}`;
	if (pathname !== namespace && !pathname.startsWith(`${namespace}/`)) return `${pathname}${query}`;
	const rest = pathname.slice(namespace.length);
	return `${rest === "" ? "/" : rest}${query}`;
}

/**
 * Build the page's handler.
 *
 * The envelope runs once, here, for both drawings and for the stream: a request with no `Host` is
 * refused rather than routed. That is the one thing this page is stricter about than the tree's own
 * prefix was — the tree was lenient because its router is driven bare from suites, and the page is
 * driven by a socket.
 */
export function createPageHandler(deps: PageRoutingDeps): LoopbackHandler {
	return async (request: LoopbackRequest): Promise<LoopbackReply> => {
		const method = request.method.toUpperCase();
		const refused = envelopeRefusal({ method, headers: request.headers, hosts: LOOPBACK_HOSTS });
		if (refused) return { result: refused };
		const parsed = parseRequestUrl(request.url);
		if (parsed === undefined) return { result: jsonError(400, "Malformed request URL.") };
		const { pathname, search } = parsed;
		if (pathname === THEME_JS_PATH) return { result: scriptResponse(THEME_JS) };
		if (pathname === THEME_TOGGLE_PATH) return { result: scriptResponse(THEME_TOGGLE_JS) };
		const kit = kitModuleSource(CODEBASE_KIT_ROUTES, pathname);
		if (kit !== undefined) {
			if (method !== "GET" && method !== "HEAD") {
				const refusedKit = jsonError(405, "Only GET and HEAD are served.");
				return { result: { ...refusedKit, headers: { ...refusedKit.headers, Allow: "GET, HEAD" } } };
			}
			return { result: scriptResponse(kit) };
		}
		// The landing decision is the page's, like the theme: `script-src 'self'` refuses an inline tag,
		// so the frame points at this file and the browser blocks on it before the document is painted.
		if (pathname === LANDING_PATH) {
			const hrefs = Object.fromEntries(VIEWS.map((view) => [view.id, switchHref(view)]));
			return { result: scriptResponse(landingScript(hrefs, CODEBASE.prefix)) };
		}
		if (pathname === EVENTS_PATH) return deps.events(request);
		if (ownsReview(pathname)) {
			const query = search.toString();
			return deps.review({ ...request, url: withoutNamespace(pathname, query === "" ? "" : `?${query}`) });
		}
		return { result: await deps.browse(method, request.url, request.headers) };
	};
}
