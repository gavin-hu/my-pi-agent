/**
 * The review page's settlement: the three ways a review ends, and the one POST they share.
 *
 * The eighth capability out of the review client's template literal. Every write has the
 * same shape — POST the notes, read the answer, report it in the status line — and what
 * differs is what the answer means: approve and cancel end the review, while a save hands
 * the notes to the model and leaves the page standing for the revision it asked for.
 *
 * The page owns its flags, its buttons, and its stream; this module owns the rules about
 * them, so it reads through getters and reports changes through the callbacks it is given.
 */

import { pageSource } from "@gavin-hu/pi-bytefly/lib/base/page-source.ts";

/**
 * The door a parking write came through: the control that says its own outcome, in its own words, once
 * the round has gone back to Pi.
 */
export type SettleDoor = "save" | "refine";

/** One note as the list compare reads it: the fields a save can change. */
export interface NoteLike {
	at: string;
	section: string;
	text: string;
	quote?: string;
	resolved?: boolean;
	draft?: boolean;
	intent?: string;
	scope?: string;
	outcome?: { state: string; rev?: string; reason?: string };
}

/** One note's identity for an unchanged-list check, independent of field order. */
function noteKey(note: NoteLike): string {
	return JSON.stringify([
		note.at,
		note.section,
		note.text,
		note.quote ?? "",
		note.resolved === true,
		note.draft === true,
		note.intent ?? "",
		note.scope ?? "",
		note.outcome?.state ?? "",
		note.outcome?.rev ?? "",
		note.outcome?.reason ?? "",
	]);
}

/** Whether two note lists say the same thing: a save of an unchanged list asks for nothing. */
export function sameNotes(one: readonly NoteLike[], other: readonly NoteLike[]): boolean {
	if (one.length !== other.length) return false;
	const a = one.map(noteKey).sort();
	const b = other.map(noteKey).sort();
	return a.every((key, index) => key === b[index]);
}

/** What a settlement reads of the page, and the changes it reports. */
export interface SettleDeps {
	/** The path a write goes to, without its query string. */
	token(): string;
	/** The review's mount on the session's server, e.g. `/plan/3f9c21aa`. */
	base(): string;
	role(): string;
	/**
	 * Every note the page holds, sent with every save: the store makes the plan's list this one, so
	 * what the reader deleted here is deleted there.
	 */
	notes(): readonly NoteLike[];
	/** The island's own notes, so a save with nothing changed asks for nothing. */
	islandNotes?(): readonly NoteLike[];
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
	 * A parking door landed: it says its own outcome, and the server's sentence rides its tooltip and the
	 * announce region.
	 *
	 * A success is not a state, so it does not go to the line: the chip has already turned to `working ·
	 * with Pi`, and the reader's question — did mine land — is asked on the control they pressed.
	 */
	confirm(door: SettleDoor, sentence: string): void;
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
	 * Record that the save answered and the review is not over.
	 *
	 * The page waits for the revision the model writes next: its stream stays open, its writes are
	 * off, and the frame that carries the new revision turns it back into a review.
	 */
	markParked(): void;
	/** Record how the review ended, stop following it, and stop offering to change it. */
	markSettled(kind: "saved" | "approved" | "closed"): void;
	/**
	 * Whether a door's request is in flight: the page has asked and no answer has come.
	 *
	 * A second press would post the same write twice, and a keyboard is not a disabled button, so
	 * every door asks this before it starts.
	 */
	asking(): boolean;
	/**
	 * Whether the round is Pi's: a save or a refine parked the page and the revision has not arrived.
	 *
	 * A different fact from `asking` and the same answer to a door — the reader's turn is not theirs to
	 * use — which is why the two are asked together and counted separately.
	 */
	parked(): boolean;
	/** Paint the ask and take the verbs off — the state a door is in between its press and its answer. */
	ask(text: string): void;
	/**
	 * Hand the verbs back under the page's caps, saying why when there is a reason.
	 *
	 * Every outcome ends here, a success included: a page that leaves a verb off is a page a reader
	 * cannot act on, and only the failure path used to hand them back (#1738).
	 */
	handBack(say?: string): void;
	settleStream(): void;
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
 * Whether the reader's turn is not theirs to use: an ask in flight, or a round that went back to Pi.
 *
 * The one predicate every door reads, so a verb a reader can press and a door the keyboard reaches
 * cannot disagree about when the page is busy — and so a new state cannot be added to one and
 * forgotten in the other.
 */
export function busy(deps: SettleDeps): boolean {
	return deps.settled() || deps.asking() || deps.parked();
}

/**
 * POST the notes, and read the answer on both branches.
 *
 * A 409 means the plan moved between this page's last frame and this press. The page re-reads the
 * revision that replaced its own and carries the draft onto it, so the press costs one more press
 * rather than the comments; anything else surfaces the server's own sentence, which is why the
 * body is parsed on both branches rather than only on success.
 */
export function submitNotes(
	deps: SettleDeps,
	url: string,
	okText: string,
	failText: string,
	onOk: (() => void) | null,
	direction?: string,
	door?: SettleDoor,
): Promise<SettleResult> {
	return deps
		.post(url + "?token=" + encodeURIComponent(deps.token()), {
			// Sending promotes drafts: the list replaces the plan's, and a `draft` flag in it would
			// leave the note unsent. Every other field rides as the page holds it.
			notes: deps.notes().map((note) => {
				const sent: Record<string, unknown> = { ...note };
				delete sent.draft;
				return sent;
			}),
			rev: deps.rev(),
			// A refine's words ride the same body: one parse on the server, and the notes it settles
			// are written before the direction is answered.
			...(direction === undefined ? {} : { refinement: direction }),
		})
		.then((result) => {
			if (result.ok) {
				deps.markClean();
				deps.clearDraft();
				// The ask is over, so the verbs come back here rather than at the parking: a save parks the
				// page, and one handed back after that would be handed back under `parked` and never come
				// back at all — the latch #1738 found.
				deps.handBack();
				// The revision the write landed in, when the server names one: the page prints it, so
				// "did my note land" is a fact a reader can compare with the header rather than a feeling.
				const body = result.body as { rev?: unknown } | null;
				const rev = body && typeof body.rev === "string" ? body.rev : undefined;
				const said = rev === undefined ? okText : okText.replace("{rev}", rev);
				// A round that goes back to Pi confirms on the door that was pressed; a review that ends
				// states itself in the line, because the line is the last thing that page says.
				if (door === undefined) deps.setStatus(said, "saved");
				else deps.confirm(door, said);
				if (onOk) onOk();
				deps.updateState();
				return { outcome: "ok" as const };
			}
			if (result.status === 409) {
				const body = result.body as { error?: unknown } | null;
				const reason = body && typeof body.error === "string" ? body.error : deps.planMoved;
				// A conflict is a refusal like any other: the verbs come back before the island is
				// re-read, because the page asks the reader to press again and the press has to land.
				deps.handBack(reason);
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
			// Nothing was settled before the request, so a failure is the page's verbs coming back
			// rather than a write to undo (#1700: this used to paint and leave the flags alone).
			deps.handBack(reason);
			return { outcome: "failed" as const, reason };
		});
}

/**
 * Save the notes and park the page: the model has them, and the tab waits.
 *
 * A save is a round, not an ending. The plan is about to be rewritten from what the reader just
 * sent, and the page is the place to read it, so nothing closes here: the writes go off, the stream
 * stays, and the revision the next `present` broadcasts turns the page back into a review. Its
 * success confirms on the door that was pressed rather than in the line, because a save that lands
 * is not a state — the chip already says whose the round is.
 */
export function saveReview(deps: SettleDeps): Promise<SettleResult> | null {
	if (busy(deps)) return null;
	if (deps.confirmNoDraft()) return null;
	const notes = deps.notes();
	const drafting = notes.some(function (note) {
		return note.draft === true;
	});
	const island = deps.islandNotes?.();
	if (!drafting && island !== undefined && sameNotes(notes, island)) {
		deps.setStatus("Nothing to save.", "info");
		return null;
	}
	deps.ask("Saving\u2026");
	return submitNotes(
		deps,
		deps.base() + "/api/feedback",
		"Filed into rev {rev} \u2014 Pi is revising; this page follows it.",
		"Could not save: ",
		function () {
			deps.markParked();
		},
		undefined,
		"save",
	);
}

/**
 * Refine the plan from the dialog's words: the round goes back to Pi with its direction, and the
 * comments typed on the way are written first — the route settles them before it answers.
 *
 * A refine parks like a save, because it is answered like one: the model rewrites the plan and the
 * next `present` publishes that revision into this tab. Nothing is settled here and the stream stays
 * — a page that closed it could never receive the revision it now waits for (891858).
 */
export function refineReview(deps: SettleDeps, words: string): Promise<SettleResult> | null {
	if (busy(deps)) return null;
	const direction = words.trim();
	if (direction === "") return null;
	deps.ask("Refining\u2026");
	return submitNotes(
		deps,
		deps.base() + "/api/refine",
		"Refined \u2014 Pi is revising; this page follows it.",
		"Could not refine: ",
		function () {
			deps.markParked();
		},
		direction,
		"refine",
	);
}

/** Approve the plan, which finishes the review. */
export function approveReview(deps: SettleDeps): Promise<SettleResult> | null {
	if (busy(deps)) return null;
	deps.ask("Approving\u2026");
	return submitNotes(
		deps,
		deps.base() + "/api/approve",
		"Approved \u2014 return to Pi to continue.",
		"Could not approve: ",
		function () {
			deps.markSettled("approved");
			deps.settleStream();
		},
	);
}

/**
 * Close the review without saving: only the owner may, and the page says so while it asks.
 *
 * The close carries no body, so it is the one write that does not go through `submitNotes` — and it
 * is the write that must not be believed before it is answered. The copy promised a discarded draft,
 * so the draft goes when the server says the review closed, and the review flag, the stream and the
 * locked verbs go with it. A dropped request leaves the page exactly as it was: a review, with its
 * draft, its stream and its round, and its verbs handed back with the reason (#1700).
 */
export function cancelReview(deps: SettleDeps): Promise<void> | null {
	// A parked page is the one state this door stays open in: the round is Pi's, and the reader saying
	// "nothing is coming" is the only way out of a tab whose revision never lands (891858).
	if (deps.role() !== "owner" || deps.settled() || deps.asking()) return null;
	if (deps.confirmNoDraft()) return null;
	deps.ask("Closing\u2026");
	return deps
		.send(deps.base() + "/api/cancel?token=" + encodeURIComponent(deps.token()))
		.then((answer) => {
			// The one body-less write still has an answer, and a refusal is a failure like any other:
			// the review did not close, so nothing here may say it did.
			const sent = answer as { ok?: boolean; status?: number } | null;
			if (sent && sent.ok === false) throw new Error("server returned " + String(sent.status));
			deps.markSettled("closed");
			deps.clearDraft();
			deps.settleStream();
			deps.setStatus("Closed \u2014 return to Pi.");
			deps.updateState();
		})
		.catch((error: { message?: string }) => {
			deps.handBack("Could not close: " + (error && error.message ? error.message : ""));
		});
}

/** The settlement rules as source, for the client bundle. */
export const WEB_SETTLE_JS = [
	busy,
	noteKey,
	sameNotes,
	submitNotes,
	saveReview,
	approveReview,
	refineReview,
	cancelReview,
]
	.map(pageSource)
	.join("\n\n");
