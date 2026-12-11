/**
 * Shared types for the plan-mode extension.
 */

import { Lazy } from "../../lib/host/lazy.ts";
import type { PlanNote } from "./ledger.ts";
import { SectionDigest } from "./doc/digest.ts";
import { PlanAction } from "./runtime.ts";

export type { PlanAction };

/**
 * The five modules the plan entry reaches only from a call, one loader each.
 *
 * `runtime.ts` builds the record and is the only place any of the four `import()` literals
 * appears; every other site calls `.get()` on the loader it was handed, so a module deferred
 * from several places is evaluated once per session rather than once per site.
 */
export interface PlanDeferred {
	/** The write helpers: the atomic write, the revision chain, and the store's own removal. */
	planFiles: Lazy<typeof import("./plan-files.ts")>;
	/** The schema-2 rules: composing a first write, and stamping an approval into one. */
	planCompose: Lazy<typeof import("./plan-compose.ts")>;
	/** The one reader of a plan file's shape: the store's lane, and the close that rewrites one. */
	planFile: Lazy<typeof import("./plan-file.ts")>;
	/** The pruning passes, and the sentence a person's pass prints. */
	prune: Lazy<typeof import("./prune.ts")>;
	/** The store's directory, resolved by the one body every owner shares. */
	storePaths: Lazy<typeof import("../../lib/record/store/store-paths.ts")>;
	/** The section's leaves: the store's bound, and the model's entry door. */
	planConfig: Lazy<typeof import("./config.ts")>;
}

/**
 * Who is looking at a plan page: the session that opened it (`owner`, the only
 * role that can approve), or a reader who opened it to read (`viewer`, who may
 * write nothing).
 *
 * The router's role check is what refuses a viewer every write route: no route's
 * access is `viewer`, so the page's own surface is the only thing a view needs to
 * omit — nothing here guards it a second time.
 */
export type ReviewRole = "owner" | "viewer";

/** What a review token names: the role its holder may act as. */
export interface ReviewCaller {
	role: ReviewRole;
}

/**
 * One frame on the review's event stream: a page re-reads the island, or the review is over.
 *
 * The payload carries the fact that decides whether there is anything to fetch — `rev` for a
 * plan frame, `count` for a comment frame — so a page that already holds it does nothing. The
 * frame never carries plan text: the island stays the one contract (`web-payload.ts`).
 */
export interface ReviewFrame {
	kind: "comment" | "plan" | "closed";
	/** The revision the page should now render: a plan frame's news. */
	rev?: string;
	/** How many comments the plan now carries: a comment frame's news. */
	count?: number;
}

/**
 * Persisted (custom entry) grant: the person allowed the model's `enter` for this session.
 *
 * Its own entry rather than a field on {@link PlanModeEntry}: that one is a snapshot the branch
 * keeps only the last of, so every mode toggle would have to restate a grant it does not own.
 */
export interface PlanEnterConsentEntry {
	allow: "session";
}

/** Persisted (custom entry) plan-mode state. */
export interface PlanModeEntry {
	enabled: boolean;
	/**
	 * Tools plan mode hid when it turned on, so a later disable can restore them.
	 * Persisted with the branch so a `/tree` restore adopts the right list.
	 */
	removed?: string[];
}

/**
 * What approving a plan will do, so the review screen can say it before the human
 * answers `y/N`: the steps that approval seeds into the todo list, and whether it
 * finalizes the session goal from the plan. `approve` owns both facts, because it owns
 * the seed and the goal; the screen only draws them.
 */
export interface ApprovalEffects {
	/** Steps this approval seeds into the todo list; 0 when the plan has none. */
	steps: number;
	/** Whether approving records or updates the session goal from the plan. */
	setsGoal: boolean;
}

/**
 * Persisted (custom entry) approving answer for one plan: the words the person said yes to.
 *
 * Written by `present` when the answer is approve, and the only thing `approve` signs. An empty
 * `sections` list is the signature being spent: the branch keeps the fact rather than deleting it,
 * so a replay reaches the same answer a live session does.
 */
export interface PresentedEntry {
	/** Resolved path of the plan file the person approved. */
	path: string;
	/** One digest per heading section, as the file read when the answer was given. */
	sections: SectionDigest[];
}

/** Persisted (custom entry) review baseline for one plan. */
export interface ReviewBaselineEntry {
	/** Resolved path of the plan file the review showed. */
	path: string;
	/** One digest per heading section, in document order. */
	sections: SectionDigest[];
	/**
	 * The plan's words as that review showed them, so the next review can draw what moved.
	 *
	 * The digests say *where* it changed and this says *what it said before*, which no digest can
	 * answer: `plans.ts` keeps the file's revisions for the same reason, but a revision is the text a
	 * *write* replaced, while a page shows a text a person *read* — and a plan refined twice before the
	 * page opens has two revisions and one reader. Absent on a baseline an earlier build wrote, and on
	 * a plan too large to copy into the branch; a review then draws no diff rather than a wrong one.
	 */
	text?: string;
}

/**
 * What one approval put into the todo list, so the next approval can replace it.
 *
 * A plan refined after it was approved is approved again, and the list still holds the
 * items seeded the first time. Their texts are the only record of which items came from
 * this plan, so a re-approval keeps them to recognise — and replace — its own leftovers
 * without touching an item the user was already tracking.
 */
export interface SeededStepsEntry {
	/** Resolved path of the approved plan file. */
	path: string;
	/** The step texts the approval appended, in order. */
	steps: string[];
}

/** Structured result carried in the `plan` tool's `details` for `action: "enter"`. */
export interface EnterPlanModeDetails {
	/** The verb this result answers, so a renderer reads the result instead of the call. */
	action: "enter";
	/** Whether the user agreed to enter plan mode. */
	entered: boolean;
	/** True when plan mode was already enabled before this call. */
	already?: boolean;
	/** True when no interactive UI was available to confirm. */
	unavailable?: boolean;
}

/** Structured result carried in the `plan` tool's `details` for `action: "write"`. */
export interface WritePlanDetails {
	/** The verb this result answers. */
	action: "write";
	/** Absolute path of the written plan file. */
	path: string;
	/** How the path is shown: `~`-shortened, since plans live outside the project. */
	relativePath: string;
	/** Size of the written plan in bytes. */
	bytes: number;
}

/**
 * What a review settled, in one field.
 *
 * Five booleans said this before — `approved`, `refined`, `cancelled`, `interrupted`, `signOwed` — and
 * four of them were the same question asked four ways: which of five things happened. One field cannot
 * be true twice, so a reader never has to decide which flag wins.
 */
export type PresentAnswer = "approved" | "refined" | "kept" | "cancelled" | "interrupted";

/** A precondition that stopped the ask before anyone answered: which one, and the sentence it earns. */
export interface PresentRefusal {
	reason: "over-cap" | "no-ui";
	message: string;
}

/** Structured result carried in the `plan` tool's `details` for `action: "present"`. */
export interface PresentDetails {
	/** The verb this result answers. */
	action: "present";
	/** What the review settled; absent when a precondition stopped the ask, which `refusal` says. */
	answer?: PresentAnswer;
	/** True when the answer was an approval: the sign is owed, and `approve` is the verb that writes it. */
	signed?: boolean;
	/** Why no review was held, when one was not — the reason, and the sentence the caller reads. */
	refusal?: PresentRefusal;
	/** The plan the review showed, read from its file. */
	plan: string;
	/** Absolute path of the reviewed plan file. */
	planPath?: string;
	/** How the path is shown: `~`-shortened. */
	relativePath?: string;
	/** The refinement the person typed, when the answer is `refined`. */
	refinement?: string;
	/** Notes the review carried when it approved or requested a refinement. */
	notes?: PlanNote[];
	/**
	 * Set when this ask went into a page that was already open, and the revision it published there.
	 *
	 * A published revision is not an opened page: the reader never left, the address they were reading
	 * is the one the model was told about, and the transcript says so in one line.
	 */
	published?: { rev: string; url: string };
}

/** Structured result carried in the `plan` tool's `details` for `action: "approve"`. */
export interface ApproveDetails {
	/** The verb this result answers. */
	action: "approve";
	/** This verb has one outcome, so the field states it rather than repeats a branch. */
	approved: true;
	/** The plan as the signature left it, read back from its file. */
	plan: string;
	/** Absolute path of the signed plan file. */
	planPath?: string;
	/** How the path is shown: `~`-shortened. */
	relativePath?: string;
	/** Notes the review carried when the person approved. */
	notes?: PlanNote[];
}

/** Structured result carried in the `plan` tool's `details` for `action: "cancel"`. */
export interface CancelPlanModeDetails {
	/** The verb this result answers. */
	action: "cancel";
	/** True when plan mode was on and has now been turned off. */
	cancelled: boolean;
}

/**
 * A refused call: the reason, and the verb it named. It carries no `action`
 * field on purpose — a refusal has none of that verb's state to report, and the
 * absent discriminant is what tells a renderer it is looking at a rejection.
 */
export interface RefusedPlanDetails {
	/** The verb the call named, or `unknown` when it named none of the five. */
	refused: PlanAction | "unknown";
	/** Why the call was refused, as the model reads it. */
	error: string;
}

/**
 * What the `plan` tool's result carries: one of the five verbs, told apart by
 * `action`, or a refusal that carried no state at all.
 *
 * The details name their own verb so a renderer draws the result it was given
 * rather than re-reading the call's arguments, which a resumed transcript may
 * no longer spell the same way. A details block recorded before the fold has no
 * `action` at all, and a refusal never reaches the per-verb renderers; both take
 * the same fallback.
 */
export type PlanDetails =
	| EnterPlanModeDetails
	| WritePlanDetails
	| PresentDetails
	| ApproveDetails
	| CancelPlanModeDetails
	| RefusedPlanDetails;
