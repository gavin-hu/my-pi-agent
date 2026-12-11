/**
 * The review page's routes: the page, its script, and the four writes.
 *
 * One envelope, then the route: a method allowlist, the `Host` rule, the origin
 * check on a write, a JSON body on every `/api/` route, the page's token compared
 * in constant time, and loopback as the last gate. The page's own GET carries no
 * token — `/code/review/new` mints one — while every later read and every write names
 * the token it was handed.
 *
 * A GET renders, a POST applies one operation and answers the state it produced,
 * so the client has one shape to read and a refused write changes nothing.
 */

import { join } from "node:path";
import {
	envelopeRefusal,
	eventHeaders,
	jsonError,
	jsonHeaders,
	jsonResponse,
	LOOPBACK_HOSTS,
	type LoopbackHandler,
	type LoopbackRequest,
	pageHeaders,
	parseRequestUrl,
	requireJsonBody,
	type ServeResponse,
	scriptHeaders,
} from "../../../../lib/surface/http/index.ts";
import { tokenMatches } from "../../../../lib/surface/http/token.ts";
import { isInsideReal } from "../../../../lib/host/real-path.ts";
import { THEME_JS, THEME_JS_PATH } from "../../../../lib/surface/page/theme.ts";
import type { StreamRegistry } from "../../../../lib/surface/stream/server.ts";
import type { DiffSide } from "../../../../lib/surface/diff/modes.ts";
import type { ReviewSnapshot } from "../../diff/read.ts";
import type { ReviewCurrent } from "./current.ts";
import { scopeRefusal, scopeWork } from "../../diff/scope-work.ts";
import { NO_PAGE, SNAPSHOT_MOVED, type ReviewComment, type ReviewStore, type WriteOp } from "../../comment/store.ts";
import { NO_BASE } from "../../diff/read.ts";
import {
	MAX_BASE_LENGTH,
	NO_COMPARISON,
	parsePreset,
	parseSide,
	resolveComparison,
	type ReviewPreset,
	type ReviewScope,
	sameScope,
	scopeLabel,
	wireSide,
} from "../../diff/scope.ts";
import { REVIEW_CLIENT_JS } from "../../view/review/client.ts";
import { renderReviewFile, type ReviewBack } from "../../view/review/file.ts";
import { FILE_CLIENT_JS, FILE_CLIENT_JS_PATH } from "../../view/review/file-client.ts";
import {
	renderReviewPage,
	renderReviewProblem,
	comparisonLine,
	type ReviewNotice,
	type WholeBody,
} from "../../view/review/page.ts";
import { REVIEW } from "../../shell/views.ts";

/** The page's script, beside the shared theme. */
export const CLIENT_JS_PATH = REVIEW.client;

/** Where the page follows this review: one stream, one page, the same token its writes carry. */
export const EVENTS_PATH = "/events";

/**
 * The page's current fingerprint, as a read.
 *
 * A tab asks when the reviewer presses comment, so a moved tree is discovered before the typing
 * rather than by the refused save after it. It answers the one value `store.write` compares and
 * nothing else — no files, no lines — and it sits outside `/api/`, whose POST-only 405 is the
 * write door's own contract rather than something a read gets to widen.
 */
export const REV_PATH = "/rev";

/** A script a page loads with `src`: the page's CSP allows no inline one. */
function scriptResponse(body: string): ServeResponse {
	return { status: 200, headers: scriptHeaders(), body };
}

/** The page's refusal when a scope names no review to show. */
const NO_REVIEW = "that review is not open on this session — run /review";

/** What the handler needs of the session it serves. */
export interface ReviewHandlerDeps {
	store: ReviewStore;
	/** The session's root, reader and page, read per request. */
	current: ReviewCurrent;
	/** The view's base inside the page, `/code/review` — not a mount of its own. */
	base: string;
	/** Called after a send has marked comments sent, so the session can be told. */
	onSent?: (sent: ReadonlyArray<ReviewComment>, id: string) => void;
	/**
	 * The page's live streams, or none: a mount without one serves a page that learns only by
	 * reloading. The registry is the kit's, so the keys and the grace are its business, not this
	 * module's.
	 */
	streams?: Pick<StreamRegistry, "add" | "remove">;
	/**
	 * News for every open tab, after the write that produced it: the review as the writer left
	 * it, or the fact that the tree moved under all of them.
	 */
	notify?: {
		review: (review: ReturnType<typeof reviewView>) => void;
		moved: () => void;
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

/** The four routes a write may take. */
const WRITE_ROUTES: ReadonlySet<string> = new Set(["/api/comment", "/api/drop", "/api/reviewed", "/api/send"]);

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
 * A line an address names, when it is one the file drew; otherwise nothing.
 *
 * The clamp is the address's own courtesy: a stale or hand-edited `line` marks nothing rather than
 * naming a row the file does not have, and the view opens where it would have without one.
 */
function namedLine(asked: string | null, drawn: number): number | undefined {
	if (asked === null || !/^\d+$/.test(asked)) return undefined;
	const line = Number(asked);
	return line >= 1 && line <= drawn ? line : undefined;
}

/**
 * The row a whole-file link opens on when the address names no line: the file's first changed row,
 * and only when the file drew that row.
 */
function firstChanged(file: ReviewSnapshot["files"][number] | undefined, drawn: number): number | undefined {
	for (const row of file?.lines ?? []) {
		if (row.kind !== "add" && row.kind !== "del") continue;
		const number = row.newNo ?? row.oldNo;
		if (number !== undefined && number >= 1 && number <= drawn) return number;
	}
	return undefined;
}

/**
 * Where a file view returns to: the focused page, or a section index this review still draws.
 *
 * Absent, a malformed or a stale index all answer the same — the full review's first section — which
 * is where the view returned before it carried a way back at all, so the worst case is the old one.
 */
function namedBack(asked: string | null, files: number): ReviewBack {
	if (asked !== "focus" && asked !== null && /^\d+$/.test(asked)) {
		const index = Number(asked);
		if (index >= 0 && index < files) return { to: "section", index };
	}
	return asked === "focus" ? { to: "focus" } : { to: "section", index: 0 };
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
function modeOf(search: URLSearchParams, scope: ReviewScope): PageMode | { reason: string } {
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

/** The handler for one mounted review page. */
export function createReviewHandler(deps: ReviewHandlerDeps): LoopbackHandler {
	const { store, current, base } = deps;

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
		const page =
			held !== undefined && sameScope(held.scope, asked.scope) ? held : store.open(asked.scope, asked.preset);
		const outcome = await current.snapshotOf(page);
		if (outcome.kind === "failed") {
			return {
				status: 200,
				headers: pageHeaders(),
				body: renderReviewProblem(base, "No diff to review", outcome.message),
			};
		}
		const { repo, root } = current.place();
		// The page prints the progress and the marks it can show, so it keeps the marks this snapshot
		// holds before it draws either.
		store.keep(outcome.snapshot.files.map((file) => file.rel));
		const whole = mode.whole === true ? await wholeBody(outcome.snapshot, mode) : undefined;
		return {
			status: notice === undefined ? 200 : notice.status,
			headers: pageHeaders(),
			body: renderReviewPage({
				base,
				repo,
				root,
				token: page.token,
				snapshot: outcome.snapshot,
				...(page.preset === undefined ? {} : { preset: page.preset }),
				...(mode.file === undefined ? {} : { file: mode.file }),
				...(whole === undefined ? {} : { whole }),
				...(page.review === undefined ? {} : { review: page.review }),
				...(notice === undefined ? {} : { notice }),
			}),
		};
	};

	/** A refusal a person reads as a page: the reason, and the way back. */
	const problem = (status: number, title: string, message: string): ServeResponse => ({
		status,
		headers: pageHeaders(),
		body: renderReviewProblem(base, title, message),
	});

	/**
	 * The comparison an address names: a preset's word, or the two sides it spells.
	 *
	 * An address naming neither opens the default, so `/code/review/new` still works, and a
	 * word this page does not know is refused rather than silently opening something else.
	 */
	const requestedScope = async (
		search: URLSearchParams,
	): Promise<{ scope: ReviewScope; preset?: ReviewPreset } | { reason: string }> => {
		const word = search.get("scope");
		const preset = parsePreset(word);
		if (word !== null && preset === undefined) return { reason: `"${word}" is not a comparison this page offers` };
		for (const ref of [search.get("from"), search.get("to")]) {
			if (ref !== null && ref.length > MAX_BASE_LENGTH)
				return { reason: `a side is ${ref.length} characters; the longest accepted is ${MAX_BASE_LENGTH}` };
		}
		const from = parseSide(search.get("from"));
		const to = parseSide(search.get("to"));
		let defaultRef: string | undefined;
		if (preset !== undefined || from === undefined) {
			const answered = await current.reader().baseRef();
			if (answered.kind === "failed") return { reason: answered.message };
			defaultRef = answered.ref;
		}
		// The same rule the session's own open runs, so the address and the command cannot ask for two
		// different comparisons: a bare address is the whole change, a pair is honoured as typed (#1640).
		const asked = resolveComparison(
			{
				...(preset === undefined ? {} : { preset }),
				...(from === undefined ? {} : { from }),
				...(to === undefined ? {} : { to }),
			},
			defaultRef,
		);
		if (asked.kind === "no-base") return { reason: NO_BASE };
		if (asked.kind === "compares-nothing") return { reason: NO_COMPARISON };
		return {
			scope: asked.scope,
			...(asked.preset === undefined ? {} : { preset: asked.preset }),
		};
	};

	/**
	 * One file's whole text.
	 *
	 * Only a path the snapshot lists is served, so the address cannot name a file this review
	 * does not cover, and only one that resolves inside the root. The view and its way back use
	 * the comparison the page is on, never the one the address asked with: the query only records
	 * where the link came from, and a stale one must not draw one comparison on another's page.
	 */
	const filePage = async (search: URLSearchParams): Promise<ServeResponse> => {
		const page = store.current();
		if (page === undefined) return problem(409, "No review page is open", NO_PAGE);
		const outcome = await current.snapshotOf(page);
		if (outcome.kind === "failed") return problem(409, "No diff to review", outcome.message);
		const rel = search.get("path") ?? "";
		const listed = outcome.snapshot.files.find((entry) => entry.rel === rel);
		if (rel === "" || listed === undefined) {
			return problem(404, "That file is not in this review", "Only a file this comparison changes has a text view.");
		}
		const { root, repo } = current.place();
		if (!isInsideReal(root, join(root, rel))) {
			return problem(
				403,
				"That path is outside the reviewed folder",
				"The file resolves outside the checkout this review reads.",
			);
		}
		const text = await current.reader().text(rel, outcome.snapshot.scope.to);
		if (text.kind === "failed") return problem(404, "That file could not be read", text.message);
		// Where the view opens and where it returns, read off the address the link carried: the row the
		// reader was on, or the file's first changed one, and the page they left.
		const line = namedLine(search.get("line"), text.lines.length) ?? firstChanged(listed, text.lines.length);
		return {
			status: 200,
			headers: pageHeaders(),
			body: renderReviewFile({
				base,
				scope: outcome.snapshot.scope,
				...(page.preset === undefined ? {} : { preset: page.preset }),
				rel,
				repo,
				comparison: comparisonLine(outcome.snapshot),
				lines: text.lines,
				binary: text.binary,
				truncated: text.truncated,
				back: namedBack(search.get("back"), outcome.snapshot.files.length),
				...(text.totalLines === undefined ? {} : { totalLines: text.totalLines }),
				...(line === undefined ? {} : { line }),
			}),
		};
	};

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
		if (!snapshot.files.some((entry) => entry.rel === mode.file)) return undefined;
		const side = mode.side ?? snapshot.scope.to;
		const { root } = current.place();
		if (side.kind === "tree" && !isInsideReal(root, join(root, mode.file))) {
			return {
				side,
				lines: [],
				binary: false,
				truncated: false,
				refusal: "That path resolves outside the checkout this review reads.",
			};
		}
		const text = await current.reader().text(mode.file, side);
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
		const snapshot = await current.snapshotOf(page);
		if (snapshot.kind === "failed") return jsonError(409, snapshot.message);
		let body: WriteBody;
		try {
			body = JSON.parse(request.body) as WriteBody;
		} catch {
			return jsonError(400, "The request body is not JSON.");
		}
		const op = opOf(pathname, body);
		if ("message" in op) return jsonError(400, op.message);
		const token = typeof body.token === "string" ? body.token : "";
		// The token is read first, so a caller without one learns nothing about the diff; then the
		// anchor, which is the one thing a comment names and the page's rows are the only proof of.
		if (op.kind === "comment" && tokenMatches(page.token, token)) {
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
		if (op.kind === "reviewed" && op.reviewed && tokenMatches(page.token, token)) {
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
		// The envelope the other served pages use: the method allowlist, the fail-closed `Host`
		// rule, and the origin check on a write — whose 405 and `Allow` are the ones this page
		// answered before the two calls became one.
		const refused = envelopeRefusal({ method, headers: request.headers, hosts: LOOPBACK_HOSTS });
		if (refused) return { result: refused };
		const parsed = parseRequestUrl(request.url);
		if (parsed === undefined) return { result: jsonError(400, "Malformed request URL.") };
		const { pathname, search } = parsed;

		if (pathname === CLIENT_JS_PATH) return { result: scriptResponse(REVIEW_CLIENT_JS) };
		if (pathname === THEME_JS_PATH) return { result: scriptResponse(THEME_JS) };
		if (pathname === FILE_CLIENT_JS_PATH) return { result: scriptResponse(FILE_CLIENT_JS) };
		// The page's stream: the same token every write carries, because a tab that can write can
		// listen, and a caller without one learns nothing about this review.
		if (pathname === EVENTS_PATH) {
			if (method !== "GET") {
				return {
					result: { ...jsonError(405, "Use GET to follow this review."), headers: { ...jsonHeaders(), Allow: "GET" } },
				};
			}
			const held = store.current();
			if (held === undefined) return { result: jsonError(403, NO_PAGE) };
			if (!tokenMatches(held.token, search.get("token") ?? "")) {
				return { result: jsonError(403, "Invalid or missing token.") };
			}
			const streams = deps.streams;
			if (streams === undefined) return { result: { status: 200, headers: eventHeaders(), body: "", stream: true } };
			return {
				result: { status: 200, headers: eventHeaders(), body: "", stream: true },
				openSink: (sink) => {
					streams.add(sink, { key: REVIEW.id, token: held.token });
					return () => streams.remove(sink);
				},
			};
		}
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

		const asked = await requestedScope(search);
		// A focused view is a view: it names a file to draw — and the mode to draw it in — and never
		// changes the comparison.
		if (pathname === "/" || pathname === "/new" || pathname === "/new/" || pathname === "/index.html") {
			if ("reason" in asked) return { result: problem(400, "No comparison to show", asked.reason) };
			const mode = modeOf(search, asked.scope);
			if ("reason" in mode) return { result: problem(400, "No such side", mode.reason) };
			return { result: await pageFor(asked, mode) };
		}
		if (pathname === "/file") return { result: await filePage(search) };
		const id = pathname.replace(/^\//, "").replace(/\/$/, "");
		const token = search.get("token") ?? "";
		const held = store.resume(id, token);
		if (held === undefined) return { result: jsonError(403, NO_REVIEW) };
		const outcome = await current.snapshotOf(held);
		if (outcome.kind === "failed") {
			return {
				result: {
					status: 200,
					headers: pageHeaders(),
					body: renderReviewProblem(base, "No diff to review", outcome.message),
				},
			};
		}
		const { repo, root } = current.place();
		// The id page is the same page read again, so it takes the same mode — resolved against the
		// comparison this page holds, which is the one its sides and its snapshot are drawn from.
		const heldMode = modeOf(search, held.scope);
		if ("reason" in heldMode) return { result: problem(400, "No such side", heldMode.reason) };
		const heldWhole = heldMode.whole === true ? await wholeBody(outcome.snapshot, heldMode) : undefined;
		return {
			result: {
				status: 200,
				headers: pageHeaders(),
				body: renderReviewPage({
					base,
					repo,
					root,
					token: held.token,
					snapshot: outcome.snapshot,
					...(held.preset === undefined ? {} : { preset: held.preset }),
					...(heldMode.file === undefined ? {} : { file: heldMode.file }),
					...(heldWhole === undefined ? {} : { whole: heldWhole }),
					...(held.review === undefined ? {} : { review: held.review }),
				}),
			},
		};
	};
}
