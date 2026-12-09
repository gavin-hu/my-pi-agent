/**
 * The review's own path to the plan file: the save that writes it, and the poll that notices it moving.
 *
 * An owner's save writes markers through the one codec (`feedback.ts`) and refuses a file that changed
 * under the page, so a save lands only against the text the person read. The watch is the same question
 * from the other side — has the file moved since this session last announced it — which is why the two
 * live together: one module owns what the review knows about the file it is reviewing.
 *
 * Splitting them out of `web.ts` is what leaves that module the session and its sockets, so a change to
 * the marker grammar, the refusal wording or the poll has one file to land in.
 */

import { type PlanAnnotation, stripFeedback } from "../feedback.ts";
import { NoteRefused } from "../plan-note.ts";
import type { PlanNote } from "../ledger.ts";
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
	if (error instanceof NoteRefused) return { ok: false, status: error.status, message };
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
	notes: readonly PlanNote[] = [],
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

/**
 * How often a running review checks the plan file.
 *
 * One stat and one read of a small markdown file, only while a page is open: a second is fast enough
 * that an edit under an open page reaches it while the reader is still looking, and slow enough to be
 * free.
 */
export const PLAN_POLL_MS = 1000;

/** What a session knows about the file its page is showing. */
export interface PlanWatch {
	/** The stripped text this session last announced: what the page renders, if it is current. */
	text(): string;
	/** Adopt the text of a page load, saying nothing: a load is not news. */
	adopt(content: string): void;
	/** Adopt a text, and announce the revision when it moved. */
	notice(content: string): void;
	/** Read the plan once, adopting and announcing whatever it holds. */
	check(): Promise<void>;
}

/** What the watch reads and reports. */
export interface PlanWatchDeps {
	/** Read the plan this review serves, or nothing when it is gone. */
	read(): Promise<StoredPlan | undefined>;
	/** Tell every open page the revision that replaced the one it rendered. */
	announce(rev: string): void;
	/** The text the review was opened with, markers and all. */
	text: string;
}

export function planWatch(deps: PlanWatchDeps): PlanWatch {
	let current = stripFeedback(deps.text);
	const notice = (content: string): void => {
		const next = stripFeedback(content);
		if (next === current) return;
		current = next;
		deps.announce(pageRevision(next));
	};
	return {
		text: () => current,
		adopt: (content) => {
			current = stripFeedback(content);
		},
		notice,
		check: async () => {
			const file = await deps.read();
			// A deleted plan is no news rather than a failure: the page keeps what it rendered, and
			// the save's own check is what answers a plan that is gone.
			if (file) notice(file.content);
		},
	};
}
