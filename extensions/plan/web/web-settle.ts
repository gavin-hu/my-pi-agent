/**
 * The review page's settlement: the three ways a review ends, and the one POST they share.
 *
 * The eighth capability out of the review client's template literal. Every write has the
 * same shape — POST the annotations, read the answer, report it in the status line — and
 * what differs is what the answer means: approve and cancel end the review, while a save
 * hands the comments to the model and leaves the page standing for the revision it asked for.
 *
 * The page owns its flags, its buttons, and its stream; this module owns the rules about
 * them, so it reads through getters and reports changes through the callbacks it is given.
 */

import { pageSource } from "../../../lib/kernel/core/text.ts";

/** What a settlement reads of the page, and the changes it reports. */
export interface SettleDeps {
	/** The path a write goes to, without its query string. */
	token(): string;
	/** The review's mount on the session's server, e.g. `/plan/3f9c21aa`. */
	base(): string;
	role(): string;
	annotations(): readonly { author?: string }[];
	/**
	 * The field notes the page holds: the plan's own plus this tab's, sent with every save so the
	 * store replaces this writer's notes at the rows they name rather than appending twice.
	 */
	notes(): readonly { field: string; index?: number; text: string; author?: string }[];
	/**
	 * The revision this page rendered, which every write posts back.
	 *
	 * The server checks it inside the store's write turn, so a save from a page whose plan
	 * moved is refused instead of landing comments under text nobody read — and one tab's
	 * refetch cannot repair that for another.
	 */
	rev(): string;
	/** Whether the review has already ended, by any of the three routes. */
	settled(): boolean;
	setStatus(text: string, kind?: string): void;
	/**
	 * Re-read the island that replaced this page's, carrying the draft onto it, and say why.
	 *
	 * A conflict is not a dead end any more: the page holds both islands, so the comments and the
	 * open field follow the revision that landed and the reader presses once more.
	 */
	reload(say: string): void;
	/** The draft this tab's work lives in: cleared once the server has it. */
	clearDraft(): void;
	/** The page is no longer dirty: the server has everything this tab wrote. */
	markClean(): void;
	/**
	 * Re-read the island that replaced this page's, carrying the draft onto it, and say why.
	 *
	 * A conflict is not a dead end any more: the page holds both islands, so the comments and the
	 * open field follow the revision that landed and the reader presses once more.
	 */
	reload(say: string): void;
	/**
	 * Record that the save answered and the review is not over.
	 *
	 * The page waits for the revision the model writes next: its stream stays open, its writes are
	 * off, and the frame that carries the new revision turns it back into a review.
	 */
	markParked(): void;
	/** Record how the review ended, stop following it, and stop offering to change it. */
	markSettled(kind: "saved" | "approved" | "closed"): void;
	settleStream(): void;
	lockActions(): void;
	/** Repaint the header chip and the facts. */
	updateState(): void;
	/** Refuse to leave a half-written comment, saying why. */
	confirmNoDraft(): boolean;
	post(url: string, body: unknown): Promise<{ ok: boolean; status: number; body: unknown }>;
	/** A body-less POST, for the close that carries nothing. */
	send(url: string): Promise<unknown>;
	/** What a body-less conflict says, when the server gave no sentence of its own. */
	planMoved: string;
}

/** What a settlement reports back: the flag it set, and whether the page is finished. */
export interface SettleResult {
	outcome: "ok" | "conflict" | "failed";
	reason?: string;
}

/**
 * POST the annotations, and read the answer on both branches.
 *
 * A 409 means the plan moved between this page's last frame and this press. The page re-reads the
 * revision that replaced its own and carries the draft onto it, so the press costs one more press
 * rather than the comments; anything else surfaces the server's own sentence, which is why the
 * body is parsed on both branches rather than only on success.
 */
export function submitAnnotations(
	deps: SettleDeps,
	url: string,
	okText: string,
	failText: string,
	onOk: (() => void) | null,
): Promise<SettleResult> {
	const payload = deps.annotations();
	return deps
		.post(url + "?token=" + encodeURIComponent(deps.token()), {
			annotations: payload,
			notes: deps.notes(),
			rev: deps.rev(),
		})
		.then((result) => {
			if (result.ok) {
				deps.markClean();
				deps.clearDraft();
				deps.setStatus(okText, "saved");
				if (onOk) onOk();
				deps.updateState();
				return { outcome: "ok" as const };
			}
			if (result.status === 409) {
				const body = result.body as { error?: unknown } | null;
				const reason = body && typeof body.error === "string" ? body.error : deps.planMoved;
				deps.setStatus(reason, "error");
				// The island this page rendered is out of date, and this side is the only one that can
				// place the comments it holds onto the revision that landed.
				deps.reload("The plan changed; your comments are kept \u2014 check them, then save again.");
				return { outcome: "conflict" as const, reason };
			}
			const body = result.body as { error?: unknown } | null;
			throw new Error(body && typeof body.error === "string" ? body.error : "server returned " + result.status);
		})
		.catch((error: { message?: string }) => {
			const reason = failText + (error && error.message ? error.message : "");
			deps.setStatus(reason, "error");
			return { outcome: "failed" as const, reason };
		});
}

/**
 * Save the annotations and park the page: the model has the comments, and the tab waits.
 *
 * A save is a round, not an ending. The plan is about to be rewritten from what the reader just
 * sent, and the page is the place to read it, so nothing closes here: the writes go off, the stream
 * stays, and the revision the next `present` broadcasts turns the page back into a review.
 */
export function saveReview(deps: SettleDeps): Promise<SettleResult> | null {
	if (deps.settled()) return null;
	if (deps.confirmNoDraft()) return null;
	deps.setStatus("Saving\u2026");
	return submitAnnotations(
		deps,
		deps.base() + "/api/feedback",
		"Saved \u2014 Pi is revising; this page follows it.",
		"Could not save: ",
		function () {
			deps.markParked();
			deps.lockActions();
		},
	);
}

/** Approve the plan, which finishes the review. */
export function approveReview(deps: SettleDeps): Promise<SettleResult> | null {
	if (deps.settled()) return null;
	deps.setStatus("Approving\u2026");
	return submitAnnotations(
		deps,
		deps.base() + "/api/approve",
		"Approved \u2014 return to Pi to continue.",
		"Could not approve: ",
		function () {
			deps.markSettled("approved");
			deps.settleStream();
			deps.lockActions();
		},
	);
}

/**
 * Close the review without saving: only the owner may, and the page says so while it asks.
 *
 * The close carries no body, so it is the one write that does not go through
 * `submitAnnotations`; its answer is a status line either way, because a tab that closed the
 * review has nothing left to do with a failure.
 */
export function cancelReview(deps: SettleDeps): Promise<void> | null {
	if (deps.role() !== "owner" || deps.settled()) return null;
	if (deps.confirmNoDraft()) return null;
	deps.markSettled("closed");
	// The copy promised a discard, so the tab's draft goes with the review: a later page
	// must not restore comments the reader was told they left behind.
	deps.clearDraft();
	deps.settleStream();
	deps.lockActions();
	deps.setStatus("Closing\u2026");
	deps.updateState();
	return deps
		.send(deps.base() + "/api/cancel?token=" + encodeURIComponent(deps.token()))
		.catch(function () {})
		.then(function () {
			deps.setStatus("Closed \u2014 return to Pi.");
			deps.updateState();
		});
}

/** The settlement rules as source, for the client bundle. */
export const WEB_SETTLE_JS = [submitAnnotations, saveReview, approveReview, cancelReview].map(pageSource).join("\n\n");
