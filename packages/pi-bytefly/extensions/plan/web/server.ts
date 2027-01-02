/**
 * Browser plan review: a loopback HTTP server plus the session that waits for
 * the user to save or close it.
 *
 * `createPlanWebReview` is the extension-facing seam. `start` binds one server
 * for one plan, opens the default browser at a tokenized URL, and resolves
 * `done` when the user saves feedback, cancels, closes the tab (detected by the
 * event stream dropping), or aborts the turn. The route logic lives in the pure
 * `web-router.ts`; this module owns the routes and the timers, `serve` owns
 * the socket, and it takes injected seams so tests can run one on `127.0.0.1:0`.
 */

import { type Launch, openPageInBrowser, urlLauncher } from "@gavin-hu/pi-bytefly/lib/surface/browser.ts";
import {
	jsonHeaders,
	parseRequestUrl,
	type ServeResponse,
	mintToken,
} from "@gavin-hu/pi-bytefly/lib/surface/http/index.ts";
import {
	type HttpMount,
	type LoopbackRequest,
	type LoopbackReply,
	type MountOutcome,
	type MountSource,
	serveUnavailableReason,
} from "@gavin-hu/pi-bytefly/lib/surface/http/mount.ts";
import { type ArmTimer, defaultInterval, type RepeatTimer } from "@gavin-hu/pi-bytefly/lib/host/timer.ts";
import type { InteractionLanguage } from "@gavin-hu/pi-bytefly/lib/host/interaction.ts";
import { createTeardown } from "@gavin-hu/pi-bytefly/lib/host/teardown.ts";
import type { PlanNote } from "@gavin-hu/pi-bytefly/lib/record/plans/ledger.ts";
import { type PlanReviewStore, type StoredPlan } from "../plans.ts";
import { pageRevision, SectionDigest } from "../doc/digest.ts";
import { readPlanDocument } from "../doc/projections.ts";
import { ReviewFrame } from "../types.ts";
import type { ApprovalEffects } from "../types.ts";
import { revisionReader } from "./history/revisions.ts";
import { islandBuilder } from "./history/island.ts";
import { handleReviewRequest, type ReviewContext, type SaveResult } from "./web-router.ts";
import { frameText } from "./web-payload.ts";
import { PLAN_POLL_MS, landDraft, landNotes, planWatch, refreshPlan, savePlanNotes } from "./web-write.ts";
import { createStreams } from "@gavin-hu/pi-bytefly/lib/surface/stream/server.ts";
import { createTokens } from "./web-tokens.ts";

// The leaf, not a kit barrel: plan's entry budget counts static module evaluations, and the
// registry is one module — a barrel over the shared directories would put every one of them in
// plan's graph for one stream set.

/** How a browser review ended. */
export type PlanReviewResult =
	| { status: "saved"; plan: StoredPlan; notes: PlanNote[] }
	| { status: "approved"; plan: StoredPlan; notes: PlanNote[] }
	/** A direction typed in the page's dialog: the round's own words, beside the notes it wrote. */
	| { status: "refined"; plan: StoredPlan; notes: PlanNote[]; refinement: string }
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
	/**
	 * Resolves once per round, when the page answers the ask it is showing.
	 *
	 * A save answers the round and parks the page — the model has comments to work from and the tab
	 * is still there — so `done` is read again for the next ask. Approve, cancel, a closed tab and
	 * shutdown are the results that end the review.
	 */
	readonly done: Promise<PlanReviewResult>;
	/**
	 * Whether the page is standing between rounds: a save answered, and the revision it asked for
	 * has not been written yet. Absent on a session that never parks — a double, a view.
	 *
	 * A parked page is still open, still on its stream, and still this plan's review — the next
	 * `start` for the same path answers through it. A caller that would close the session after a
	 * round checks this first, or it strands a tab that is about to be told the revision.
	 */
	readonly parked?: boolean;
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
export type PlanStart =
	/** `revived`: a parked page was told a revision rather than a new one mounted for it. */
	{ kind: "open"; session: PlanReviewSession; revived?: { rev: string } } | { kind: "refused"; reason: string };

/** Per-session options for {@link PlanWebReview.start}. */
export interface PlanReviewOptions {
	/** Abort signal; aborting closes the session as cancelled. */
	signal?: AbortSignal;
	/** Whether the browser may approve the plan (only the `plan` tool's `present` flow). */
	canApprove?: boolean;
	/** What approving would do, so the page's dialog names the consequences the screen's `y/N` does. */
	approval?: ApprovalEffects;
	/**
	 * What the page is for: a review, whose page decides something, or a view, which only
	 * reads. A view mints a `viewer` token, so the router refuses it every write route, and
	 * its page carries no control that would ask for one. Default `review`.
	 */
	mode?: "review" | "view";
	/** The section digests the previous review showed, so this page can mark changed sections. */
	baseline?: SectionDigest[];
	/**
	 * The plan's words as that review showed them, so a moved block can be drawn against what it
	 * replaced. Absent when the baseline kept digests only, and then the page draws its mark alone.
	 */
	baselineText?: string;
	/**
	 * Whether this turn is answered from outside the terminal. A remote turn is skipped by the opener
	 * before any launcher runs: the tab would open on a machine nobody is sitting at.
	 */
	remote?: boolean;
	/**
	 * The chat's language, so the page speaks what the session speaks. Absent means English, which is
	 * what every page said before it could be told.
	 */
	language?: InteractionLanguage;
	/**
	 * Called once when the browser could not be opened, with the launcher's own words and the URL the
	 * page answers on: the tab is the step, so a review that opens none waits on nobody.
	 */
	onOpenFailure?: (reason: string, url: string) => void;
}

/** Starts and tracks review sessions. */
export interface PlanWebReview {
	start(cwd: string, plan: StoredPlan, options?: PlanReviewOptions): Promise<PlanStart>;
	/** Every plan path a page is currently serving, reviews and views alike. */
	openPaths(): ReadonlySet<string>;
	/**
	 * Whether a page a save parked is still open: a reader waiting for a revision, which the next
	 * `present` for that file answers rather than re-asking in the terminal. Required, because the
	 * review routes on it: a seam that could omit it answers "no page is waiting" for one that is.
	 */
	parkedFor(path: string): boolean;
	/**
	 * End every page kept open for one plan. Required with it: a review with no page owes an empty
	 * promise rather than a seam that may be missing the verb.
	 */
	closeFor(path: string): Promise<void>;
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
	/** The session's live Pi theme setting, read for each `/theme.js` request. */
	theme?: () => string | undefined;
	/** The Pi session asking, so the prefix lands on this session's socket. */
	session: () => string;
	/** Override the mount's idle grace; the default leaves a reload time to reconnect. */
	dropGraceMs?: number;
	/** Legacy alias for {@link PlanWebReviewDeps.mountTimer}. */
	schedule?: ArmTimer;
	/** Override the accepted body size; a test keeps it small. */
	maxBodyBytes?: number;
	/**
	 * Override the timer the mount's idle grace is armed on.
	 *
	 * The grace is a race against the browser's start-up or reload, so a test drives it by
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
}

/** Largest feedback body accepted, in bytes. */
const MAX_BODY_BYTES = 1024 * 1024;
/** Grace period before an empty client set counts as a closed tab: room for a view switch and module parse. */
const DROP_GRACE_MS = 10_000;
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
 * One round's answer: the promise a caller awaits, and the one call that settles it.
 *
 * A review outlives its save now, so its `done` is a promise per round rather than per session —
 * the round a page is asking about, which a parking save replaces with the next one.
 */
function awaiting(): { promise: Promise<PlanReviewResult>; resolve(result: PlanReviewResult): void } {
	let answer!: (result: PlanReviewResult) => void;
	const promise = new Promise<PlanReviewResult>((resolve) => {
		answer = resolve;
	});
	return { promise, resolve: (result) => answer(result) };
}

export function createPlanWebReview(store: PlanReviewStore, deps: PlanWebReviewDeps): PlanWebReview {
	const sessions = new Set<PlanReviewSession>();
	/**
	 * How a parked page answers the next ask, per session: a review, never a view, which cannot park.
	 *
	 * A save leaves the page standing between rounds, and the session that owns it is the only thing
	 * that knows how to point it at the revision the model just wrote. Kept beside the set rather
	 * than on the interface, because a caller has no business reviving a page — and a closed page
	 * leaves it, so what it names is what can still be asked.
	 */
	const revivable = new Map<PlanReviewSession, (plan: StoredPlan, options: PlanReviewOptions) => void>();
	/** The parked page on one plan, or nothing: the ask and the publish read this one expression. */
	const parkedOn = (path: string) => [...revivable].find(([one]) => one.parked === true && one.path === path);
	/** The close seam: a review server stops behind the deadline, never on the host's clock. */
	const teardown = createTeardown();

	/**
	 * Ask for one page, and answer the session it bound or the reason it did not.
	 *
	 * A refusal is the `refused` arm rather than a throw: a caller that wants the session has to
	 * narrow, so serve's reason cannot be lost to a `catch` that says nothing. What still throws is
	 * a failure — an error after the mount, which gives the prefix back instead of leaving
	 * `/plan/<id>` answering nobody with its poll ticker running for the session's life.
	 */
	const start = async (cwd: string, plan: StoredPlan, options: PlanReviewOptions = {}): Promise<PlanStart> => {
		const unavailable = serveUnavailableReason();
		if (unavailable !== undefined) return { kind: "refused", reason: unavailable };
		// A page a save parked is still open on this plan: the next ask about the same file is the
		// same review, so the revision goes to that tab instead of a second mount beside it.
		const waiting = options.mode === "view" ? undefined : parkedOn(plan.path);
		if (waiting !== undefined) {
			const [session, revive] = waiting;
			revive(plan, options);
			return { kind: "open", session, revived: { rev: pageRevision(plan.content) } };
		}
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
		opening: StoredPlan,
		options: PlanReviewOptions,
		onMount: (mount: HttpMount) => void,
	): Promise<PlanStart> => {
		const { signal } = options;
		// A view is a page that reads: it mints a `viewer` token, which no write route accepts, and it
		// never approves. A review is everything it was.
		const viewing = options.mode === "view";
		let canApprove = !viewing && options.canApprove === true;
		// What this round compares against: the previous review's sections and words, so the page can
		// mark what moved. A later round replaces both — it is a new ask about a new revision.
		let baseline = options.baseline;
		let baselineText = options.baselineText;
		// What approving would do this round; a later round replaces it, because the todo list may have moved.
		let approval = options.approval;
		let language = options.language;
		const bodyLimit = deps.maxBodyBytes ?? MAX_BODY_BYTES;
		// One token per holder: the page's own is minted here. The table owns the collision
		// rule. A view's token is a viewer's, which is the whole of its write policy.
		const tokens = createTokens(deps.token);
		const token = tokens.mint(viewing ? "viewer" : "owner");
		// The review's own path segment: short, opaque, and stable for this review's life.
		const id = mintToken().slice(0, 8);
		let settled = false;
		//
		// A save ends a *round*, not the review: the page stays where it is while the model revises,
		// and the next `present` for this plan answers through the same tab. So the promise the
		// caller awaits is a round's, and a parking save opens the next one.
		let parked = false;
		// How often this review has been asked again through the same tab: what a parked page counts on.
		let roundId = 0;
		let round = awaiting();
		// The plan this round answers about: the model rewrites the same file, so a later round
		// replaces the content and the revision, never the path.
		let plan = opening;
		// Live event streams carry the review's frames; the mount's idle grace is what notices a
		// closed tab, counting both streams and in-flight requests. The explicit Cancel button
		// and the abort signal are the deterministic paths. A view has no decision to make, so
		// its abandoned tab ends the session: nothing awaits `done` there, and only `close`
		// releases the mount — see `abandon`, set once `close` exists.
		const streams = createStreams({});
		let abandon: () => void = () => {};
		// Set once `close` exists: the idle grace for a view whose page never attached.
		let endView: () => void = () => {};

		let stopTicker: () => void = () => {};
		const finish = (result: PlanReviewResult): void => {
			if (settled) return;
			// A round that goes back to Pi — a save, a refine — parks the page: the next ask reuses this tab (891858).
			if ((result.status === "saved" || result.status === "refined") && !viewing) {
				// The round is answered and the page stays. The next round is opened by the ask that
				// reuses this tab, so a caller still holding this promise sees the answer it asked for.
				parked = true;
				round.resolve(result);
				return;
			}
			settled = true;
			parked = false;
			stopTicker();
			// A page still open has no decision to make, so it is told why it stops
			// updating, and its stream is ended with that frame rather than after it.
			streams.end(frameText({ kind: "closed" }));
			round.resolve(result);
		};

		// The file this page renders, and the poll that notices it changing: the watch owns the text
		// the session last announced, which is why nothing here keeps a second copy of it.
		const watch = planWatch({
			read: () => store.read(cwd, plan.path),
			announce: (rev) => announce({ kind: "plan", rev }),
			text: plan.content,
		});
		let savedPlan: StoredPlan | undefined;
		// Set by `onAnswer`; resolved once the HTTP response has flushed,
		// so the caller cannot close the socket before the browser sees the reply.
		let pendingResult: PlanReviewResult | undefined;

		/**
		 * Re-read the plan and return it, announcing the revision when the file moved.
		 *
		 * Named apart from the page build because it writes the state the next save validates
		 * against, so a `GET` does not hide that write inside what looks like a read.
		 */
		const refreshPageText = (): Promise<StoredPlan> =>
			refreshPlan({ store, cwd, path: plan.path }, plan, (content) => watch.notice(content));
		// Set below, once the stream set exists; a page load before that has no
		// reader to announce to and nothing to announce.
		let announce: (frame: ReviewFrame) => void = () => {};
		announce = (frame) => streams.broadcast(frameText({ round: roundId, ...frame }));

		/**
		 * The island for one request: the round's own facts, read at request time.
		 *
		 * `against` names a revision to compare with, which `island.ts` answers with the same marks flipped
		 * onto that text.
		 */
		const page = islandBuilder({
			base: () => base,
			path: () => plan.relativePath,
			planPath: () => plan.path,
			content: async () => (await refreshPageText()).content,
			baseline: () => baseline,
			baselineText: () => baselineText,
			round: () => roundId,
			canApprove: () => canApprove,
			approval: () => approval,
			language: () => language,
		});

		/**
		 * The owner's save decides the review; a draft writes the same list and decides nothing. Both land
		 * through `web-write.ts`, which owns the file and the revision guard.
		 */
		const landed = (next: StoredPlan, count: number): void => {
			savedPlan = next;
			// A comment frame names how many notes the plan now carries: a tab that already lists that
			// many has nothing to fetch, and one that lists fewer re-reads.
			announce({ kind: "comment", count });
		};
		const save = (notes: readonly PlanNote[], rev: string): Promise<SaveResult> =>
			landNotes({ store, cwd, path: plan.path }, rev, notes, landed);
		const draft = (note: PlanNote): Promise<SaveResult> => landDraft({ store, cwd, path: plan.path }, note, landed);
		const discardDrafts = async (): Promise<SaveResult> => {
			const current = await refreshPageText();
			const read = readPlanDocument(current.content);
			if (!read.ok) return { ok: false, status: 400, message: read.error.message };
			const notes = read.document.notes;
			const sent = notes.filter((note) => note.draft !== true);
			if (sent.length === notes.length) return { ok: true, rev: pageRevision(current.content) };
			const written = await savePlanNotes({ store, cwd, path: plan.path, rev: pageRevision(current.content) }, sent);
			if (!written.ok) return written;
			landed(written.plan, sent.length);
			return { ok: true, rev: pageRevision(written.plan.content) };
		};

		// One review, one prefix on the session's server: the id is the review's, so two
		// reviews of two plans (or one plan twice) never share a namespace, and the origin
		// is the session's single port.
		const base = `/plan/${id}`;
		const timer = deps.mountTimer ?? deps.schedule;
		const outcome: MountOutcome = await deps.mount({
			session: deps.session(),
			prefix: base,
			maxBodyBytes: bodyLimit,
			// The mount owns the page's lifetime: streams and in-flight requests both count, and
			// the grace is the navigation allowance a reload or view switch needs. A view that
			// no tab ever attached is still ended by `firstMs`.
			idle: {
				ms: deps.dropGraceMs ?? DROP_GRACE_MS,
				...(viewing ? { firstMs: VIEW_FIRST_IDLE_MS } : {}),
				onIdle: () => (viewing ? endView() : abandon()),
			},
			...(timer === undefined ? {} : { timer }),
			handler: handleRequest,
		});
		if (outcome.kind === "refused") return { kind: "refused", reason: outcome.reason };
		const mount: HttpMount = outcome.mount;
		onMount(mount);
		const port = mount.port;

		const context: ReviewContext = {
			...(deps.theme === undefined ? {} : { theme: deps.theme }),
			caller: (value) => tokens.get(value),
			// Live, not captured: the island reads the same `let`, so a revived round cannot offer what its route refuses.
			canApprove: () => canApprove,
			page,
			save,
			draft,
			discardDrafts,
			onAnswer: (answer, notes, refinement) => {
				// One answer, four doors: a refine closes the page like approve and carries the round's words.
				if (answer === "exit" || savedPlan === undefined) pendingResult = { status: "cancelled" };
				else if (answer === "refined")
					pendingResult = { status: "refined", plan: savedPlan, notes, refinement: refinement ?? "" };
				else pendingResult = { status: answer, plan: savedPlan, notes };
			},
			// The plan's own history, read through the rule that writes it, following the round's own path.
			...revisionReader(() => plan.path),
		};

		/** One request on the review's page. */
		async function handleRequest(request: LoopbackRequest): Promise<LoopbackReply> {
			let result: ServeResponse;
			try {
				result = await handleReviewRequest(context, request.method, request.url, request.headers, request.body);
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
		stopTicker = (deps.tick ?? defaultInterval)(deps.pollMs ?? PLAN_POLL_MS, () => void watch.check());

		const url = `${mount.origin}${base}/?token=${token}`;
		let closed = false;
		let abortHandler: (() => void) | undefined;
		const close = async (): Promise<void> => {
			if (closed) return;
			closed = true;
			if (signal && abortHandler) signal.removeEventListener("abort", abortHandler);
			sessions.delete(session);
			revivable.delete(session);
			finish({ status: "cancelled" });
			stopTicker();
			streams.clear();
			await mount.release();
		};

		const session: PlanReviewSession = {
			url,
			port,
			path: plan.path,
			// Both are read per round: a parked page answers the next ask with the same object.
			get done() {
				return round.promise;
			},
			get parked() {
				return parked;
			},
			close,
		};
		sessions.add(session);
		// Now that `close` exists, an abandoned tab ends a page nobody is waiting on: a view, and a
		// review parked between rounds. A review being answered keeps the old path — its abandonment
		// is a decision, and the caller awaiting `done` closes it.
		abandon = () => (viewing || parked ? void close() : finish({ status: "cancelled" }));
		endView = () => void close();

		const armAbort = (signal: AbortSignal | undefined): void => {
			if (signal === undefined) return;
			abortHandler = (): void => void close();
			if (signal.aborted) void close();
			else signal.addEventListener("abort", abortHandler, { once: true });
		};
		armAbort(signal);

		/**
		 * Answer the next ask about this plan through this page: the model's revision replaces the one
		 * the reader answered, and the tab follows it rather than a second mount opening beside it.
		 */
		const revive = (next: StoredPlan, options_: PlanReviewOptions): void => {
			if (signal !== undefined && abortHandler !== undefined) signal.removeEventListener("abort", abortHandler);
			plan = next;
			canApprove = !viewing && options_.canApprove === true;
			approval = options_.approval;
			language = options_.language;
			baseline = options_.baseline;
			baselineText = options_.baselineText;
			watch.adopt(next.content);
			parked = false;
			round = awaiting();
			savedPlan = undefined;
			pendingResult = undefined;
			armAbort(options_.signal);
			// The count moves before the frame does: this broadcast is what returns the reader's turn.
			roundId += 1;
			announce({ kind: "plan", rev: pageRevision(watch.text()) });
		};
		// A view never parks, and the abort arm above may already have closed this page: neither is named.
		if (!viewing && !closed) revivable.set(session, revive);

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

	const openPaths = (): ReadonlySet<string> => {
		const paths = new Set<string>();
		for (const session of sessions) if (session.path !== undefined) paths.add(session.path);
		return paths;
	};

	/** Whether a parked page is still open on this plan, which is what a publish asks first. */
	const parkedFor = (path: string): boolean => parkedOn(path) !== undefined;

	/**
	 * End a page this session kept open for a plan.
	 *
	 * A parked page outlives the round that parked it, so a decision made afterwards — approving or
	 * cancelling at the screen, leaving plan mode — has to take it down rather than leave a tab
	 * showing "Pi is revising" over a review that is over.
	 */
	const closeFor = async (path: string): Promise<void> => {
		for (const session of [...sessions]) {
			// A view is a read, not that review's tab: the map names what can still be asked.
			if (session.path !== path || !revivable.has(session)) continue;
			await session.close();
		}
	};

	return {
		start,
		openPaths,
		parkedFor,
		closeFor,
		closeAll: async () => {
			await teardown.close("plan", () =>
				Promise.all([...sessions].map((session) => session.close())).then(() => undefined),
			);
		},
	};
}
