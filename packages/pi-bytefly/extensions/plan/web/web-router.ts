/**
 * The request router for browser plan review.
 *
 * A request is validated (method, `Host`, origin, token, and — on a route that
 * reads a body — that the body is JSON), matched to a route in the table, and
 * answered with a plain {@link ServeResponse}, so every route can be tested
 * without a socket. The `/events` route is a marker: the node server in `web.ts` keeps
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
import { PAGE_CSS_PATH } from "@gavin-hu/pi-bytefly/lib/surface/page/atoms.ts";
import { THEME_JS, THEME_JS_PATH } from "@gavin-hu/pi-bytefly/lib/surface/page/theme.ts";
import { coerceNotes, type PlanNote } from "@gavin-hu/pi-bytefly/lib/record/plans/ledger.ts";
import { readNote } from "../doc/notes.ts";
import type { ReviewCaller, ReviewRole } from "../types.ts";
import { REVIEW_CLIENT_JS, REVIEW_MODULE_FILES } from "./web-client.ts";
import { renderReviewPage, type ReviewPageData } from "./web-page.ts";
import { REVIEW_CSS } from "./styles.ts";
import type { RevisionChain, RevisionText } from "./history/revisions.ts";
import { OWNER_ROUTES } from "./web-routes-owner.ts";

/** The review script's own path, beside `THEME_JS_PATH` in the page's markup. */
export const CLIENT_JS_PATH = "/client.js";

/** The plan's own history: a read route beside the doors, on the page's token. */
export const REVISIONS_PATH = "/api/revisions";

/**
 * What a save callback reports back: the revision the notes were filed into.
 *
 * The revision is the answer, not a courtesy: a page states `Filed into rev 9f8e`, and an id a reader
 * can compare with the header's is what makes "did my note land" a fact rather than a feeling.
 */
export type SaveResult = { ok: true; rev: string } | { ok: false; status: number; message: string };

/** Everything the router needs from the running session. */
export interface ReviewContext {
	/** The caller a token names, or undefined when it is not one of this session's. */
	caller: (token: string) => ReviewCaller | undefined;
	/**
	 * Whether the browser may approve the plan (only the `plan` tool's `present` flow).
	 *
	 * A function rather than a boolean because a page outlives its round: `revive()` re-points what a
	 * later round may do, and the island is built from that live answer — a copy taken when the mount
	 * started could offer an Approve that this same route then refuses with 403.
	 */
	canApprove: () => boolean;
	/**
	 * Build the page data for the caller and the token its request carried, so the page
	 * echoes its own credential rather than the owner's (recomputed per request).
	 *
	 * `against` names a revision the page wants to compare with; `undefined` is a revision the store no
	 * longer holds, which the route answers as a 404 rather than as a page.
	 */
	page: (caller: ReviewCaller, token: string, against?: string) => Promise<ReviewPageData | undefined>;
	/**
	 * Make these notes the plan's, as the caller, into the revision the request named.
	 *
	 * The revision is the page's own (`ReviewPageData.rev`): a save that does not match it is
	 * a page whose plan moved, and the store answers `409` from inside its write turn. One save,
	 * one guard, one byte cap — the page sends one list and the plan carries it.
	 */
	save: (notes: readonly PlanNote[], rev: string) => Promise<SaveResult>;
	/**
	 * Store one draft note: the plan's notes list edited, with no round settled.
	 *
	 * A draft is written the moment the reader makes it rather than when it is sent, so the other
	 * surface sees it and a reload restores it — and it takes the same revision guard the save takes,
	 * because it edits the same list.
	 */
	draft: (note: PlanNote) => Promise<SaveResult>;
	/**
	 * The owner's answer, once its response is on the wire.
	 *
	 * The page's doors — save, approve, refine, exit — are one question answered one way, so the
	 * session is resolved on the answer rather than on the route that carried it: three callbacks made
	 * the page a second decision beside the review's, and a route could answer without the answer.
	 *
	 * `refinement` travels with the `refined` answer only: it is the direction the reader typed in the
	 * page's dialog, which is the round's own words rather than a note about one.
	 */
	onAnswer: (answer: "saved" | "approved" | "refined" | "exit", notes: PlanNote[], refinement?: string) => void;
	/** The plan's revisions, newest first, or the reason there are none to compare. */
	revisions: () => Promise<RevisionChain>;
	/** One revision's text, ledger stripped, when the page asks to compare against it. */
	revision: (id: string) => Promise<RevisionText | undefined>;
}

/** The notes a body held, the write's own report, and any direction beside them. */
export type Settled =
	| { response: ServeResponse }
	| { notes: PlanNote[]; result: Extract<SaveResult, { ok: true }>; refinement?: string };

/** One stored draft: the revision it landed in, or the refusal to send instead. */
export type Drafted = { response: ServeResponse } | { rev: string };

/** One request a route may act on, after the dispatcher's guards and body read. */
export interface RouteRequest {
	/** The running session the review belongs to. */
	ctx: ReviewContext;
	/** The role the token gave the caller. */
	caller: ReviewCaller;
	/** The raw body, for a route that reads one. */
	body: string;
	/**
	 * Parse the body as the notes it carries and save them as the caller, or report the refusal.
	 *
	 * A route must not read a body itself: the order — parse, refuse a malformed one, then
	 * save — is what keeps a bad request from reaching the store, so it is the dispatcher's
	 * one settle, reachable from the routes on both sides of the role split.
	 *
	 * `direction` says the route settles with words of its own: a body that carries none is refused
	 * before the write, so a refine that cannot name its direction leaves the plan untouched.
	 */
	settle: (direction?: boolean) => Promise<Settled>;
	/**
	 * Parse the body as the one draft note it carries and store it, or report the refusal.
	 *
	 * The sibling of `settle`, and separate from it on purpose: a draft writes the plan's notes and
	 * settles nothing, so a route cannot reach the store's list without also ending a round.
	 */
	draft: () => Promise<Drafted>;
}

/** One route the review serves behind its token. */
export interface ReviewRoute {
	/** The exact path this route answers. */
	path: string;
	/** The verb, as a 405 phrases it: `Use POST to <phrase>.` */
	phrase: string;
	/** The role that may call it. An owner's route answers on this machine alone. */
	access: ReviewRole;
	/** What a caller of another role is told. */
	refusal: string;
	/** Whether the route reads a JSON body, so anything else is a 415. */
	body: "json" | "none";
	/** What happens once the guards have passed. */
	run(request: RouteRequest): Promise<ServeResponse>;
}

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

	if (pathname === THEME_JS_PATH) return scriptResponse(THEME_JS);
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
		const id = search.get("id");
		if (id === null) return jsonResponse(200, await ctx.revisions());
		// `against` asks for the island that comparison draws — the page's own marks, not a second diff.
		if (search.get("against") !== null) {
			const against = search.get("against") ?? "";
			const island = await ctx.page(caller, token, against);
			return island === undefined
				? jsonError(404, "No such revision.")
				: jsonResponse(200, { id: against, page: island });
		}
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
