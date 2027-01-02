/**
 * The plan review gate: ask the human about a plan file and return one decision.
 *
 * A review has three presentations — the scrollable TUI screen, a dialog-only
 * editor, and a remote turn's compact editor prompt — and one optional browser
 * server. This module owns the loop that switches between
 * them, so the `plan` tool's `present` action owns the one lifecycle and only maps the
 * returned {@link ReviewDecision} to its own result.
 *
 * It also owns the review baseline: a review marks the content the human was
 * actually shown, never content that was only about to be shown, and the abort
 * signal reaches the browser server so an aborted turn closes it.
 */

import { basename } from "node:path";
import { ExtensionToolContext } from "@earendil-works/pi-coding-agent";
import { messageOf } from "@gavin-hu/pi-bytefly/lib/base/errors.ts";
import {
	askHuman,
	dialogLanguage,
	type InteractionLanguage,
	isRemoteTurn,
} from "@gavin-hu/pi-bytefly/lib/host/interaction.ts";
import { FULL_SCREEN_OVERLAY } from "@gavin-hu/pi-bytefly/lib/surface/tui/frame.ts";
import type { PlanNote } from "@gavin-hu/pi-bytefly/lib/record/plans/ledger.ts";
import { briefNotes, noteKindOf } from "./doc/notes.ts";
import { type PlanFiles, type PlanLedger, type StoredPlan } from "./plans.ts";
import { SectionDigest } from "./doc/digest.ts";
import { ApprovalEffects } from "./types.ts";
import {
	planReviewDigest,
	planReviewOptions,
	planReviewQuestion,
	parsePlanReviewOption,
	type ReviewSurface,
	refinePrompt,
} from "./render/dialog.ts";
import { askReviewSurface } from "./surface-choice.ts";
import { PlanViewComponent, type PlanViewAction } from "./render/tui.ts";
import { reviewModel, type ReviewModel } from "./review/model.ts";
import { PlanReviewResult, PlanReviewSession, PlanStart, PlanWebReview } from "./web/server.ts";

/** A choice from the review screen, with the refinement the screen carried, if any. */
interface PlanReviewChoice {
	action: PlanViewAction;
	refinement?: string;
}

/** What a review decided, and the plan state it decided on. */
/** The revision a browser round published into a page that was already open. */
export interface PublishedRevision {
	/** The revision the page was told about, as `pageRevision` names one. */
	rev: string;
	/** The tab a reader is already in. */
	url: string;
}

export type ReviewDecision =
	| { action: "approve"; plan: StoredPlan; notes: PlanNote[]; published?: PublishedRevision }
	| {
			action: "refine";
			plan: StoredPlan;
			/** The request as one paragraph: the direction the round carried, then the notes it sent. */
			refinement: string;
			notes: PlanNote[];
			/**
			 * True when the round carried a direction to rewrite, not only notes.
			 *
			 * The one shape fact `present` reads: a direction is an instruction, and a round of notes alone
			 * is a list to answer, so the two are handed over in different sentences.
			 */
			direction: boolean;
			/** Set when the round published into a page that was already open. */
			published?: PublishedRevision;
	  }
	| { action: "keep"; plan: StoredPlan }
	/** Leave plan mode without approving; the plan file stays for a later review. */
	| { action: "exit"; plan: StoredPlan }
	/** The reader interrupted the turn, so the review settled nothing. */
	| { action: "interrupt"; plan: StoredPlan };

/** What the previous review showed, so this one can mark what changed. */
export interface ReviewBaselines {
	/** The sections the last review of `path` showed, when this branch has one. */
	reviewed(path: string): SectionDigest[] | undefined;
	/** Remember what a review just showed, as a session entry on this branch. */
	markReviewed(path: string, content: string): void;
	/**
	 * The words that review showed, when this source keeps them beside the digests.
	 *
	 * Optional by design: a baseline counts at section depth without them, and a page handed none
	 * draws today's mark and no diff rather than one it cannot stand behind. The runtime kept by a
	 * session always answers it; only a source built for digests alone (a harness, an earlier build)
	 * does not.
	 */
	shownText?(path: string): string | undefined;
}

/** Everything one review needs: whom to ask, where to ask, and what to compare against. */
export interface ReviewPlanOptions {
	ctx: ExtensionToolContext;
	web: PlanWebReview;
	/** Re-read the plan after a browser review that may have changed it. */
	plans: Pick<PlanFiles, "read"> & Partial<Pick<PlanLedger, "saveFeedback">>;
	baselines: ReviewBaselines;
	plan: StoredPlan;
	/**
	 * What approving will do, so the screen can say it. Absent from a review that
	 * cannot approve — a browser page reached from the screen is comment-only — and
	 * from a caller with no todo list or goal to offer.
	 */
	approval?: ApprovalEffects;
	/**
	 * The body the review draws, when it is not the file's own text: the plan's steps with
	 * their todo rows' progress laid over them. The decision still returns the file, so an
	 * approval and its baseline never read a projected copy.
	 */
	display?: string;
	/** Aborting the turn closes a browser review and returns the plan unapproved. */
	signal?: AbortSignal;
	/** The surface this session remembered for this plan, when it has one. */
	surfaceFor?(path: string): ReviewSurface | undefined;
	/** Remember the surface this session chose for this plan. */
	rememberSurface?(path: string, surface: ReviewSurface): void;
}

/**
 * How long a remote review waits for its answer. Much longer than a plain dialog's
 * bound, because the human has to read the plan first and a phone is a slow place
 * to do it; the expiry answers keep, never exit, so waiting costs no mode.
 */
export const PLAN_REVIEW_TIMEOUT_MS = 600_000;

/**
 * Ask for the revision a review should get. An empty editor is not a request, so
 * it answers undefined and the caller keeps planning.
 */
async function askRefinement(ctx: ExtensionToolContext, language: InteractionLanguage): Promise<string | undefined> {
	const answer = (await ctx.ui.editor(refinePrompt(language), ""))?.trim();
	return answer === undefined || answer === "" ? undefined : answer;
}

/** A round's paragraph: the direction it carried, then the notes it sent beside it. */
function withNotes(direction: string, notes: readonly PlanNote[]): string {
	const summary = briefNotes(notes);
	return summary === "" ? direction : `${direction}\n\n${summary}`;
}

/**
 * Ask the user to review the plan file. The TUI opens the scrollable screen;
 * dialog-capable modes (RPC/WeChat) get the digest and a numbered choice of its
 * four outcomes — approve, keep planning, exit, revise — with an editor only when
 * the human asks to revise.
 */
async function askPlanReview(
	ctx: ExtensionToolContext,
	plan: StoredPlan,
	model: ReviewModel,
): Promise<PlanReviewChoice> {
	const language = dialogLanguage(ctx);
	return askHuman<PlanReviewChoice>(ctx, {
		custom: async () => {
			// The slot, resolved where the screen is mounted: the registration graph pays for nothing.
			const choice = await ctx.ui.custom<PlanReviewChoice | undefined>(
				(tui, theme, _keybindings, done) =>
					new PlanViewComponent({
						plan,
						model,
						theme,
						onClose: (action, refinement) => done({ action, refinement }),
						requestRender: () => tui.requestRender(),
						// A full-screen overlay owns the terminal: the dock's slot arithmetic is not its input.
						viewportRows: () => tui.terminal?.rows,
						tui,
					}),
				FULL_SCREEN_OVERLAY,
			);
			return choice ?? { action: "keep" };
		},
		dialogs: async () => {
			// A dismissed or expired question keeps planning, so a silent human never
			// leaves plan mode by inaction.
			const answer = await ctx.ui.select(planReviewQuestion(language), planReviewOptions(language));
			const outcome = answer === undefined ? undefined : parsePlanReviewOption(answer);
			if (outcome === undefined || outcome === "keep") return { action: "keep" };
			if (outcome !== "revise") return { action: outcome };
			const refinement = await askRefinement(ctx, language);
			return refinement === undefined ? { action: "keep" } : { action: "refine", refinement };
		},
		// The full plan is the artifact under review, so it goes out before the
		// choices, and the digest after it says what is being decided even when the
		// attachment is never opened.
		file: { path: plan.path, name: basename(plan.relativePath) },
		body: model.body,
		note: planReviewDigest(model, language, isRemoteTurn(ctx)),
		timeoutMs: PLAN_REVIEW_TIMEOUT_MS,
	});
}

/** How a browser review may decide, and what to report when it opens. */
export interface BrowserReviewOptions {
	/** Whether the browser may approve the plan (only the `plan` tool's `present` flow). */
	canApprove: boolean;
	/** What approving would do, so the page's dialog names the same consequences the screen does. */
	approval?: ApprovalEffects;
	/** The section digests the previous review showed, for the changed markers. */
	baseline?: SectionDigest[];
	/** The words that review showed, for the half of a moved block the page draws above it. */
	baselineText?: string;
	/** Aborting the turn closes the session as cancelled. */
	signal?: AbortSignal;
	/** Whether this turn is answered from outside the terminal: no tab is opened for one. */
	remote?: boolean;
	/** The chat's language, so the page's own words are the session's. */
	language?: InteractionLanguage;
	/** Called once the server is listening and the browser was opened. */
	onOpened?: (session: PlanReviewSession, published?: PublishedRevision) => void;
	/** Called once when the page is up but no tab opened, with the launcher's reason and the URL. */
	onOpenFailure?: (reason: string, url: string) => void;
}

/** What a browser review answered: its decision, or why no page started to make one. */
export type BrowserReviewRun =
	| { kind: "reviewed"; result: PlanReviewResult; published?: PublishedRevision }
	| { kind: "refused"; reason: string };

/**
 * Open a browser review and wait for its outcome. A refusal carries the reason the page did not
 * start — the mount's own sentence, or the error a deferred import threw — so the caller says what
 * to fix rather than falling back to the screen in silence.
 */
export async function runBrowserReview(
	web: PlanWebReview,
	cwd: string,
	plan: StoredPlan,
	options: BrowserReviewOptions,
): Promise<BrowserReviewRun> {
	if (options.signal?.aborted) return { kind: "reviewed", result: { status: "cancelled" } };
	let started: PlanStart;
	try {
		started = await web.start(cwd, plan, {
			canApprove: options.canApprove,
			...(options.approval === undefined ? {} : { approval: options.approval }),
			baseline: options.baseline,
			...(options.baselineText === undefined ? {} : { baselineText: options.baselineText }),
			signal: options.signal,
			...(options.remote === undefined ? {} : { remote: options.remote }),
			...(options.language === undefined ? {} : { language: options.language }),
			...(options.onOpenFailure === undefined ? {} : { onOpenFailure: options.onOpenFailure }),
		});
	} catch (error) {
		// Only a loader failure reaches here: the lazy seam's import is a throw by nature, and a
		// failure is not a refusal — `serve` refusing the prefix answers the arm below instead.
		return { kind: "refused", reason: messageOf(error) };
	}
	if (started.kind === "refused") return { kind: "refused", reason: started.reason };
	const session = started.session;
	const published = started.revived === undefined ? undefined : { rev: started.revived.rev, url: session.url };
	options.onOpened?.(session, published);
	try {
		return {
			kind: "reviewed",
			result: await session.done,
			...(published === undefined ? {} : { published }),
		};
	} finally {
		// A round that goes back to Pi parks the page — a save and a refine both do: the comments and the
		// direction are the model's to work from, the tab stays where the reader left it, and the next
		// `present` answers through it. Closing here would strand a page that is about to be told the
		// revision, so only a round that ended the review is closed.
		if (session.parked !== true) await session.close();
	}
}

/**
 * Ask the user about `plan` and return the decision. Approve and keep end the
 * review; a refinement is handed back to the model; an interrupt ends the turn
 * the review was asked on; a browser review that is
 * cancelled returns to the screen it was opened from.
 */
export async function reviewPlan(options: ReviewPlanOptions): Promise<ReviewDecision> {
	const { ctx, web, plans, baselines, signal } = options;
	let plan = options.plan;
	/**
	 * Every way off the screen ends the review.
	 *
	 * A page a browser round parked is still open, waiting for a revision; a decision made at the
	 * screen instead is that review's end, so the page goes with it rather than sitting on "Pi is
	 * revising" over a plan nobody is asking about.
	 */
	const leave = async (decision: ReviewDecision): Promise<ReviewDecision> => {
		await web.closeFor(plan.path);
		return decision;
	};
	/**
	 * Where this present is read, once it has been answered.
	 *
	 * Held across the loop rather than re-asked: a round that comes back to the screen — a browser
	 * `Back to Pi`, a save with nothing in it — is the same present continuing, and asking again
	 * would turn one decision into two. A parked page skips the question entirely: it is already
	 * the browser's round, and the ask publishes into it (891858).
	 */
	let surface: ReviewSurface | undefined;
	for (;;) {
		// An aborted turn has nobody left to answer the screen.
		if (signal?.aborted) return leave({ action: "keep", plan });
		// Read the baseline before the screen and mark it after, so what the next
		// review compares against is the content this one actually showed. The words ride
		// with the digests: they are what a moved block is drawn against.
		const baseline = baselines.reviewed(plan.path);
		const baselineText = baselines.shownText?.(plan.path);
		const model = reviewModel({
			content: plan.content,
			...(options.display === undefined ? {} : { display: options.display }),
			...(baseline === undefined ? {} : { baseline }),
			...(options.approval === undefined ? {} : { approval: options.approval }),
		});
		// A page a save parked is a reader waiting for this revision: the ask publishes into it instead
		// of opening a screen they would have to leave to get back to the page they were reading.
		const follows = web.parkedFor(plan.path);
		if (follows) options.rememberSurface?.(plan.path, "browser");
		if (!follows && surface === undefined) {
			surface = options.surfaceFor?.(plan.path) ?? (await askReviewSurface(ctx));
			options.rememberSurface?.(plan.path, surface);
		}
		const choice =
			follows || surface === "browser" ? { action: "browser" as const } : await askPlanReview(ctx, plan, model);
		baselines.markReviewed(plan.path, plan.content);

		if (choice.action === "approve") return leave({ action: "approve", plan, notes: [] });
		if (choice.action === "keep") return leave({ action: "keep", plan });
		if (choice.action === "exit") return leave({ action: "exit", plan });
		// An interrupt ends the turn, so it settles nothing: plan mode stays on and
		// the plan is neither approved nor rewritten.
		if (choice.action === "interrupt") return leave({ action: "interrupt", plan });
		if (choice.action === "refine") {
			const typed = choice.refinement ?? (await askRefinement(ctx, dialogLanguage(ctx)));
			// An empty or cancelled editor returns to the review screen instead of
			// being reported as "not approved".
			if (!typed) continue;
			// A direction typed at the terminal is the round's words, not a ledger note: the web page
			// owns notes, and inventing a note here stamped an instant no file held, so a `write
			// answers` claim naming it was refused.
			return { action: "refine", plan, refinement: typed, notes: [], direction: true };
		}
		// An unrecognized action keeps planning rather than opening a server.
		if (choice.action !== "browser") return { action: "keep", plan };

		const run = await runBrowserReview(web, ctx.cwd, plan, {
			canApprove: true,
			...(options.approval === undefined ? {} : { approval: options.approval }),
			baseline,
			...(baselineText === undefined ? {} : { baselineText }),
			signal,
			remote: isRemoteTurn(ctx),
			language: dialogLanguage(ctx),
			onOpened: (session, published) =>
				ctx.ui.notify(
					published === undefined
						? `Plan review: opened ${session.url}`
						: `Plan review: rev ${published.rev} published to ${published.url}`,
					"info",
				),
			// The tab is the step: if it did not come, the review waits on nobody, so the reason
			// and the address go to the terminal the person is actually at.
			onOpenFailure: (reason, url) =>
				ctx.ui.notify(`Plan review: could not open the browser (${reason}) — open ${url}`, "warning"),
		});
		if (run.kind === "refused") {
			ctx.ui.notify(`Plan review: the browser review server did not start (${run.reason}).`, "error");
			continue;
		}
		const result = run.result;
		if (result.status === "approved") {
			return leave({
				action: "approve",
				plan: result.plan,
				notes: result.notes,
				...(run.published === undefined ? {} : { published: run.published }),
			});
		}
		if (result.status === "saved") {
			// A save with no comments asks for nothing, so it returns to the terminal screen the
			// way an empty refine editor does, instead of reviving a parked page for a round nobody
			// asked for.
			const refinement = briefNotes(result.notes);
			if (!refinement) {
				await web.closeFor(plan.path);
				surface = "terminal";
				options.rememberSurface?.(plan.path, "terminal");
				plan = result.plan;
				continue;
			}
			return {
				action: "refine",
				plan: result.plan,
				refinement,
				notes: result.notes,
				direction: result.notes.some((note) => noteKindOf(note).id === "refine"),
				...(run.published === undefined ? {} : { published: run.published }),
			};
		}
		if (result.status === "refined") {
			// The page's own dialog: the direction is the round's words, not a note about them, so it
			// reaches the model the way a direction typed at the screen does — the paragraph first,
			// then whatever notes the reader wrote beside it.
			return {
				action: "refine",
				plan: result.plan,
				refinement: withNotes(result.refinement, result.notes),
				notes: result.notes,
				direction: true,
				...(run.published === undefined ? {} : { published: run.published }),
			};
		}
		// Cancelled or the tab closed: the file may have been rewritten underneath,
		// so re-read it before showing the screen again, and end any page left for it.
		await web.closeFor(plan.path);
		// Back to Pi is the reader asking for the terminal: the screen is where they land, and the
		// surface question is not asked a second time inside one present or the next.
		surface = "terminal";
		options.rememberSurface?.(plan.path, "terminal");
		plan = (await plans.read(ctx.cwd, plan.path)) ?? plan;
	}
}
