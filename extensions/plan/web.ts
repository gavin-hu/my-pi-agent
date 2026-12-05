/**
 * Browser plan review: a loopback HTTP server plus the session that waits for
 * the user to save or close it.
 *
 * `createPlanWebReview` is the extension-facing seam. `start` binds one server
 * for one plan, opens the default browser at a tokenized URL, and resolves
 * `done` when the user saves feedback, cancels, closes the tab (detected by the
 * event stream dropping), or aborts the turn. The route logic lives in the pure
 * `web-router.ts`; this module owns the routes and the timers, `lib/http` owns
 * the socket, and it takes injected seams so tests can run one on `127.0.0.1:0`.
 */

import { type Launch, openPageInBrowser, urlLauncher } from "../../lib/surface/browser.ts";
import {
	type HttpMount,
	jsonHeaders,
	type LoopbackRequest,
	type LoopbackReply,
	type MountOutcome,
	type MountSource,
	parseRequestUrl,
	type ServeResponse,
	mintToken,
} from "../../lib/surface/http/index.ts";
import { type ArmTimer, defaultInterval, defaultTimer, type RepeatTimer } from "../../lib/kernel/core/timer.ts";
import { createTeardown } from "../../lib/kernel/host/teardown.ts";
import { stripFeedback, type PlanAnnotation } from "./feedback.ts";
import { FieldNote } from "./field-note.ts";
import { PlanStore, StoredPlan } from "./plans.ts";
import { SectionDigest } from "./doc/digest.ts";
import { ReviewCaller } from "./types.ts";
import { handleReviewRequest, type ReviewContext, type SaveResult } from "./web/web-router.ts";
import { reviewPageData, type ReviewPageData } from "./web/web-payload.ts";
import { postReviewerAnnotations, saveOwnerAnnotations } from "./web/web-write.ts";
import { createShareSession, type ShareSession } from "./web/web-share-session.ts";
import { createStreams } from "../../lib/surface/stream/server.ts";
import { createTokens } from "./web/web-tokens.ts";
import { NetworkInterfaces, ShareResult, ShareState } from "./web/web-share.ts";

// The leaf, not a kit barrel: plan's entry budget counts static module evaluations, and the
// registry is one module — a barrel over the shared directories would put every one of them in
// plan's graph for one stream set.

/** How a browser review ended. */
export type PlanReviewResult =
	| { status: "saved"; plan: StoredPlan; annotations: PlanAnnotation[] }
	| { status: "approved"; plan: StoredPlan; annotations: PlanAnnotation[] }
	| { status: "cancelled" };

/** A running review the caller awaits and then closes. */
export interface PlanReviewSession {
	/** Tokenized URL to open or print; the owner's own page. */
	url: string;
	/** Bound loopback port. */
	port: number;
	/**
	 * The plan this session serves, as the store resolved it — what a delete refuses while it is
	 * open. Optional because a double may model no plan; the real session always names one.
	 */
	path?: string;
	/** Resolves once, when the review ends. */
	done: Promise<PlanReviewResult>;
	/** Stop the server(s). Safe to call more than once. */
	close(): Promise<void>;
}

/**
 * What {@link PlanWebReview.start} answers: the page it bound, or the reason it bound none.
 *
 * A refusal is a value rather than a throw so a caller that wants the session must name the arm
 * it did not take: a `catch` can drop a reason without saying anything, and here the reason is
 * the whole answer.
 */
export type PlanStart = { kind: "open"; session: PlanReviewSession } | { kind: "refused"; reason: string };

/** Per-session options for {@link PlanWebReview.start}. */
export interface PlanReviewOptions {
	/** Abort signal; aborting closes the session as cancelled. */
	signal?: AbortSignal;
	/** Whether the browser may approve the plan (only the `plan` tool's `present` flow). */
	canApprove?: boolean;
	/**
	 * What the page is for: a review, whose page decides something, or a view, which only
	 * reads. A view mints a `viewer` token, so the router refuses it every write route, and
	 * its page carries no control that would ask for one. Default `review`.
	 */
	mode?: "review" | "view";
	/** The section digests the previous review showed, so this page can mark changed sections. */
	baseline?: SectionDigest[];
	/**
	 * Whether this turn is answered from outside the terminal.
	 *
	 * A remote turn is skipped by the opener before any launcher runs: the tab would open on
	 * a machine nobody is sitting at. Entering plan mode already refuses a remote turn, so
	 * this is the rule enforced where the page is, not a second policy.
	 */
	remote?: boolean;
	/**
	 * Called once when the browser could not be opened, with the launcher's own words and
	 * the URL the page answers on.
	 *
	 * The tab is the step, so a review that opens none waits on nobody: the caller says why —
	 * and where to paste — instead of letting the decision time out in silence.
	 */
	onOpenFailure?: (reason: string, url: string) => void;
	/**
	 * Called when a shared reviewer's post lands, so the owner's terminal can say so:
	 * an open page updates itself, and whoever is waiting in the TUI is told nothing
	 * until this fires.
	 */
	onReviewerComment?: (author: string, count: number) => void;
}

/** Starts and tracks review sessions. */
export interface PlanWebReview {
	start(cwd: string, plan: StoredPlan, options?: PlanReviewOptions): Promise<PlanStart>;
	/** The session currently serving a review, if any. */
	current(): PlanReviewSession | undefined;
	/** Start (or re-read) the share link for the running review, if one is open. */
	share(): Promise<ShareResult | undefined>;
	/** Revoke every reviewer token and stop accepting reviewers. */
	stopSharing(): Promise<ShareResult | undefined>;
	/** The running review's share state, without changing it. */
	shareState(): ShareState | undefined;
	/** Stop every running session (session shutdown). */
	closeAll(): Promise<void>;
}

export interface PlanWebReviewDeps {
	/** Record the tab the review asked for, instead of launching one (tests). */
	open?: (url: string) => void;
	/** Drive the launcher to a failure, so a case sees the report (tests). */
	launch?: Launch;
	/** Override the session token (tests). */
	token?: () => string;
	/** Where the review's prefix comes from: the session's server, or a suite's own. */
	mount: MountSource;
	/** The Pi session asking, so the prefix lands on this session's socket. */
	session: () => string;
	/** Override the closed-tab grace; the default leaves a reload time to reconnect. */
	dropGraceMs?: number;
	/**
	 * Override the timer that arms the closed-tab grace.
	 *
	 * The grace is a race against the browser's reload, so a test drives it by
	 * hand: a few tens of milliseconds of deadline makes the test fail when the
	 * machine is busy, which is a fact about the runner and not about the code.
	 */
	schedule?: ArmTimer;
	/** Override the accepted body size; a test keeps it small. */
	maxBodyBytes?: number;
	/**
	 * Override the timer the mount's idle grace is armed on.
	 *
	 * A view's first grace is a race against a browser's start-up, so a test drives it by
	 * hand: a few tens of milliseconds of deadline fails when the machine is busy.
	 */
	mountTimer?: ArmTimer;
	/**
	 * Override the repeating timer that polls the plan file.
	 *
	 * A poll is a race against an edit made elsewhere, so a test drives it by hand
	 * rather than waiting for a tick that makes a busy machine fail.
	 */
	tick?: RepeatTimer;
	/** How often to check the plan file for an edit this review did not make. */
	pollMs?: number;
	/** Override the machine's network interfaces (tests), never read live in a test. */
	networkInterfaces?: () => NetworkInterfaces;
}

/** Largest feedback body accepted, in bytes. */
const MAX_BODY_BYTES = 1024 * 1024;
/** Grace period before an empty client set counts as a closed tab. */
const DROP_GRACE_MS = 1500;
/**
 * How long a view may stand with no page ever attached before it ends itself.
 *
 * A view is opened with nothing awaiting it, so a browser that never comes up — a URL a
 * dropped tab never loaded, a restored window that does not run the client — would hold
 * its prefix and the plan poll for the rest of the session. Long enough for a cold browser
 * and a slow disk; short enough that a reader notices the notice and opens it again.
 */
const VIEW_FIRST_IDLE_MS = 30_000;
/**
 * How often a running review checks the plan file.
 *
 * One stat and one read of a small markdown file, only while a page is open: a
 * second is fast enough that an edit under an open page reaches it while the
 * reader is still looking, and slow enough to be free.
 */
const PLAN_POLL_MS = 1000;

export function createPlanWebReview(store: PlanStore, deps: PlanWebReviewDeps): PlanWebReview {
	const sessions = new Set<PlanReviewSession>();
	/** The close seam: a review server stops behind the deadline, never on the host's clock. */
	const teardown = createTeardown();
	// What each running review can do about sharing; the session itself stays the
	// four things a caller awaits and closes.
	const shares = new Map<PlanReviewSession, ShareSession>();

	/**
	 * Ask for one page, and answer the session it bound or the reason it did not.
	 *
	 * A refusal is the `refused` arm rather than a throw: a caller that wants the session has to
	 * narrow, so serve's reason cannot be lost to a `catch` that says nothing. What still throws is
	 * a failure — an error after the mount, which gives the prefix back instead of leaving
	 * `/plan/<id>` answering nobody with its poll ticker running for the session's life.
	 */
	const start = async (cwd: string, plan: StoredPlan, options: PlanReviewOptions = {}): Promise<PlanStart> => {
		// The prefix this call took, so a throw after the mount gives it back rather than leaving
		// `/plan/<id>` answering nobody with its poll ticker running for the session's life.
		let taken: HttpMount | undefined;
		try {
			return await serve(cwd, plan, options, (mount) => {
				taken = mount;
			});
		} catch (error) {
			if (taken !== undefined) await taken.release().catch(() => {});
			throw error;
		}
	};

	/** One attempt: bind the review and hand back its session, or throw why it did not. */
	const serve = async (
		cwd: string,
		plan: StoredPlan,
		options: PlanReviewOptions,
		onMount: (mount: HttpMount) => void,
	): Promise<PlanStart> => {
		const { signal } = options;
		// A view is a page that reads: it mints a `viewer` token, which every write route in the
		// table refuses because no route's access is a viewer's, and it never approves. A
		// review is everything it was.
		const viewing = options.mode === "view";
		const canApprove = !viewing && options.canApprove === true;
		// One cap for both listeners: a reviewer's page posts the same bodies as the
		// owner's, so the shared one cannot be the stricter or the looser of the two.
		const bodyLimit = deps.maxBodyBytes ?? MAX_BODY_BYTES;
		// One token per holder: the page's own is minted here and never shared, and a reviewer
		// token is minted by `share()`. The table owns the collision rule and the name each link
		// has bound. A view's token is a viewer's, which is the whole of its write policy.
		const tokens = createTokens(deps.token);
		const token = tokens.mint(viewing ? "viewer" : "owner");
		// The review's own path segment: short, opaque, and stable for this review's life.
		const id = mintToken().slice(0, 8);
		let settled = false;
		let resolveDone!: (result: PlanReviewResult) => void;
		const done = new Promise<PlanReviewResult>((resolve) => {
			resolveDone = resolve;
		});
		// Live event streams, used only to notice a closed owner tab: a reviewer's
		// tab is not the review's lifetime. The explicit Cancel button and the abort
		// signal are the deterministic paths. A view has no decision to make, so its
		// abandoned tab ends the session: nothing awaits `done` there, and only `close`
		// releases the mount — see `abandon`, set once `close` exists.
		const streams = createStreams({
			onAbandoned: () => abandon(),
			// Whose page ends this session: a review's owner, whose leaving is a decision about the
			// plan, or a view's reader, who is the only page a view has. The kit counts records, so the
			// role it means is stated here rather than known there.
			lifetime: (record) => record.key === (viewing ? "viewer" : "owner"),
			graceMs: deps.dropGraceMs ?? DROP_GRACE_MS,
			schedule: deps.schedule ?? defaultTimer,
			settled: () => settled,
		});
		let abandon: () => void = () => {};
		// Set once `close` exists: the idle grace for a view whose page never attached.
		let endView: () => void = () => {};

		let stopTicker: () => void = () => {};
		const finish = (result: PlanReviewResult): void => {
			if (settled) return;
			settled = true;
			streams.cancelDrop();
			stopTicker();
			// A page still open has no decision to make, so it is told why it stops
			// updating, and its stream is ended with that frame rather than after it.
			streams.end("closed");
			resolveDone(result);
		};

		// The stripped plan the page last rendered; a save must anchor against a file
		// that still matches it, or the comments land beside the wrong text.
		let pageText = stripFeedback(plan.content);
		let savedPlan: StoredPlan | undefined;
		// Set by `onSaved`/`onCancel`; resolved once the HTTP response has flushed,
		// so the caller cannot close the socket before the browser sees the reply.
		let pendingResult: PlanReviewResult | undefined;

		/**
		 * Re-read the plan into `pageText` and return it. Named apart from the page
		 * build because it writes the state a later save validates against, so a `GET`
		 * does not hide that write inside what looks like a read.
		 */
		const refreshPageText = async (): Promise<StoredPlan> => {
			const current = (await store.read(cwd, plan.path)) ?? plan;
			const next = stripFeedback(current.content);
			// Someone saved the plan outside this page: the readers must see the new
			// body, and the next save must anchor against it rather than 409.
			if (next !== pageText) notifyPlanChange();
			pageText = next;
			return current;
		};
		// Set below, once the stream set exists; a page load before that has no
		// reader to notify and nothing to notify it about.
		let notifyPlanChange: () => void = () => {};
		notifyPlanChange = () => streams.broadcast("plan");

		/**
		 * Notice a plan file this review did not write.
		 *
		 * A review owns the page, not the file: a browser page opens in normal mode, and
		 * the plan is a markdown file a user or another tool can rewrite while the page
		 * is open. The check compares the stripped text with what this session last rendered
		 * and only announces — it never writes `pageText`, which is this poll's own baseline
		 * and nothing else: a save is anchored to the revision its page named, not to the
		 * session's text. So an edit under an open page reaches every reader, and the review's
		 * own save, whose text is unchanged, says nothing.
		 *
		 * A poll rather than an `fs.watch`: the house rule, and one stat plus one read
		 * per interval costs less than the watcher's platform-dependent event
		 * semantics (see `file-browse`'s note). It stops with the session.
		 */
		const checkPlanFile = async (): Promise<void> => {
			const current = await store.read(cwd, plan.path);
			if (!current) return;
			if (stripFeedback(current.content) !== pageText) notifyPlanChange();
		};

		/**
		 * The island for one request, built from the token that request carried: the owner's
		 * page echoes the owner's token and a reviewer's page her own link's, which is what
		 * makes each page's posts and event stream answer as the role it was served for.
		 */
		const page = async (caller: ReviewCaller, pageToken: string): Promise<ReviewPageData> => {
			const stored = await refreshPageText();
			// The island is one function of what the page renders: the text, the baseline
			// the previous review left, and who is asking — with the credential it asks with.
			return reviewPageData({
				base,
				path: plan.relativePath,
				content: stored.content,
				baseline: options.baseline,
				caller,
				token: pageToken,
				canApprove,
				share: () => shareSession.state(),
			});
		};

		/**
		 * The owner's save decides the review; a reviewer's post only writes.
		 * Both replace the comments of the writer they carry — the owner's are
		 * untagged, a reviewer's are tagged with the name bound to that link — so
		 * neither touches another writer's markers, and both refuse a plan that
		 * changed since the page was rendered.
		 */
		const save = async (
			annotations: PlanAnnotation[],
			notes: readonly FieldNote[],
			caller: ReviewCaller,
			rev: string,
		): Promise<SaveResult> => {
			const { role } = caller;
			// The revision the request named travels with the write, so the store checks it and
			// writes in one turn instead of trusting a value the session kept for other pages.
			const write = { store, cwd, path: plan.path, rev };
			if (role === "owner") {
				const saved = await saveOwnerAnnotations(write, annotations, notes);
				if (!saved.ok) return saved;
				savedPlan = saved.plan;
				streams.broadcast("comment");
				return { ok: true };
			}
			// The saved plan is deliberately not recorded for a reviewer: a post is not a
			// result the session can return, so there is nothing for a later flush to resolve.
			const posted = await postReviewerAnnotations(
				{ ...write, caller, taken: tokens.namesExcept(caller) },
				annotations,
				notes,
			);
			if (!posted.save.ok) return posted.save;
			caller.name ??= posted.save.author;
			streams.broadcast("comment");
			// The page is told the name its link stored, and the terminal is told a peer wrote.
			if (posted.count > 0) options.onReviewerComment?.(posted.save.author ?? "", posted.count);
			return posted.save;
		};

		// One review, one prefix on the session's server: the id is the review's, so two
		// reviews of two plans (or one plan twice) never share a namespace, and the origin
		// is the session's single port.
		const base = `/plan/${id}`;
		const outcome: MountOutcome = await deps.mount({
			session: deps.session(),
			prefix: base,
			maxBodyBytes: bodyLimit,
			// A view has no decision to await, so a page that never attached is a session
			// nobody will close: the mount's own grace does it, the way `serve` and the board
			// already close a page a browser never loaded. `endView` is set once `close` exists.
			...(viewing
				? {
						idle: {
							ms: deps.dropGraceMs ?? DROP_GRACE_MS,
							firstMs: VIEW_FIRST_IDLE_MS,
							onIdle: () => endView(),
						},
						...(deps.mountTimer === undefined ? {} : { timer: deps.mountTimer }),
					}
				: {}),
			handler: handleRequest,
		});
		if (outcome.kind === "refused") return { kind: "refused", reason: outcome.reason };
		const mount: HttpMount = outcome.mount;
		onMount(mount);
		const port = mount.port;

		// The second listener, its reviewer token, and the state the page reads. It
		// is handed the request handler, the role map, and the frame hooks, so
		// sharing stays one concern instead of five fields here. A view builds it too,
		// for the one thing it needs from it — `hosts()`, which answers with the loopback
		// names until something is shared, and a view can never share: no page of its role
		// reaches a share route, and it never joins `shares` below, so `web.shareState()`
		// cannot describe a view either.
		const shareSession = createShareSession({
			mount,
			base,
			mintReviewer: () => tokens.mint("reviewer"),
			revokeReviewer: (value) => tokens.revoke(value),
			nameOf: (value) => tokens.get(value)?.name,
			// The share session names a role; the kit addresses a record by key, so the word crosses here.
			broadcast: (kind, only) => streams.broadcast(kind, only === undefined ? undefined : { key: only }),
			endStreams: (kind, only) => streams.end(kind, only),
		});
		const hosts = (): readonly string[] => shareSession.hosts();

		const context: ReviewContext = {
			caller: (value) => tokens.get(value),
			hosts,
			canApprove,
			page,
			save,
			share: () => shareSession.share(),
			invite: () => shareSession.invite(),
			revoke: (id) => shareSession.revoke(id),
			stopShare: () => shareSession.stop(),
			onSaved: (annotations) => {
				pendingResult = savedPlan ? { status: "saved", plan: savedPlan, annotations } : { status: "cancelled" };
			},
			onApprove: (annotations) => {
				pendingResult = savedPlan ? { status: "approved", plan: savedPlan, annotations } : { status: "cancelled" };
			},
			onCancel: () => {
				pendingResult = { status: "cancelled" };
			},
		};

		/** One request, on either listener: the loopback page or a shared one. */
		async function handleRequest(request: LoopbackRequest): Promise<LoopbackReply> {
			let result: ServeResponse;
			try {
				result = await handleReviewRequest(
					context,
					request.method,
					request.url,
					request.headers,
					request.body,
					request.remoteAddress,
				);
			} catch {
				result = {
					status: 500,
					headers: jsonHeaders(),
					body: JSON.stringify({ error: "Internal error" }),
				};
			}
			// A save or cancel only resolves the session after its response is on the
			// wire; otherwise `close()` would force-close the socket mid-reply. The same
			// hook covers a client that walks away before the flush, so a settle cannot be
			// lost with the socket.
			const settlePending = (): void => {
				const terminal = pendingResult;
				if (!terminal) return;
				pendingResult = undefined;
				finish(terminal);
			};
			if (!result.stream) return { result, afterResponse: settlePending };
			const token = parseRequestUrl(request.url)?.search.get("token") ?? "";
			const streamCaller = context.caller(token);
			return {
				result,
				openSink: (sink) => {
					if (streamCaller !== undefined) streams.add(sink, { key: streamCaller.role, token });
					return () => streams.remove(sink);
				},
			};
		}

		// Armed only now: a review whose listener never bound has no page to keep current,
		// and an interval started for it would outlive the session that failed to start.
		stopTicker = (deps.tick ?? defaultInterval)(deps.pollMs ?? PLAN_POLL_MS, () => void checkPlanFile());

		const url = `${mount.origin}${base}/?token=${token}`;
		let closed = false;
		let abortHandler: (() => void) | undefined;
		const close = async (): Promise<void> => {
			if (closed) return;
			closed = true;
			if (signal && abortHandler) signal.removeEventListener("abort", abortHandler);
			sessions.delete(session);
			shares.delete(session);
			// `finish` ends every open stream with its last frame, so it runs before
			// the set is cleared rather than after it.
			finish({ status: "cancelled" });
			stopTicker();
			streams.clear();
			await shareSession.close();
			await mount.release();
		};

		const session: PlanReviewSession = { url, port, path: plan.path, done, close };
		sessions.add(session);
		// A view has no share surface, so it never joins the map the share controls read: the
		// page that would offer them is a review's, and a view's role is refused on every route
		// that would mint one.
		if (!viewing) shares.set(session, shareSession);
		// Now that `close` exists, an abandoned tab can end a view. A review keeps the old
		// path: its abandonment is a decision, and the caller that awaits `done` closes it.
		abandon = viewing ? () => void close() : () => finish({ status: "cancelled" });
		endView = () => void close();

		if (signal) {
			abortHandler = (): void => void close();
			if (signal.aborted) void close();
			else signal.addEventListener("abort", abortHandler, { once: true });
		}

		// The tab is the step, so the switch does not gate it — only the turn's locality does. The
		// failure is reported when it happens, not read back off the session: a launcher fails on
		// a later tick, and a caller that looked immediately would see a page it thinks opened.
		const launch = deps.open === undefined ? deps.launch : urlLauncher(deps.open);
		openPageInBrowser(url, {
			autoOpen: true,
			remote: options?.remote ?? false,
			...(launch === undefined ? {} : { launch }),
			...(options?.onOpenFailure === undefined
				? {}
				: { onFailure: (reason: string) => options.onOpenFailure?.(reason, url) }),
		});
		return { kind: "open", session };
	};

	const current = (): PlanReviewSession | undefined => [...sessions].at(-1);
	const controls = () => {
		const session = current();
		return session ? shares.get(session) : undefined;
	};

	return {
		start,
		current,
		share: async () => controls()?.share(),
		stopSharing: async () => controls()?.stop(),
		shareState: () => controls()?.state(),
		closeAll: async () => {
			await teardown.close("plan", () =>
				Promise.all([...sessions].map((session) => session.close())).then(() => undefined),
			);
		},
	};
}
