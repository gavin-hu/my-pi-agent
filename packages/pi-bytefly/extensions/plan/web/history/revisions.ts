/**
 * The plan's own history, read the way a page can use it.
 *
 * A refine overwrites the plan it replaces — the reviewed artifact has to be the executed one — so
 * what a reader looked at is written beside it as a dotfile (`plan-files.ts`'s `keepRevision`). This
 * module is the read side of that chain and nothing else: the naming rule stays in the module that
 * writes it, the ledger stays stripped by `reviewText`, and the chain is capped by the writer's own
 * `MAX_REVISIONS`, so a reader here never sees a history the store does not keep.
 *
 * Read-only by construction: no member writes, and a plan whose chain was pruned answers the reason
 * rather than an error — a comparison the store no longer holds is a fact about the store.
 */

import { readdir, readFile, stat } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { reviewText, sectionDigests, type SectionDigest } from "../../doc/digest.ts";
import { revisionBaseOf, revisionNumber } from "../../plan-files.ts";

/** One revision a reader can compare against: its id, when it was written, and its size. */
export interface RevisionEntry {
	/** The revision's file name without its dot or extension: `.‹plan›-r001.md` → `‹plan›-r001`. */
	id: string;
	/** When the text was written, as ISO-8601. */
	at: string;
	/** The file's size in bytes, so a reader can see how much moved at a glance. */
	bytes: number;
}

/** A plan's chain, newest first, or why it is empty. */
export interface RevisionChain {
	revs: RevisionEntry[];
	/** The sentence a reader gets instead of a list: no history yet, or a directory that cannot be read. */
	reason?: string;
}

/** One revision's text, ledger stripped, as the diff compares it. */
export interface RevisionText {
	id: string;
	text: string;
}

/**
 * The baseline a comparison draws with: that revision's own digests and words.
 *
 * The island's changed marks are a function of a baseline, so comparing against a revision is the
 * island built as if that revision were what the review had shown — no second diff, and the page's
 * mark means one thing wherever it is drawn.
 */
export function comparedBaseline(picked: RevisionText): { baseline: SectionDigest[]; baselineText: string } {
	return { baseline: sectionDigests(picked.text), baselineText: picked.text };
}

/**
 * The two reads a page's router asks for, bound to the plan the session currently serves.
 *
 * A factory rather than two members written out at the mount: the path is read per request, so a
 * round that re-points the plan cannot leave the page reading the history of the one it left, and
 * the session's own module stays a wiring list rather than a second copy of this rule.
 */
export function revisionReader(planPath: () => string) {
	return {
		revisions: () => readRevisionChain(planPath()),
		revision: (id: string) => readRevisionText(planPath(), id),
	};
}

/** The plan's revisions, newest first. */
export async function readRevisionChain(planPath: string): Promise<RevisionChain> {
	const dir = dirname(planPath);
	let names: string[];
	try {
		names = await readdir(dir);
	} catch {
		return { revs: [], reason: "The plan's directory could not be read." };
	}
	const chain = names.filter((name) => revisionBaseOf(name) === basename(planPath));
	if (chain.length === 0) {
		return {
			revs: [],
			reason: "No earlier revision is kept yet: the first refine of this plan writes one beside it.",
		};
	}
	const revs: RevisionEntry[] = [];
	for (const name of chain.sort((left, right) => revisionNumber(right) - revisionNumber(left))) {
		const info = await stat(join(dir, name)).catch(() => undefined);
		if (info === undefined) continue;
		revs.push({ id: revisionIdOf(name), at: info.mtime.toISOString(), bytes: info.size });
	}
	return { revs };
}

/**
 * One revision's text, as the page's diff sees the plan: the body the island carries, without the
 * machine half — a ledger diff would be the same bytes on both sides and say nothing.
 *
 * The id is matched against the plan's own chain before anything is read, so a request cannot name a
 * file beside the plan that the plan did not write.
 */
export async function readRevisionText(planPath: string, id: string): Promise<RevisionText | undefined> {
	const dir = dirname(planPath);
	const name = `.${id}.md`;
	if (revisionBaseOf(name) !== basename(planPath)) return undefined;
	try {
		const content = await readFile(join(dir, name), "utf-8");
		return { id, text: reviewText(content) };
	} catch {
		return undefined;
	}
}

/** The id a revision's file name carries: the name without its leading dot and extension. */
function revisionIdOf(name: string): string {
	return name.replace(/^\./, "").replace(/\.md$/i, "");
}
