/**
 * The review reader's public shapes and sentences: what a snapshot, a side, and a snapshot read
 * answer, and the words a scope with no answer prints.
 *
 * Types, constants and sentence builders only, over the comparison vocabulary — so the page
 * contract and the reader's collaborators can import them without reaching an implementation.
 */

import type { RepoHint } from "@gavin-hu/pi-bytefly/lib/host/git/index.ts";
import type { DiffSide } from "./modes.ts";
import type { DiffLine } from "./parse.ts";
import { MAX_BASE_LENGTH, type ReviewScope } from "./scope.ts";

/** One changed file in a snapshot. */
export interface ReviewFile {
	/** Root-relative, posix-style path. */
	rel: string;
	/**
	 * The rename's source path on the comparison's from side, when git detected one: the path is
	 * listed under its destination in `rel`, while the old text lives under this one.
	 */
	oldRel?: string;
	/** The one status letter the rail draws: `M`, `A`, `D`, `R`, `?`. */
	status: string;
	/** Added lines in the diff shown. */
	add: number;
	/** Removed lines in the diff shown. */
	del: number;
	/** The parsed diff, capped at `maxLines`. */
	lines: DiffLine[];
	/** A binary change, which has no text diff. */
	binary: boolean;
	/**
	 * True when the file is unmerged in this comparison, so git answered with a combined diff or
	 * with `* Unmerged path` rather than two sides: there are no rows to draw and the page says so.
	 */
	unmerged?: boolean;
	/** True when `maxLines` cut the diff short. */
	truncated: boolean;
}

/** One scope read at one moment. */
export interface ReviewSnapshot {
	scope: ReviewScope;
	/** What the page names the comparison by, e.g. `origin/main...HEAD` or `index → working tree`. */
	label: string;
	/** The short sha of the left end, when it names a revision; display only. */
	fromSha?: string;
	/** The short sha of the right end, when it names a revision; display only. */
	toSha?: string;
	files: ReviewFile[];
	/** Changed files the cap left out. */
	omitted: number;
	insertions: number;
	deletions: number;
	/** What a write names to prove it rendered this exact diff. */
	fingerprint: string;
}

/** A snapshot, or the sentence that says why there is none. */
export type SnapshotOutcome = { kind: "snapshot"; snapshot: ReviewSnapshot } | { kind: "failed"; message: string };

/** A whole file as context lines, or the sentence that says why it has no text to show. */
export type TextOutcome =
	| {
			kind: "text";
			lines: DiffLine[];
			binary: boolean;
			truncated: boolean;
			/** The file's whole line count, or nothing when `maxFileBytes` cut the read. */
			totalLines?: number;
	  }
	| { kind: "failed"; message: string };

/**
 * The ref a `base` review compares against, or the sentence naming why there is none.
 *
 * The fault is part of the answer because the three faults owe different sentences: a
 * repository with no default branch has a key to set, and a configured ref that does not
 * resolve has one to correct.
 */
export type BaseOutcome = { kind: "ref"; ref: string } | { kind: "failed"; message: string };

/** The reader a page holds for one root. */
export interface ReviewReader {
	/** The ref a `base` review compares against, or the sentence naming the fault. */
	baseRef(): Promise<BaseOutcome>;
	/**
	 * One path's whole text **on one side of the comparison**, as context lines — both gutter numbers the
	 * same — capped by `maxFileBytes` and `maxLines`. The whole-file mode's reader, and no second one.
	 *
	 * The side is the point: the tree is a read of the checkout, while the index and a revision are
	 * `git show` of that path on that side, so a panel never shows a version the diff was not talking
	 * about. A side that does not carry the path answers `failed` — a sentence the page prints while it
	 * draws the other side, because a deleted file is a side and not an error.
	 */
	text(rel: string, side: DiffSide): Promise<TextOutcome>;
	/** Read one comparison, resolving whichever sides name git state. */
	snapshot(scope: ReviewScope): Promise<SnapshotOutcome>;
}

export interface ReviewReaderOptions {
	/** What the caller already knows about repository presence; `fromGit: false` skips git. */
	repo?: RepoHint;
	/** The configured base ref, before detection. */
	base?: string;
	/** Unified context lines; default 3. */
	context?: number;
	/** Rendered diff lines per file; default 4 000. */
	maxLines?: number;
	/** Changed files read; default 200. */
	maxFiles?: number;
	/** Bytes read from an untracked file; default 1 MiB. */
	maxFileBytes?: number;
	/** Per-call git timeout in ms; default 4 000. */
	timeoutMs?: number;
	/** Per-call read width; default 12. */
	width?: number;
}

/** Sentences a scope with no answer prints. */
export const NOT_A_REPOSITORY = "the working directory is not a git repository";
export const NO_COMMITS = "this repository has no commits yet";
export const NO_PARENT = "HEAD has no parent commit to review";
export const NO_BASE = 'no base branch found — set "base" in the bytefly.json code-review section';
export const NO_TEXT = "that file could not be read — it may have been deleted";

/** Ceiling on one file's diff output read from git; default rendered limit is 4 000 lines. */
export const MAX_DIFF_BYTES = 8 * 1024 * 1024;

/** The sentence a side that does not carry the path owes, named so a reader knows which side. */
export function notOnSide(side: DiffSide): string {
	if (side.kind === "index") return "that file is not in the index";
	if (side.kind === "tree") return NO_TEXT;
	return `that file is not in ${side.ref}`;
}

/** The sentence a configured ref that does not resolve owes, so the key is not blamed for nothing. */
export function baseUnresolved(ref: string): string {
	return `the code-review base "${ref}" does not resolve — check that key in bytefly.json`;
}

/** The sentence one side of a comparison owes when git cannot read it. */
export function noSuchSide(ref: string): string {
	return `the comparison names "${ref}", which this repository does not have`;
}

/** The sentence two revisions owe when their histories share no ancestor to compare from. */
export function noCommonAncestor(from: string, to: string): string {
	return `"${from}" and "${to}" share no commit to compare from`;
}

/** The sentence a configured ref past the bound owes; it names the length, not 200 characters of ref. */
export function baseTooLong(length: number): string {
	return `the code-review base is ${length} characters; the longest accepted is ${MAX_BASE_LENGTH}`;
}
