/**
 * The session's review page: opening it, reading it, and the comments it sent.
 *
 * One page per session, like `/browse`: a second `/review` reports the address
 * rather than replacing a review somebody is reading, and re-scoping is allowed while
 * the page holds nothing a replacement would destroy — no draft, no mark. Sent comments
 * are the session's already, so they never hold a scope change. The sent comments live in
 * the door's ledger, recorded on the session branch, so closing the page, a reload, `/resume`
 * or a `/tree` jump never takes the model's copy away — they are the one thing the review
 * hands over.
 */

import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { type Launch, openPageFor } from "@gavin-hu/pi-bytefly/lib/surface/browser.ts";
import type { RepoHint } from "@gavin-hu/pi-bytefly/lib/host/git/index.ts";
import type { MountOutcome, MountSpec } from "@gavin-hu/pi-bytefly/lib/surface/http/mount.ts";
import { loadServeConfig } from "@gavin-hu/pi-bytefly/lib/host/serve-config.ts";
import { loadReviewConfig } from "../config/review.ts";
import { type ReviewPreset, type ReviewScope, sameScope, scopeLabel } from "../diff/scope.ts";
import { createPageHolder, heldReview } from "../page/holder.ts";
import type { PageHolder, ReviewPart } from "../page/types.ts";
import { closeSharedCodePage, codeWorkspacePages, finishSharedCodePage, workspaceRoot } from "../page/workspace.ts";
import { createReviewCurrent } from "../transport/review/current.ts";
import { resolveOpening } from "../transport/review/opening.ts";
import { scopeRefusal, scopeWork } from "../diff/scope-work.ts";
import { createReviewLedger, type ReviewLedger } from "./ledger.ts";
import { createReviewStore } from "./store.ts";
import type { ReviewComment } from "./types.ts";
import { plural } from "@gavin-hu/pi-bytefly/lib/base/text.ts";

/** What a review page is showing, as a tool or a command reports it. */
export interface ReviewStatus {
	url?: string;
	/** The comparison the page is on, when one is open. */
	scope?: ReviewScope;
	/** The preset that names it, when a preset does. */
	preset?: ReviewPreset;
	label: string;
	files: number;
	comments: number;
	/** Comments written on the page and not sent yet. */
	drafts: number;
	sent: number;
	reviewed: number;
	/** Why the page has no diff, when the snapshot it read failed; absent when it has one. */
	problem?: string;
}

/** What opening the page answered. */
export type OpenOutcome =
	| { kind: "open"; status: ReviewStatus; problem?: string }
	| { kind: "refused"; reason: string };

/** The page a session holds. */
export interface ReviewSession {
	/** Open the page, or report the one already open. */
	open(input: { scope?: string; from?: string; to?: string }, ctx: ExtensionContext): Promise<OpenOutcome>;
	/** What the page shows, reading the tree once. */
	status(): Promise<ReviewStatus>;
	/** Every comment a reviewer sent this branch, oldest first. */
	sent(): ReadonlyArray<ReviewComment>;
	/**
	 * The page's half of this session: one store and one reader, so a page mounted before anyone ran
	 * `/review` reads the same review as the `/review` that runs afterwards.
	 */
	part(): ReviewPart;
	/** Release the page; idempotent. */
	close(): Promise<void>;
}

export interface ReviewSessionDeps {
	/** The session's one page, shared with the tree's door. */
	page?: PageHolder;
	/** Test seam: skip git readers outside a repository or when a suite says so. */
	repo?: RepoHint;
	pi: Pick<ExtensionAPI, "exec" | "events">;
	ctx: ExtensionContext;
	/** A tab opener a case drives instead of the OS launcher. */
	open?: (url: string) => void;
	/** A launcher that fails, so a case sees the notice. */
	launch?: Launch;
	/** The mount seam a case replaces instead of asking the session's server. */
	mount?: (spec: MountSpec) => Promise<MountOutcome>;
	/** The token and id generator, for a case. */
	mint?: () => string;
	/** Wall-clock seam, for a case. */
	now?: () => number;
	/** The branch-persisted handoff the door owns; absent keeps this session's ledger in memory. */
	ledger?: ReviewLedger;
}

/** The page lifecycle for one session. */
export function createReviewSession(deps: ReviewSessionDeps): ReviewSession {
	const { ctx } = deps;
	const sessionId = ctx.sessionManager.getSessionId();
	/** The session's page: the entry passes one, and a session built alone gets its own. */
	const pages: PageHolder = deps.page ?? createPageHolder();
	const clock = deps.now ?? (() => Date.now());
	/** The handoff the door records on the branch, or this session's own when built alone. */
	const ledger = deps.ledger ?? createReviewLedger();
	/** The review's state, which outlives a mount: closing the page drops it, the session ends it. */
	const store = createReviewStore({
		...(deps.mint === undefined ? {} : { mint: deps.mint }),
		now: clock,
	});
	/** The root, reader and page as one request reads them — a worktree switch moves the root. */
	const current = createReviewCurrent({
		store,
		exec: deps.pi,
		config: loadReviewConfig(ctx.cwd),
		cwd: () => ctx.cwd,
		...(deps.repo === undefined ? {} : { repo: deps.repo }),
	});

	/**
	 * The half a mounted page reads, which this session is whether or not a door asked for it.
	 *
	 * The page may have been opened by `/browse` and gain its diff from a request, so this is a
	 * function rather than a value built where the page is mounted: `ledger` moves, and the queue the
	 * door keeps has to see the send that moved it. One value, though, because the page rebuilds its
	 * diff's handler when the part it reads changes, and a fresh object per request would rebuild it
	 * per request.
	 */
	let held: ReviewPart | undefined;
	const part = (): ReviewPart =>
		(held ??= {
			store,
			current,
			onSent: (comments: ReadonlyArray<ReviewComment>, id: string) => {
				ledger.recordSend(id, comments, clock());
			},
		});
	// A session built apart from its door — a suite, a command double — still gives its page its
	// half. The door's seam can create a session, so it is never replaced by one already created.
	if (pages.review() === undefined) pages.attachReview(heldReview(part()));

	/** A page end that is not a release drops the review's store too. */
	pages.onPageEnd((reason) => {
		if (reason !== "release") store.close();
	});

	/** The status of the page, or of a session with none. */
	const describe = async (): Promise<ReviewStatus> => {
		// The session's page, whether this door opened it or a browser asked for the diff first; the
		// diff's half is read off the page.
		const mounted = pages.current();
		const diff = mounted?.review;
		const openReview = diff?.store.current();
		const base: ReviewStatus = {
			...(mounted === undefined ? {} : { url: mounted.url }),
			...(openReview === undefined ? {} : { scope: openReview.scope }),
			...(openReview?.preset === undefined ? {} : { preset: openReview.preset }),
			label: "",
			files: 0,
			comments: openReview?.review?.comments.length ?? 0,
			drafts: openReview?.review?.comments.filter((comment) => comment.state === "draft").length ?? 0,
			sent: ledger.sent().length,
			reviewed: openReview?.review?.reviewed.length ?? 0,
		};
		if (diff === undefined) return base;
		const outcome = await diff.snapshot();
		if (outcome.kind !== "snapshot") return { ...base, problem: outcome.message };
		return {
			...base,
			label: outcome.snapshot.label,
			files: outcome.snapshot.files.length,
		};
	};

	/** Put the page in front of the person, or name the address to paste. */
	const openTab = async (url: string): Promise<void> => {
		const { autoOpen } = loadServeConfig(ctx.cwd);
		openPageFor(ctx, url, {
			label: "review",
			autoOpen,
			...(deps.open === undefined ? {} : { open: deps.open }),
			...(deps.launch === undefined ? {} : { launch: deps.launch }),
		});
	};

	/** End the review: the one close `/review stop`, the session's end and an abandoned page share. */
	const closePage = async (): Promise<void> => {
		// One close for the session's page, shared with the tree's door: `/browse stop` and
		// `/review stop` end the same thing, which is what one address means. The holder
		// runs every door's cleanup, so the page and the store do not outlive the close.
		await pages.stop("stop");
	};

	return {
		async open(input) {
			const { repo } = current.place();
			const scope = await resolveOpening(current, input);
			if (scope.kind === "refused") {
				ctx.ui.notify(`review: ${scope.reason}`, "error");
				return { kind: "refused", reason: scope.reason };
			}

			// The store's page: a browser that asked `/code/review` itself has already minted one, and
			// replacing it here would drop whatever it was given.
			const held = store.current();
			const previousToken = held?.token;
			const address = pages.current()?.url;
			if (held !== undefined) {
				if (sameScope(held.scope, scope.scope)) {
					ctx.ui.notify(`review: ${address ?? "open"} (already open)`, "info");
					if (address !== undefined) await openTab(address);
					return { kind: "open", status: await describe() };
				}
				if (held.review !== undefined) {
					// The sentence this notice prints names the marks that diff still holds: a file the tree
					// moved away leaves a mark the page cannot show, so it must not refuse the switch either.
					await current.pruneMarks(held);
					const work = scopeWork(held.review);
					if (work.drafts + work.marks > 0) {
						// The address is appended here rather than at each door, so a notice, a tool's
						// failure text and a page's 409 cannot disagree about where the reader still is.
						const still = address === undefined ? "" : ` — still open at ${address}`;
						const reason = `${scopeRefusal(held.review, scopeLabel(held.scope))}${still}`;
						ctx.ui.notify(`review: ${reason}`, "error");
						return { kind: "refused", reason };
					}
				}
			}

			const { requestMount } = await import("@gavin-hu/pi-bytefly/lib/surface/http/mount.ts");
			// A tree page left alive by a replaced session cannot serve this session's review seam:
			// close it before mounting this session's page, which belongs to the review.
			if (pages.current() === undefined) await closeSharedCodePage(current.place().root);
			// The session's one page: `/browse` may have opened it already, and this opening then joins
			// it instead of claiming an address the socket has taken.
			const outcome = await pages.ensure({
				root: current.place().root,
				cwd: ctx.cwd,
				session: sessionId,
				mount: deps.mount ?? ((spec) => requestMount(deps.pi, spec)),
			});
			if (outcome.kind === "refused") {
				ctx.ui.notify(`review: ${outcome.reason}`, "error");
				return { kind: "refused", reason: outcome.reason };
			}
			const page = outcome.page;
			// A page this session opened through `/browse` may have been registered as a shared
			// tree page; a review makes it this session's, so a replacement session cannot adopt it.
			const shared = codeWorkspacePages().get(workspaceRoot(page.root));
			if (shared !== undefined && shared.value.page === page) await finishSharedCodePage(shared, "stop");
			// The page reads this session's half off the seam both doors share, so it is here whether
			// the tree or the diff claimed the address; a page without one is a wiring fault.
			const diff = page.review;
			if (diff === undefined) {
				ctx.ui.notify("review: the page could not be given its diff", "error");
				return { kind: "refused", reason: "the page could not be given its diff" };
			}
			// The mount only routes; the page this opening names is minted by the seam's one rule.
			// The old review's tabs end with the comparison they read; the shared page stays up so a
			// tree tab beside them is not disconnected by a scope change.
			if (previousToken !== undefined) diff.retire(previousToken);
			await current.openPage(scope.scope, scope.preset);
			const status = await describe();
			const url = page.url;
			// The page's own reason, so a base that cannot be used is named here rather than only
			// behind the address: the sentence is the whole point of asking git for it.
			const problem = status.problem;
			ctx.ui.notify(
				problem === undefined
					? `review: ${repo} vs ${status.label} — ${plural(status.files, "file")}`
					: `review: ${repo} — ${problem}`,
				problem === undefined ? "info" : "warning",
			);
			ctx.ui.notify(`review: ${url}`, "info");
			await openTab(url);
			return { kind: "open", status, ...(problem === undefined ? {} : { problem }) };
		},
		status: describe,
		sent: () => ledger.sent(),
		part,
		close: closePage,
	};
}
