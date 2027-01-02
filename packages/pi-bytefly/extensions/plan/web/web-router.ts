/**
 * The request router for browser plan review.
 *
 * A request is validated (method, `Host`, origin, token, and — on a route that
 * reads a body — that the body is JSON), matched to a route in the table, and
 * answered with a plain {@link ServeResponse}, so every route can be tested
 * without a socket. The `/events` route is a marker: the node server in `web/server.ts` keeps
 * that response open as a Server-Sent Events stream.
 *
 * The token is a per-session secret carried in the page URL: it names the caller's
 * role, and the router refuses a write route to a viewer however the request was built.
 *
 * The routes live by role beside this module — `web-routes-owner.ts` — and each is a row
 * here: what it answers, who may call it, and whether it reads a body. What a route may
 * *not* do is compose its own guards, because that is the thing a new route gets wrong: it
 * declares its access and {@link routeRefusal} decides once, in the one order the contract
 * has.
 */

import {
	envelopeRefusal,
	eventHeaders,
	jsonError,
	jsonResponse,
	LOOPBACK_HOSTS,
	pageHeaders,
	cssResponse,
	parseRequestUrl,
	postOnly,
	requireJsonBody,
	scriptResponse,
	type ServeResponse,
} from "@gavin-hu/pi-bytefly/lib/surface/http/index.ts";
import { PAGE_CSS_PATH } from "@gavin-hu/pi-bytefly/lib/surface/page/paths.ts";
import { themeScriptFor } from "@gavin-hu/pi-bytefly/lib/surface/page/theme.ts";
import { THEME_JS_PATH } from "@gavin-hu/pi-bytefly/lib/surface/page/paths.ts";
import { coerceNotes } from "@gavin-hu/pi-bytefly/lib/record/plans/ledger.ts";
import { readNote } from "../doc/notes.ts";
import type { ReviewCaller, ReviewRole } from "../types.ts";
import { REVIEW_CLIENT_JS, REVIEW_MODULE_FILES } from "./web-client.ts";
import { renderReviewPage } from "./web-page.ts";
import { REVIEW_CSS } from "./styles.ts";
import type { Drafted, ReviewContext, ReviewRoute, Settled } from "./route.ts";
import { OWNER_ROUTES } from "./web-routes-owner.ts";

export type { Drafted, ReviewContext, ReviewRoute, RouteRequest, SaveResult, Settled } from "./route.ts";

/** The review script's own path, beside `THEME_JS_PATH` in the page's markup. */
export const CLIENT_JS_PATH = "/client.js";

/** The plan's own history: a read route beside the doors, on the page's token. */
export const REVISIONS_PATH = "/api/revisions";

/** Every route behind the token: the owner's. */
export const REVIEW_ROUTES: readonly ReviewRoute[] = [...OWNER_ROUTES];

/**
 * The shape a revision may have: the island's digest, and nothing that could be a body.
 *
 * The value is opaque — the store compares it as a string — so this only says "a short
 * token", which is what keeps a megabyte of text or a newline out of the comparison.
 */
const REVISION = /^[A-Za-z0-9_-]{1,64}$/;

/**
 * Parse the body and save it as the caller, or report the refusal to send instead.
 *
 * Three routes persist notes and differ only in what they do after the write; the
 * order — parse, refuse a malformed body, then save — is what keeps a bad request from
 * reaching the store, so it lives here once. A body must also name the revision it rendered:
 * a save with no page to check against cannot be anchored, so it is refused rather than
 * written into whatever the file holds now.
 */
async function settleNotes(ctx: ReviewContext, body: string, direction = false): Promise<Settled> {
	let parsed: unknown;
	try {
		parsed = JSON.parse(body);
	} catch {
		return { response: jsonError(400, "The request body must be JSON.") };
	}
	const record = parsed as { notes?: unknown; rev?: unknown; refinement?: unknown } | null;
	const notes = coerceNotes(record?.notes);
	if (!notes) return { response: jsonError(400, "The notes are malformed.") };
	const rev = typeof record?.rev === "string" && REVISION.test(record.rev) ? record.rev : undefined;
	if (rev === undefined) {
		return { response: jsonError(400, "The page did not say which revision it rendered; reload it and review again.") };
	}
	// A direction rides the same body, and the parser is the only place a body is read: a blank or
	// non-string one is refused here, before the write, rather than reaching the route as an empty refine.
	const refinement = typeof record?.refinement === "string" ? record.refinement.trim() : undefined;
	if (direction && (refinement === undefined || refinement === "")) {
		return { response: jsonError(400, "A refine needs the direction to take; it came empty.") };
	}
	const result = await ctx.save(notes, rev);
	if (!result.ok) return { response: jsonError(result.status, result.message) };
	return { notes, result, ...(refinement === undefined || refinement === "" ? {} : { refinement }) };
}

/**
 * The body as the one draft note it carries, stored without settling anything.
 *
 * One note per request rather than a list: a draft is written as it is made, and the later instant
 * wins at one place (`withDraftNote`), so a replayed request is harmless by construction.
 */
async function draftNote(ctx: ReviewContext, body: string): Promise<Drafted> {
	let parsed: unknown;
	try {
		parsed = JSON.parse(body);
	} catch {
		return { response: jsonError(400, "The request body must be JSON.") };
	}
	const record = parsed as { note?: unknown } | null;
	const read = readNote(record?.note, "wire");
	if ("why" in read) return { response: jsonError(400, `The draft ${read.why}.`) };
	const stored = await ctx.draft(read.note);
	if (!stored.ok) return { response: jsonError(stored.status, stored.message) };
	return { rev: stored.rev };
}

/** The 403 for a route the caller's role may not use, or nothing when it may. */
function roleOnly(caller: ReviewCaller, access: ReviewRole, message: string): ServeResponse | undefined {
	return caller.role === access ? undefined : jsonError(403, message);
}

/**
 * The refusal for a route, or nothing when the request may run it: method, then body type,
 * then role.
 *
 * The order is the whole contract: a form-encoded GET is refused as a method before its body
 * is ever read, a body that is not JSON never reaches the parser, and a viewer is refused as
 * a role before the review's own files are touched.
 */
function routeRefusal(
	route: ReviewRoute,
	method: string,
	contentType: string | string[] | undefined,
	caller: ReviewCaller,
): ServeResponse | undefined {
	return (
		postOnly(method, route.phrase) ??
		(route.body === "json" ? requireJsonBody(contentType) : undefined) ??
		roleOnly(caller, route.access, route.refusal)
	);
}

/**
 * Handle one request. `method`, `rawUrl`, and `headers` are the raw HTTP
 * values; `body` is the request body for a POST.
 */
export async function handleReviewRequest(
	ctx: ReviewContext,
	method: string,
	rawUrl: string,
	headers: Record<string, string | string[] | undefined> = {},
	body = "",
): Promise<ServeResponse> {
	const envelope = envelopeRefusal({ method, headers, hosts: LOOPBACK_HOSTS });
	if (envelope) return envelope;

	const parsed = parseRequestUrl(rawUrl);
	if (!parsed) return jsonError(400, "Malformed request URL.");
	const { pathname, search } = parsed;

	if (pathname === THEME_JS_PATH) return scriptResponse(themeScriptFor(ctx.theme));
	if (pathname === CLIENT_JS_PATH) return scriptResponse(REVIEW_CLIENT_JS);
	if (pathname === PAGE_CSS_PATH) return cssResponse(REVIEW_CSS);
	// The page's kit, answered beside its script and before the token guard for the same reason:
	// a browser fetching an `import` carries no credential, and a module that 403s leaves the page
	// inert with one console line and no markup changes to show for it.
	const kit = REVIEW_MODULE_FILES[pathname];
	if (kit !== undefined) return scriptResponse(kit);

	const token = search.get("token") ?? "";
	const caller = ctx.caller(token);
	if (caller === undefined) return jsonError(403, "Invalid or missing token.");

	// The page and its stream are the same for either role: the island is built for the
	// caller's role — and for its own token, which is the only credential the page echoes back.
	if (pathname === "/" || pathname === "/index.html") {
		const island = await ctx.page(caller, token);
		if (island === undefined) return jsonError(500, "The page could not be built.");
		return { status: 200, headers: pageHeaders(), body: renderReviewPage(island) };
	}
	if (pathname === "/events") return { status: 200, headers: eventHeaders(), stream: true };

	// The plan's history is a read, so it is a GET beside the page rather than a door: the chain, and
	// one revision's text when the page names one. A viewer may read it — comparing is reading.
	if (pathname === REVISIONS_PATH) {
		if (method !== "GET" && method !== "HEAD") return jsonError(405, `Use GET to read ${REVISIONS_PATH}.`);
		// `against` asks for the island that comparison draws — the page's own marks, not a second diff.
		// It names the revision by itself: a comparison needs no separate `id` beside it.
		const against = search.get("against");
		if (against !== null) {
			const island = await ctx.page(caller, token, against);
			return island === undefined
				? jsonError(404, "No such revision.")
				: jsonResponse(200, { id: against, page: island });
		}
		const id = search.get("id");
		if (id === null) return jsonResponse(200, await ctx.revisions());
		const one = await ctx.revision(id);
		return one === undefined ? jsonError(404, "No such revision.") : jsonResponse(200, one);
	}

	const route = REVIEW_ROUTES.find((candidate) => candidate.path === pathname);
	if (!route) return jsonError(404, "That page does not exist.");
	const refusal = routeRefusal(route, method, headers["content-type"], caller);
	if (refusal) return refusal;
	return route.run({
		ctx,
		caller,
		body,
		settle: (direction) => settleNotes(ctx, body, direction),
		draft: () => draftNote(ctx, body),
	});
}
