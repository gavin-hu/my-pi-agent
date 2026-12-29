/**
 * The review's own path to the plan file: the save that writes it, and the poll that notices it moving.
 *
 * An owner's save files the notes the page holds into the plan's ledger, and refuses a file that
 * changed under the page, so a save lands only against the text the person read. The watch is the same
 * question from the other side — has the file moved since this session last announced it — which is why
 * the two live together: one module owns what the review knows about the file it is reviewing.
 *
 * Splitting them out of `web/server.ts` is what leaves that module the session and its sockets, so a change to
 * the note record, the refusal wording or the poll has one file to land in.
 */

import type { PlanNote } from "@gavin-hu/pi-bytefly/lib/record/plans/ledger.ts";
import { NoteRefused, withDraftNote } from "../plan-note.ts";
import { readPlanDocument } from "../doc/projections.ts";
import { pageRevision, reviewText } from "../doc/digest.ts";
import { PlanMovedError, PlanTooLargeError, type PlanReviewStore, type StoredPlan } from "../plans.ts";
import type { SaveResult } from "./route.ts";

/** What a write path reads: the store, and the anchor a save is validated against. */
export interface WriteDeps {
	/** The plan store the notes are written through. */
	store: PlanReviewStore;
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

/** What a landed write tells the session that owns the page: the plan it wrote, and how many notes it holds. */
export type Landed = (plan: StoredPlan, count: number) => void;

/**
 * The page's list as the plan's, and the revision it landed in.
 *
 * The owner's save and a draft share this door and differ in what they hand it: a save posts the list,
 * a draft merges one note into it first (`withDraftNote`). Neither decides anything — settling the round
 * is the caller's, through `landed` — so a draft can write the plan while the review is still the
 * reader's.
 */
export async function landNotes(
	deps: Omit<WriteDeps, "rev">,
	rev: string,
	notes: readonly PlanNote[],
	landed: Landed,
): Promise<SaveResult> {
	const saved = await savePlanNotes({ ...deps, rev }, notes);
	if (!saved.ok) return saved;
	landed(saved.plan, notes.length);
	return { ok: true, rev: pageRevision(saved.plan.content) };
}

/** One draft note stored: the plan's list edited, with the same guard and cap a save takes. */
export async function landDraft(deps: Omit<WriteDeps, "rev">, note: PlanNote, landed: Landed): Promise<SaveResult> {
	const current = await deps.store.read(deps.cwd, deps.path);
	if (!current) return GONE;
	const merged = readPlanDocument(withDraftNote(current.content, note));
	if (!merged.ok) return { ok: false, status: 400, message: merged.error.message };
	const saved = await savePlanNotes({ ...deps, rev: pageRevision(current.content) }, merged.document.notes);
	if (!saved.ok) return saved;
	landed(saved.plan, merged.document.notes.length);
	return { ok: true, rev: pageRevision(saved.plan.content) };
}

/**
 * The plan as it is now, announcing anything that moved under the page: the text a `GET` renders and the
 * one the next save anchors against.
 */
export async function refreshPlan(
	deps: Omit<WriteDeps, "rev">,
	fallback: StoredPlan,
	notice: (content: string) => void,
): Promise<StoredPlan> {
	const current = (await deps.store.read(deps.cwd, deps.path)) ?? fallback;
	notice(current.content);
	return current;
}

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
 * Make these notes the plan's, and report the plan they were written into.
 *
 * The caller decides what a save means (it ends the review); this path only writes, so
 * the decision and the write cannot disagree about which file was saved.
 */
export async function savePlanNotes(deps: WriteDeps, notes: readonly PlanNote[]): Promise<OwnerWrite> {
	const check = await verified(deps);
	if (!check.ok) return check;
	try {
		// The store re-checks the same revision inside its own turn, so a `steps` tick cannot
		// land between the read above and the write below.
		const plan = await deps.store.saveFeedback(deps.cwd, deps.path, notes, { expect: deps.rev });
		return { ok: true, plan };
	} catch (error) {
		return refused(error);
	}
}

/**
 * How often a running review checks the plan file. *
 * One stat and one read of a small markdown file, only while a page is open: a second is fast enough
 * that an edit under an open page reaches it while the reader is still looking, and slow enough to be
 * free.
 */
export const PLAN_POLL_MS = 1000;

/** What a session knows about the file its page is showing. */
export interface PlanWatch {
	/** The body this session last announced: what the page renders, if it is current. */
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
	/** The file the review was opened with, its ledger and all. */
	text: string;
}

export function planWatch(deps: PlanWatchDeps): PlanWatch {
	let current = reviewText(deps.text);
	const notice = (content: string): void => {
		const next = reviewText(content);
		if (next === current) return;
		current = next;
		deps.announce(pageRevision(next));
	};
	return {
		text: () => current,
		adopt: (content) => {
			current = reviewText(content);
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
