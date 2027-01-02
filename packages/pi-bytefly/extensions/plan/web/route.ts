/**
 * The route contract browser plan review serves: the running context a route reads,
 * what a settle answers, and the shape a route row declares.
 *
 * The dispatcher (`web-router.ts`) owns the guards and the owner routes (`web-routes-owner.ts`)
 * compose what happens after them, so the contract they share is a leaf both import and neither
 * owns — a route file can be read without the router's table, and the table can be read without
 * the route bodies.
 */

import type { PlanNote } from "@gavin-hu/pi-bytefly/lib/record/plans/note.ts";
import type { ServeResponse } from "@gavin-hu/pi-bytefly/lib/surface/http/index.ts";
import type { ReviewCaller, ReviewRole } from "../types.ts";
import type { RevisionChain, RevisionText } from "./history/revisions.ts";
import type { ReviewPageData } from "./web-page.ts";

/**
 * What a save callback reports back: the revision the notes were filed into.
 *
 * The revision is the answer, not a courtesy: a page states `Filed into rev 9f8e`, and an id a reader
 * can compare with the header's is what makes "did my note land" a fact rather than a feeling.
 */
export type SaveResult = { ok: true; rev: string } | { ok: false; status: number; message: string };

/** Everything the router needs from the running session. */
export interface ReviewContext {
	/** The session's live Pi theme setting, read for each `/theme.js` request. */
	theme?: () => string | undefined;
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
	/**
	 * Drop the drafts this review stored in the plan, keeping the notes already sent.
	 *
	 * A draft is written when the reader makes it; leaving without saving discards what they
	 * typed, so the plan must lose the same drafts the tab clears.
	 */
	discardDrafts: () => Promise<SaveResult>;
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
