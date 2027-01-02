/**
 * The review page's routes: the page, its script, and the four writes.
 *
 * The page's envelope has already run its method allowlist, `Host` rule and origin check; these
 * routes then enforce their own methods, a JSON body on every `/api/` route, the page's token
 * compared in constant time, and loopback as the last gate. `createReviewHandler` wraps the
 * routes with that envelope for a standalone mount. The page's own GET carries no token —
 * `/code/review/new` mints one — while every later read and every write names the token it was
 * handed.
 *
 * A GET renders, a POST applies one operation and answers the state it produced, so the client
 * has one shape to read and a refused write changes nothing.
 */

import { join } from "node:path";
import {
	envelopeRefusal,
	jsonError,
	jsonHeaders,
	jsonResponse,
	LOOPBACK_HOSTS,
	pageHeaders,
	parseRequestUrl,
	requireJsonBody,
	type ServeResponse,
	cssResponse,
	scriptResponse,
	tokenMatches,
} from "@gavin-hu/pi-bytefly/lib/surface/http/index.ts";
import type { LoopbackHandler, LoopbackRequest } from "@gavin-hu/pi-bytefly/lib/surface/http/mount.ts";
import { PAGE_CSS_PATH } from "@gavin-hu/pi-bytefly/lib/surface/page/paths.ts";
import { isInsideReal } from "@gavin-hu/pi-bytefly/lib/host/real-path.ts";
import type { DiffSide } from "../../diff/modes.ts";
import { REVIEW_SHEET } from "../../view/review/styles.ts";
import type { ReviewSnapshot } from "../../diff/read.ts";
import type { ReviewCurrent } from "./current.ts";
import { scopeRefusal, scopeWork } from "../../diff/scope-work.ts";
import {
	BAD_TOKEN,
	NO_PAGE,
	SNAPSHOT_MOVED,
	type ReviewComment,
	type ReviewPageState,
	type ReviewStore,
	type WriteOp,
} from "../../comment/store.ts";
import { type ReviewPreset, type ReviewScope, sameScope, scopeLabel, wireSide } from "../../diff/scope.ts";
import { reviewClientJs } from "../../view/review/client.ts";
import { renderReviewPage, renderReviewProblem, type ReviewNotice, type WholeBody } from "../../view/review/page.ts";
import { REVIEW } from "../../shell/views.ts";
import { resolveOpening } from "./opening.ts";

/** The page's script, beside the shared theme. */
export const CLIENT_JS_PATH = REVIEW.client;

/**
 * The page's current fingerprint, as a read.
 *
 * A tab asks when the reviewer presses comment, so a moved tree is discovered before the typing
 * rather than by the refused save after it. It answers the one value `store.write` compares and
 * nothing else — no files, no lines — and it sits outside `/api/`, whose POST-only 405 is the
 * write door's own contract rather than something a read gets to widen.
 */
export const REV_PATH = "/rev";

/** The page's refusal when a scope names no review to show. */
const NO_REVIEW = "that review is not open on this session — run /review";

/** What the handler needs of the session it serves. */
export interface ReviewHandlerDeps {
	store: ReviewStore;
	/** The session's root, reader and page, read per request. */
	current: ReviewCurrent;
	/** The view's base inside the page, `/code/review` — not a mount of its own. */
	base: string;
	/** The page's mount base, `/code`: where the document's theme, landing and client scripts live. */
	pageBase: string;
	/** Called after a send has marked comments sent, so the session can be told. */
	onSent?: (sent: ReadonlyArray<ReviewComment>, id: string) => void;
	/**
	 * News for every open tab, after the write that produced it: the review as the writer left
	 * it, or the fact that the tree moved under all of them.
	 */
	notify?: {
		review: (review: ReturnType<typeof reviewView>) => void;
		moved: () => void;
		/** The review a scope change replaced is over: end the tabs still following its token. */
		retire?: (token: string) => void;
	};
}

/** The state a write answers: the review, narrowed to what the page reads. */
function reviewView(review: { id: string; comments: unknown; reviewed: unknown; sentAt?: number }) {
	return { id: review.id, comments: review.comments, reviewed: review.reviewed, sentAt: review.sentAt };
}

/** One POST's body, or the refusal it owes. */
interface WriteBody {
	token?: unknown;
	rev?: unknown;
	comment?: unknown;
	id?: unknown;
	rel?: unknown;
	reviewed?: unknown;
}

/** The operation a route's body names. */
function opOf(pathname: string, body: WriteBody): WriteOp | { message: string } {
	if (pathname === "/api/comment") {
		const comment = body.comment as Record<string, unknown> | undefined;
		if (comment === undefined || typeof comment !== "object") return { message: "the body names no comment" };
		return {
			kind: "comment",
			rel: typeof comment.rel === "string" ? comment.rel : "",
			line: typeof comment.line === "number" ? comment.line : 0,
			side: comment.side === "old" ? "old" : "new",
			...(typeof comment.endLine === "number" ? { endLine: comment.endLine } : {}),
			...(typeof comment.parent === "string" && comment.parent !== "" ? { parent: comment.parent } : {}),
			...(typeof comment.quote === "string" ? { quote: comment.quote } : {}),
			body: typeof comment.body === "string" ? comment.body : "",
		};
	}
	if (pathname === "/api/drop") return { kind: "drop", id: typeof body.id === "string" ? body.id : "" };
	if (pathname === "/api/reviewed") {
		return {
			kind: "reviewed",
			rel: typeof body.rel === "string" ? body.rel : "",
			reviewed: body.reviewed === true,
		};
	}
	return { kind: "send" };
}

/** The four routes a write may take: the one list both this router and the page's ownership check read. */
export const REVIEW_WRITE_PATHS: readonly string[] = ["/api/comment", "/api/drop", "/api/reviewed", "/api/send"];

/** The four routes a write may take, as the write route's lookup set. */
const WRITE_ROUTES: ReadonlySet<string> = new Set(REVIEW_WRITE_PATHS);

/**
 * Whether the snapshot draws a line on the side a comment names.
 *
 * The snapshot a write already reads is the only place that knows which lines the page put in
 * front of the reviewer, so this is where an anchor that names no row is refused: the store
 * keeps the shape of a comment, not the diff it was written against.
 */
export function anchorDrawn(files: ReviewSnapshot["files"], rel: string, side: "new" | "old", line: number): boolean {
	const file = files.find((entry) => entry.rel === rel);
	if (file === undefined) return false;
	return file.lines.some((entry) => (side === "new" ? entry.newNo === line : entry.oldNo === line));
}

/**
 * What an address adds to a comparison: the file it selects, and the mode the pane draws it in.
 *
 * A mode is a property of a selection, so `whole` without `file` is absent rather than a mode over
 * nothing; and the side is only ever one the comparison names, because a page that drew a version the
 * diff was not talking about would be answering a question nobody asked.
 */
interface PageMode {
	file?: string;
	/** The pane's third mode, on the file this address selected. */
	whole?: boolean;
	/** The side to draw it on: one the comparison names, resolved against the comparison's own sides. */
	side?: DiffSide;
}

/**
 * What an address adds to a comparison: its file, its mode, and the side it asks for.
 *
 * A side is resolved to the comparison's own object rather than kept as the word that named it, so the
 * pane draws a side the snapshot holds and the head can offer the other one. A word the comparison does
 * not carry is a refusal with both ends in it, which is the one sentence that says what was asked for.
 */
function pageMode(search: URLSearchParams, scope: ReviewScope): PageMode | { reason: string } {
	const file = search.get("file") ?? undefined;
	const whole = file !== undefined && search.get("whole") !== null;
	const mode: PageMode = { ...(file === undefined ? {} : { file }), ...(whole ? { whole } : {}) };
	const word = search.get("side");
	if (word === null) return mode;
	const side = [scope.from, scope.to].find((entry) => wireSide(entry) === word);
	if (side === undefined) {
		const ends = [...new Set([wireSide(scope.from), wireSide(scope.to)])];
		return { reason: `this comparison has no "${word}" side — it compares ${ends.join(" with ")}` };
	}
	return { ...mode, side };
}

/** The review routes for one mounted page: the page's envelope has already judged the request. */
export function createReviewRoutes(deps: ReviewHandlerDeps): LoopbackHandler {
	const { store, current, base, pageBase } = deps;

	/** A snapshot that could not be read is a page a reader can still understand and leave. */
	const failedPage = (message: string): ServeResponse => ({
		status: 200,
		headers: pageHeaders(),
		body: renderReviewProblem({ base, pageBase, title: "No diff to review", message }),
	});

	/** One held review's document, with its optional mode and notice. */
	const renderOpened = (
		page: ReviewPageState,
		snapshot: ReviewSnapshot,
		mode: PageMode,
		whole: WholeBody | undefined,
		notice?: ReviewNotice,
	): ServeResponse => {
		const { repo, root } = current.place();
		return {
			status: notice === undefined ? 200 : notice.status,
			headers: pageHeaders(),
			body: renderReviewPage({
				base,
				pageBase,
				repo,
				root,
				token: page.token,
				snapshot,
				...(page.preset === undefined ? {} : { preset: page.preset }),
				...(mode.file === undefined ? {} : { file: mode.file }),
				...(whole === undefined ? {} : { whole }),
				...(page.review === undefined ? {} : { review: page.review }),
				...(notice === undefined ? {} : { notice }),
			}),
		};
	};

	/**
	 * The page's shell for a comparison, minting a token when the comparison changed. The mode narrows
	 * what is drawn, never what is read: the snapshot is the whole comparison, so its fingerprint — and
	 * every write's `rev` — is the same whether the page shows one file, whole, or all of them.
	 */
	const pageFor = async (
		asked: { scope: ReviewScope; preset?: ReviewPreset },
		mode: PageMode,
		/** The 409 the held page answers with, when the address asked for a comparison it cannot have. */
		notice?: ReviewNotice,
	): Promise<ServeResponse> => {
		const held = store.current();
		if (held !== undefined && !sameScope(held.scope, asked.scope) && held.review !== undefined) {
			// The marks a refusal names are the marks this diff still holds: a file the tree moved away
			// leaves a mark no section can show, so refusing on it would be a dead end with no control
			// to clear. A read that fails prunes nothing, and the refusal stands as it did.
			await current.pruneMarks(held);
			const work = scopeWork(held.review);
			if (work.drafts + work.marks > 0) {
				// The refusal is the held page's, drawn with the sentence: a reader can still read — and still
				// send — the review they are on, so a crossing that asked for another comparison is one hop
				// back rather than a dead end whose only link asks for the same refused comparison (#1640).
				const heldPage = { scope: held.scope, ...(held.preset === undefined ? {} : { preset: held.preset }) };
				return pageFor(heldPage, mode, {
					status: 409,
					title: "This review has work on this scope",
					message: scopeRefusal(held.review, scopeLabel(held.scope)),
					asked: scopeLabel(asked.scope),
				});
			}
		}
		// A page is mounted with a comparison, so a same-scope read renders the page it already
		// has — its token, its review, and its comments — rather than minting a second one.
		const same = held !== undefined && sameScope(held.scope, asked.scope);
		const page = same && held !== undefined ? held : store.open(asked.scope, asked.preset);
		// Replacing the review ends the old token's stream, as the `/review` door's own reopen does:
		// tabs still reading the replaced comparison paint that the review is closed.
		if (!same && held !== undefined) deps.notify?.retire?.(held.token);
		const outcome = await current.snapshotOf(page);
		if (outcome.kind === "failed") return failedPage(outcome.message);
		// The page prints the progress and the marks it can show, so it keeps the marks this snapshot
		// holds before it draws either.
		store.keep(outcome.snapshot.files.map((file) => file.rel));
		const whole = mode.whole === true ? await wholeBody(outcome.snapshot, mode) : undefined;
		return renderOpened(page, outcome.snapshot, mode, whole, notice);
	};

	/** A refusal a person reads as a page: the reason, and the way back. */
	const problem = (status: number, title: string, message: string): ServeResponse => ({
		status,
		headers: pageHeaders(),
		body: renderReviewProblem({ base, pageBase, title, message }),
	});

	/**
	 * The pane's whole-file body: the selected file's text on the side the address asked for.
	 *
	 * Absent when the comparison does not list the file, or when the tree side would leave the checkout
	 * the review reads — the page then draws the diff it was already on, which is the reading that file
	 * already had. A side with no text to give is not absent: it carries the sentence, because the other
	 * side is still a page a reader can read and comment on, which is what a deleted file's `from` side
	 * is for.
	 */
	const wholeBody = async (snapshot: ReviewSnapshot, mode: PageMode): Promise<WholeBody | undefined> => {
		if (mode.file === undefined) return undefined;
		const entry = snapshot.files.find((file) => file.rel === mode.file);
		if (entry === undefined) return undefined;
		const side = mode.side ?? snapshot.scope.to;
		// A rename keeps its old text under its old path, while the comparison lists the new one:
		// the from side reads the source so the other end of the comparison can be read at all.
		const rel =
			entry.oldRel !== undefined && wireSide(side) === wireSide(snapshot.scope.from) ? entry.oldRel : mode.file;
		const { root } = current.place();
		if (side.kind === "tree" && !isInsideReal(root, join(root, rel))) {
			return {
				side,
				lines: [],
				binary: false,
				truncated: false,
				refusal: "That path resolves outside the checkout this review reads.",
			};
		}
		const text = await current.reader().text(rel, side);
		if (text.kind === "failed") return { side, lines: [], binary: false, truncated: false, refusal: text.message };
		return {
			side,
			lines: text.lines,
			binary: text.binary,
			truncated: text.truncated,
			...(text.totalLines === undefined ? {} : { totalLines: text.totalLines }),
		};
	};

	/** One write: read the state, compare the snapshot, apply, answer. */
	const write = async (pathname: string, request: LoopbackRequest): Promise<ServeResponse> => {
		if (!WRITE_ROUTES.has(pathname)) return jsonError(404, "That route does not exist.");
		const json = requireJsonBody(request.headers["content-type"]);
		if (json) return json;
		const page = store.current();
		if (page === undefined) return jsonError(409, NO_PAGE);
		let body: WriteBody;
		try {
			body = JSON.parse(request.body) as WriteBody;
		} catch {
			return jsonError(400, "The request body is not JSON.");
		}
		const op = opOf(pathname, body);
		if ("message" in op) return jsonError(400, op.message);
		const token = typeof body.token === "string" ? body.token : "";
		// The token is read before the diff: a caller without one learns nothing about the tree and
		// cannot make a snapshot read or prune a mark. The anchor check below is the page's rows
		// against the comment's span; the store checks the token again as its own authority.
		if (!tokenMatches(page.token, token)) return jsonError(403, BAD_TOKEN);
		const snapshot = await current.snapshotOf(page);
		if (snapshot.kind === "failed") return jsonError(409, snapshot.message);
		if (op.kind === "comment") {
			// Both ends of a span, or the asymmetric case passes on its start and the reviewer meets
			// the refusal as a mystery after typing.
			const rel = op.rel.trim();
			const drawn =
				anchorDrawn(snapshot.snapshot.files, rel, op.side, op.line) &&
				(op.endLine === undefined || anchorDrawn(snapshot.snapshot.files, rel, op.side, op.endLine));
			if (!drawn) return jsonError(400, "a comment anchors to a line this diff draws");
		}
		// The marks this review holds are the marks this diff still draws: a path the snapshot no
		// longer lists cannot be marked, the symmetry the comment anchor above already keeps. Clearing
		// one is always allowed, so a page that draws a stale mark can still let it go.
		store.keep(snapshot.snapshot.files.map((file) => file.rel));
		if (op.kind === "reviewed" && op.reviewed) {
			const rel = op.rel.trim();
			if (!snapshot.snapshot.files.some((file) => file.rel === rel)) {
				return jsonError(400, "a mark names a file this diff draws");
			}
		}
		const outcome = store.write(token, typeof body.rev === "string" ? body.rev : "", snapshot.snapshot.fingerprint, op);
		if (!outcome.ok) {
			// The tree moving is news for every tab, not only for the one that wrote and was refused:
			// this is the fact the page could not learn before without a reload.
			if (outcome.status === 409 && outcome.message === SNAPSHOT_MOVED) deps.notify?.moved();
			return jsonError(outcome.status, outcome.message);
		}
		if (op.kind === "send" && outcome.sent.length > 0) {
			deps.onSent?.(outcome.sent, outcome.id);
		}
		// The write landed, so this tab repaints from its own answer and every other one from this.
		deps.notify?.review(reviewView(outcome.review));
		return jsonResponse(200, { id: outcome.id, review: reviewView(outcome.review) });
	};

	return async (request) => {
		const method = request.method.toUpperCase();
		const parsed = parseRequestUrl(request.url);
		if (parsed === undefined) return { result: jsonError(400, "Malformed request URL.") };
		const { pathname, search } = parsed;

		if (pathname === CLIENT_JS_PATH) return { result: scriptResponse(reviewClientJs()) };
		if (pathname === PAGE_CSS_PATH) return { result: cssResponse(REVIEW_SHEET) };
		if (pathname === REV_PATH) {
			if (method !== "GET") {
				return {
					result: {
						...jsonError(405, "Use GET to read this review's revision."),
						headers: { ...jsonHeaders(), Allow: "GET" },
					},
				};
			}
			// The token first, so a caller without one learns nothing about the tree — and no page
			// answers the same way `/events` does, because it is the same page.
			const held = store.current();
			if (held === undefined) return { result: jsonError(403, NO_PAGE) };
			if (!tokenMatches(held.token, search.get("token") ?? "")) {
				return { result: jsonError(403, "Invalid or missing token.") };
			}
			const outcome = await current.snapshotOf(held);
			if (outcome.kind === "failed") return { result: jsonError(409, outcome.message) };
			return { result: jsonResponse(200, { rev: outcome.snapshot.fingerprint }) };
		}
		if (pathname.startsWith("/api/")) {
			if (method !== "POST") {
				return {
					result: {
						...jsonError(405, "Use POST to change this review."),
						headers: { ...jsonHeaders(), Allow: "POST" },
					},
				};
			}
			return { result: await write(pathname, request) };
		}
		if (method === "POST") return { result: jsonError(404, "That route does not exist.") };

		// A focused view is a view: it names a file to draw — and the mode to draw it in — and never
		// changes the comparison.
		if (pathname === "/" || pathname === "/new" || pathname === "/new/" || pathname === "/index.html") {
			const asked = await resolveOpening(current, {
				scope: search.get("scope"),
				from: search.get("from"),
				to: search.get("to"),
			});
			if (asked.kind === "refused") return { result: problem(400, "No comparison to show", asked.reason) };
			const mode = pageMode(search, asked.scope);
			if ("reason" in mode) return { result: problem(400, "No such side", mode.reason) };
			return { result: await pageFor(asked, mode) };
		}
		const id = pathname.replace(/^\//, "").replace(/\/$/, "");
		const token = search.get("token") ?? "";
		const held = store.resume(id, token);
		if (held === undefined) return { result: problem(403, "No review to show", NO_REVIEW) };
		const outcome = await current.snapshotOf(held);
		if (outcome.kind === "failed") return { result: failedPage(outcome.message) };
		// The id page is the same page read again, so it takes the same mode — resolved against the
		// comparison this page holds, which is the one its sides and its snapshot are drawn from.
		const heldMode = pageMode(search, held.scope);
		if ("reason" in heldMode) return { result: problem(400, "No such side", heldMode.reason) };
		const heldWhole = heldMode.whole === true ? await wholeBody(outcome.snapshot, heldMode) : undefined;
		return { result: renderOpened(held, outcome.snapshot, heldMode, heldWhole) };
	};
}

/**
 * The standalone review handler: the routes behind their own loopback envelope.
 *
 * Fixtures and direct suites mount this; the page mounts {@link createReviewRoutes} after its
 * one envelope has already checked the method, Host and origin.
 */
export function createReviewHandler(deps: ReviewHandlerDeps): LoopbackHandler {
	const routes = createReviewRoutes(deps);
	return async (request) => {
		const method = request.method.toUpperCase();
		const refused = envelopeRefusal({ method, headers: request.headers, hosts: LOOPBACK_HOSTS });
		if (refused) return { result: refused };
		return routes(request);
	};
}
