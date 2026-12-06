/**
 * The review's one write path, over the plan store.
 *
 * An owner's save decides the review and returns to Pi. It writes markers through the one
 * codec (`feedback.ts`) and refuses a file that changed under the page, so a save lands
 * only against the text the person read.
 *
 * Splitting it out of `web.ts` is what leaves that module the session and its sockets:
 * every request that writes the plan comes through here, so a change to the marker
 * grammar or to the refusal wording has one file to land in.
 */

import type { PlanAnnotation } from "../feedback.ts";
import { FieldNoteRefused, type FieldNote } from "../field-note.ts";
import { pageRevision } from "../doc/digest.ts";
import { PlanMovedError, PlanTooLargeError, type PlanStore, type StoredPlan } from "../plans.ts";

/** What a write path reads: the store, and the anchor a save is validated against. */
export interface WriteDeps {
	/** The plan store the markers are written through. */
	store: PlanStore;
	/** The directory the store resolves its paths against. */
	cwd: string;
	/** The plan's path, as the store knows it. */
	path: string;
	/**
	 * The revision the page rendered, as the island named it. The store hashes the file
	 * inside its per-plan queue and refuses a different one with `409`: the comments would
	 * otherwise land beside text nobody read, and a `steps` tick could land between a check
	 * made here and the write.
	 */
	rev: string;
}

/** An owner's save: the plan as it was written, or why it was refused. */
export type OwnerWrite = { ok: true; plan: StoredPlan } | { ok: false; status: number; message: string };

/** The file is gone: the page's plan was removed under it. */
const GONE = { ok: false, status: 404, message: "The plan file is gone." } as const;

/**
 * How one store write's refusal is answered.
 *
 * Every refusal but one is about the request: a page whose plan moved reloads and reviews
 * again (`409`), a save too large to store is the reader's (`413`), and anything else is
 * ours (`500`). The message always comes from the store, so the page says what happened
 * rather than "Internal error".
 */
function refused(error: unknown): { ok: false; status: number; message: string } {
	const message = error instanceof Error ? error.message : String(error);
	if (error instanceof PlanMovedError) return { ok: false, status: 409, message };
	// A note the plan cannot show is the request's fault, which is why the writer carries its own
	// status rather than being reported as ours.
	if (error instanceof FieldNoteRefused) return { ok: false, status: error.status, message };
	return { ok: false, status: error instanceof PlanTooLargeError ? 413 : 500, message };
}

/**
 * The file as it is now, when it is still the revision this page rendered.
 *
 * Asked here as well as inside the store's turn: the store's `expect` closes the window a
 * `steps` tick could use, and this answers the same question for every store — including a
 * caller's own — so the guarantee never depends on an implementation honouring it.
 */
async function verified(
	deps: WriteDeps,
): Promise<{ ok: true; plan: StoredPlan } | { ok: false; status: number; message: string }> {
	const current = await deps.store.read(deps.cwd, deps.path);
	if (!current) return GONE;
	if (pageRevision(current.content) !== deps.rev) {
		return refused(new PlanMovedError());
	}
	return { ok: true, plan: current };
}

/**
 * Save the owner's comments and report the plan they were written into.
 *
 * The caller decides what a save means (it ends the review); this path only writes, so
 * the decision and the write cannot disagree about which file was saved.
 */
export async function saveOwnerAnnotations(
	deps: WriteDeps,
	annotations: readonly PlanAnnotation[],
	notes: readonly FieldNote[] = [],
): Promise<OwnerWrite> {
	const check = await verified(deps);
	if (!check.ok) return check;
	try {
		// The store re-checks the same revision inside its own turn, so a `steps` tick cannot
		// land between the read above and the write below.
		const plan = await deps.store.saveFeedback(deps.cwd, deps.path, [...annotations], {
			expect: deps.rev,
			...(notes.length === 0 ? {} : { notes }),
		});
		return { ok: true, plan };
	} catch (error) {
		return refused(error);
	}
}
