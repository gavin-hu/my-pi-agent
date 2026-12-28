/**
 * The session's review page: opening it, reading it, and the comments it sent.
 *
 * One page per session, like `/browse`: a second `/review` reports the address
 * rather than replacing a review somebody is reading, and re-scoping is allowed while
 * the page holds nothing a replacement would destroy — no draft, no mark. Sent comments
 * are the session's already, so they never hold a scope change. The sent comments live
 * beside the page, so closing it or a reload does not take the model's copy away — they
 * are the one thing the review hands over.
 */

import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { type Launch, openPageFor } from "@gavin-hu/pi-bytefly/lib/surface/browser.ts";
import type { RepoHint } from "@gavin-hu/pi-bytefly/lib/host/git/index.ts";
import type { MountOutcome, MountSpec } from "@gavin-hu/pi-bytefly/lib/surface/http/mount.ts";
import { loadServeConfig } from "@gavin-hu/pi-bytefly/lib/host/serve-config.ts";
import { loadReviewConfig } from "../config/review.ts";
import { NO_BASE } from "../diff/read.ts";
import {
	NO_COMPARISON,
	parsePreset,
	parseSide,
	resolveComparison,
	type ReviewPreset,
	type ReviewScope,
	sameScope,
	scopeLabel,
} from "../diff/scope.ts";
import { createPageHolder } from "../doors/holder.ts";
import { heldReview, type Page, type PageHolder, type ReviewPart } from "../page/types.ts";
import { createReviewCurrent } from "../transport/review/current.ts";
import { scopeRefusal, scopeWork } from "../diff/scope-work.ts";
import { createReviewStore, type ReviewComment } from "./store.ts";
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
	/** Every comment a reviewer sent this session, oldest first. */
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
	/** Told after a send, so the session reads the comments at its next turn. */
	onSent?: (sent: ReadonlyArray<ReviewComment>, id: string) => void;
	/** The mount seam a case replaces instead of asking the session's server. */
	mount?: (spec: MountSpec) => Promise<MountOutcome>;
	/** The token and id generator, for a case. */
	mint?: () => string;
	/** Wall-clock seam, for a case. */
	now?: () => number;
}

/** The diff's half of the session's page: what this session reads of it. */
type ReviewDiff = NonNullable<Page["review"]> & { url: string };

/** The page lifecycle for one session. */
export function createReviewSession(deps: ReviewSessionDeps): ReviewSession {
	const { ctx } = deps;
	const sessionId = ctx.sessionManager.getSessionId();
	/** The session's page: the entry passes one, and a session built alone gets its own. */
	const pages: PageHolder = deps.page ?? createPageHolder();
	let running: ReviewDiff | undefined;
	let sent: ReviewComment[] = [];
	/** The review's state, which outlives a mount: closing the page drops it, the session ends it. */
	const store = createReviewStore({
		...(deps.mint === undefined ? {} : { mint: deps.mint }),
		...(deps.now === undefined ? {} : { now: deps.now }),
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
	 * function rather than a value built where the page is mounted: `sent` moves, and the queue the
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
				sent = [...sent, ...comments];
				deps.onSent?.(comments, id);
			},
		});
	// A session built apart from its door — a suite, a command double — still gives its page its
	// half. The door's seam can create a session, so it is never replaced by one already created.
	if (pages.review() === undefined) pages.attachReview(heldReview(part()));

	/** Clear the diff's own handle on any end of the shared page; a review stop also drops the store. */
	pages.onPageEnd((reason) => {
		running = undefined;
		if (reason !== "release") store.close();
	});

	/** The status of the page, or of a session with none. */
	const describe = async (): Promise<ReviewStatus> => {
		// The session's page, whether this door opened it or a browser asked for the diff first; the
		// diff's half is read off the page when this door holds no handle of its own.
		const mounted = pages.current();
		const page = running ?? mounted;
		const diff = running ?? mounted?.review;
		const held = diff?.store.current();
		const base: ReviewStatus = {
			...(page === undefined ? {} : { url: page.url }),
			...(held === undefined ? {} : { scope: held.scope }),
			...(held?.preset === undefined ? {} : { preset: held.preset }),
			label: "",
			files: 0,
			comments: held?.review?.comments.length ?? 0,
			drafts: held?.review?.comments.filter((comment) => comment.state === "draft").length ?? 0,
			sent: sent.length,
			reviewed: held?.review?.reviewed.length ?? 0,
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
		// runs every door's cleanup, so `running` and the store do not outlive the close.
		await pages.stop("stop");
	};

	/**
	 * The comparison an open names: a preset's pair, or the pair its two words spell.
	 *
	 * A preset's left end is the repository's default branch, so `change` and `branch` follow
	 * whatever a project lands on. A pair defaults its right end to HEAD and its left to that
	 * same branch, so `{ to: "index" }` is the change as staged so far without a second
	 * vocabulary; a pair that reads one side twice is refused before a page is minted.
	 */
	const resolveScope = async (
		input: { scope?: string; from?: string; to?: string },
		preset: ReviewPreset | undefined,
	): Promise<{ kind: "scope"; scope: ReviewScope; preset?: ReviewPreset } | { kind: "refused"; reason: string }> => {
		if (input.scope !== undefined && preset === undefined)
			return { kind: "refused", reason: `"${input.scope}" is not a comparison this page offers` };
		const from = parseSide(input.from);
		const to = parseSide(input.to);
		let defaultRef: string | undefined;
		if (preset !== undefined || from === undefined) {
			const answered = await current.reader().baseRef();
			if (answered.kind === "failed") return { kind: "refused", reason: answered.message };
			defaultRef = answered.ref;
		}
		// One rule for both doors, in `resolveComparison`: a bare open is the whole change and says so,
		// and a pair a reader typed is honoured as typed and named when it equals a preset (#1640).
		const asked = resolveComparison(
			{
				...(preset === undefined ? {} : { preset }),
				...(from === undefined ? {} : { from }),
				...(to === undefined ? {} : { to }),
			},
			defaultRef,
		);
		if (asked.kind === "no-base") return { kind: "refused", reason: NO_BASE };
		if (asked.kind === "compares-nothing") return { kind: "refused", reason: NO_COMPARISON };
		return {
			kind: "scope",
			scope: asked.scope,
			...(asked.preset === undefined ? {} : { preset: asked.preset }),
		};
	};

	return {
		async open(input) {
			const { repo } = current.place();
			const named = parsePreset(input.scope);
			const scope = await resolveScope(input, named);
			if (scope.kind === "refused") {
				ctx.ui.notify(`review: ${scope.reason}`, "error");
				return { kind: "refused", reason: scope.reason };
			}

			// The store's page, not this door's handle: a browser that asked `/code/review` itself has
			// already minted one, and replacing it here would drop whatever it was given.
			const held = store.current();
			const address = running?.url ?? pages.current()?.url;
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
				await running?.close();
				running = undefined;
			}

			const { requestMount } = await import("@gavin-hu/pi-bytefly/lib/surface/http/mount.ts");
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
			// The page reads this session's half off the seam both doors share, so it is here whether
			// the tree or the diff claimed the address; a page without one is a wiring fault.
			const diff = page.review;
			if (diff === undefined) {
				ctx.ui.notify("review: the page could not be given its diff", "error");
				return { kind: "refused", reason: "the page could not be given its diff" };
			}
			// The address is read from the page, not captured: the comparison this opening names is
			// minted below, and an address taken before it would name the bare page.
			running = {
				...diff,
				get url() {
					return page.url;
				},
			};
			// The mount only routes; the page this opening names is minted by the seam's one rule.
			await current.openPage(scope.scope, scope.preset);
			const status = await describe();
			// The page's own reason, so a base that cannot be used is named here rather than only
			// behind the address: the sentence is the whole point of asking git for it.
			const problem = status.problem;
			ctx.ui.notify(
				problem === undefined
					? `review: ${repo} vs ${status.label} — ${plural(status.files, "file")}`
					: `review: ${repo} — ${problem}`,
				problem === undefined ? "info" : "warning",
			);
			ctx.ui.notify(`review: ${running.url}`, "info");
			await openTab(running.url);
			return { kind: "open", status, ...(problem === undefined ? {} : { problem }) };
		},
		status: describe,
		sent: () => sent,
		part,
		close: closePage,
	};
}
