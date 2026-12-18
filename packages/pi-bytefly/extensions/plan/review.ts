/**
 * The plan review gate: ask the human about a plan file and return one decision.
 *
 * A review has three presentations — the scrollable TUI screen, a dialog-only
 * editor, and a remote turn's compact editor prompt — and one optional browser
 * server. This module owns the loop that switches between
 * them, so the `plan` tool's `approve` action owns the one lifecycle and only maps the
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
import { readPlanDocument } from "./doc/projections.ts";
import { pageRevision } from "./doc/digest.ts";
import { PlanStore, StoredPlan } from "./plans.ts";
import { SectionDigest } from "./doc/digest.ts";
import { ApprovalEffects } from "./types.ts";
import {
	planReviewDigest,
	planReviewOptions,
	planReviewQuestion,
	parsePlanReviewOption,
	parseSurfaceOption,
	type ReviewSurface,
	refinePrompt,
	surfaceOptions,
	surfaceQuestion,
} from "./render/dialog.ts";
import { PlanViewComponent, type PlanViewAction } from "./render/tui.ts";
import type { NoteDraft } from "./render/note-composer.ts";
import { reviewModel, type ReviewModel } from "./review/model.ts";
import { PlanReviewResult, PlanReviewSession, PlanStart, PlanWebReview } from "./web.ts";

/** A choice from the review screen, with the refinement the screen carried, if any. */
interface PlanReviewChoice {
	action: PlanViewAction;
	refinement?: string;
	/** The section the screen was showing: where a direction typed there is filed. */
	place?: string;
	/** The drafts the screen was holding when it closed: the notes a send carries. */
	drafts?: readonly NoteDraft[];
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
	plans: Pick<PlanStore, "read"> & Partial<Pick<PlanStore, "saveFeedback">>;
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
}

/**
 * How long a remote review waits for its answer. Much longer than a plain dialog's
 * bound, because the human has to read the plan first and a phone is a slow place
 * to do it; the expiry answers keep, never exit, so waiting costs no mode.
 */
export const PLAN_REVIEW_TIMEOUT_MS = 600_000;

/**
 * Ask which surface this plan is reviewed on, before either one opens.
 *
 * The terminal is the answer a dismissal takes, and the answer a client that never saw this
 * question takes: the reader is already in the terminal, so the screen costs no tab and no server,
 * and its own `Esc` is the explicit way to stop. Ending the present on a silence would be a
 * stronger act than the reader asked for.
 */
async function askSurface(ctx: ExtensionToolContext, language: InteractionLanguage): Promise<ReviewSurface> {
	const answer = await ctx.ui.select(surfaceQuestion(language), surfaceOptions(language));
	return parseSurfaceOption(answer ?? "") ?? "terminal";
}

/**
 * Ask for the revision a review should get. An empty editor is not a request, so
 * it answers undefined and the caller keeps planning.
 */
async function askRefinement(ctx: ExtensionToolContext, language: InteractionLanguage): Promise<string | undefined> {
	const answer = (await ctx.ui.editor(refinePrompt(language), ""))?.trim();
	return answer === undefined || answer === "" ? undefined : answer;
}

/**
 * The notes the review screen drew, as a round carries them.
 *
 * A draft is the reader's, not the model's — `briefNotes` leaves it out too — and reading them off the
 * model is what lets a direction typed at the screen travel with what a page said: one channel,
 * whichever surface the reader was last at.
 */
function carried(model: ReviewModel): PlanNote[] {
	return model.notes.map((placed) => placed.note).filter((note) => note.draft !== true);
}

/** A round's paragraph: the direction it carried, then the notes it sent beside it. */
function withNotes(direction: string, notes: readonly PlanNote[]): string {
	const summary = briefNotes(notes);
	return summary === "" ? direction : `${direction}\n\n${summary}`;
}

/**
 * The notes a round carries, from the one list: the plan's sent notes, then the screen's drafts.
 *
 * A draft is the reader's, so a round that sends promotes it (the flag is dropped, which is what
 * `briefNotes` reads) and a round that does not leaves it flagged — an approval is not a send. The
 * screen's list is the drafts it holds now, so one a frame rebuilt or the reader deleted is absent.
 */
function roundNotes(model: ReviewModel, held: readonly NoteDraft[] | undefined, sending: boolean): PlanNote[] {
	const at = new Date().toISOString();
	const drafts = (held ?? [])
		.filter((draft) => draft.place !== "" && draft.body !== "")
		.map((draft) => ({
			at,
			section: draft.place,
			text: draft.body,
			intent: draft.kind,
			...(draft.kind === "refine" ? { scope: "section" as const } : {}),
			...(sending ? {} : { draft: true as const }),
		}));
	return [...carried(model), ...drafts];
}

/**
 * Write the screen's drafts into the plan, so a page reading the same file sees them.
 *
 * One write per change of the list, and a failure is not the reader's to fix: the drafts are still the
 * screen's and ride the round when they send it, so a store that refused one costs nothing but the
 * other surface's view of it. A review handed no writer — a double, a build without a store — keeps
 * them in memory, which is what they were before this write existed.
 */
export function draftWriter(
	plans: Pick<PlanStore, "read"> & Partial<Pick<PlanStore, "saveFeedback">>,
	ctx: ExtensionToolContext,
	current: () => StoredPlan,
): (held: readonly NoteDraft[]) => void {
	return (held) => {
		const write = plans.saveFeedback;
		if (write === undefined) return;
		void (async () => {
			const plan = current();
			const read = readPlanDocument(plan.content);
			if (!read.ok) return;
			// The store replaces the list, and that is what lets a delete stick: the drafts this screen holds
			// now are the drafts the plan has, so one the reader removed is gone on the next open.
			const sent = read.document.notes.filter((note) => note.draft !== true);
			const at = new Date().toISOString();
			const drafts = held
				.filter((draft) => draft.place !== "" && draft.body !== "")
				.map((draft) => ({ at, section: draft.place, text: draft.body, intent: draft.kind, draft: true as const }));
			const notes = [...sent, ...drafts];
			if (JSON.stringify(notes) === JSON.stringify(read.document.notes)) return;
			await write(ctx.cwd, plan.path, notes, { expect: pageRevision(plan.content) });
		})().catch(() => {});
	};
}

/**
 * A direction typed at the screen, as the note every surface writes for one. *
 * `scope: "plan"` is what makes it reach the whole document, and it is what the model reads as
 * `[refine · plan]` — the same line the page's refine composer produces, so one shape reaches the
 * model whichever surface the sentence was typed on.
 */
function directionNote(place: string, text: string): PlanNote {
	return { at: new Date().toISOString(), section: place, text, intent: "refine", scope: "plan" };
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
	onDraft?: (drafts: readonly NoteDraft[]) => void,
): Promise<PlanReviewChoice> {
	const language = dialogLanguage(ctx);
	return askHuman<PlanReviewChoice>(ctx, {
		custom: async () => {
			// What the screen reported rather than decided: the drafts it was holding when it closed. Its
			// keys decide one thing each, and the notes ride the round out.
			let drafts: readonly NoteDraft[] = [];
			// The slot, resolved where the screen is mounted: the registration graph pays for nothing.
			const choice = await ctx.ui.custom<PlanReviewChoice | undefined>(
				(tui, theme, _keybindings, done) =>
					new PlanViewComponent({
						plan,
						model,
						theme,
						onClose: (action, refinement, place) => done({ action, refinement, place }),
						onNotes: (notes) => {
							drafts = notes;
							// Written as it is made, so a page reading the same plan sees it before the round runs.
							onDraft?.(notes);
						},
						requestRender: () => tui.requestRender(),
						// A full-screen overlay owns the terminal: the dock's slot arithmetic is not its input.
						viewportRows: () => tui.terminal?.rows,
						tui,
					}),
				FULL_SCREEN_OVERLAY,
			);
			// A surface may report its drafts with the choice as well, which is how a double stands in for the
			// screen; the live screen reports them through the sink, one whole list per change.
			const reported = choice?.drafts ?? drafts;
			return { ...(choice ?? { action: "keep" }), drafts: reported };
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
		if (!follows && surface === undefined) surface = await askSurface(ctx, dialogLanguage(ctx));
		const choice =
			follows || surface === "browser"
				? { action: "browser" as const }
				: await askPlanReview(
						ctx,
						plan,
						model,
						draftWriter(plans, ctx, () => plan),
					);
		baselines.markReviewed(plan.path, plan.content);

		if (choice.action === "approve")
			return leave({ action: "approve", plan, notes: roundNotes(model, choice.drafts, false) });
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
			// The screen drew the plan's notes, so the round carries them: one channel, and a direction
			// typed here is read beside what a page said. With a place it becomes the `[refine · plan]`
			// note every surface writes; where the plan names no section it stays the sentence it was.
			const notes = roundNotes(model, choice.drafts, true);
			const place = choice.place ?? "";
			if (place === "") return { action: "refine", plan, refinement: withNotes(typed, notes), notes, direction: true };
			const directed = [...notes, directionNote(place, typed)];
			return { action: "refine", plan, refinement: briefNotes(directed), notes: directed, direction: true };
		}
		if (choice.action === "send") {
			// A send is the fourth way a round ends: the notes, and no direction beyond them. With nothing
			// to send it asks for nothing, so the screen comes back rather than the model being told to
			// read a paragraph that does not exist.
			const notes = roundNotes(model, choice.drafts, true);
			const paragraph = briefNotes(notes);
			if (paragraph === "") continue;
			return { action: "refine", plan, refinement: paragraph, notes, direction: false };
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
			// A save with no comments asks for nothing, so it returns to the screen the
			// way an empty refine editor does, instead of reporting a refinement nobody
			// wrote.
			const refinement = briefNotes(result.notes);
			if (!refinement) {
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
		// surface question is not asked a second time inside one present.
		surface = "terminal";
		plan = (await plans.read(ctx.cwd, plan.path)) ?? plan;
	}
}
