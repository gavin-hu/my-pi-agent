/**
 * The review's reader facade: one object over the base-ref, snapshot and file-text readers.
 *
 * The snapshot is what git says a scope changes, computed once per scope and repository state.
 * `file-browse` reads a scope the page asks for on every request; a review needs the same list
 * plus one fingerprint of it, because a write names the snapshot it rendered and a mismatch is
 * refused. The readers cache each successful snapshot and the base-ref answer behind cheap state
 * fingerprints (`state.ts`), so status, page routes, comment writes, sends and close reuse one
 * diff walk until a ref, the index or a worktree file actually moves. Everything here is
 * read-only and never throws: a non-repository, a missing base, or a failed git call answers
 * with the sentence the page prints.
 *
 * The pieces live beside this module — `model.ts` for the shapes and sentences, `base.ts` for
 * base resolution, `snapshot.ts` for the diff walk and its cache, `text.ts` for one file's
 * text — and this file keeps the public surface at one address.
 */

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { createExecRunner, insideRepository, type RunGit } from "@gavin-hu/pi-bytefly/lib/host/git/index.ts";
import { createBaseRef } from "./base.ts";
import type { DiffSide } from "./modes.ts";
import type { ReviewReader, ReviewReaderOptions, TextOutcome } from "./model.ts";
import { createSnapshotReader } from "./snapshot.ts";
import { createReviewState } from "./state.ts";
import { readSideText } from "./text.ts";

export type {
	BaseOutcome,
	ReviewFile,
	ReviewReader,
	ReviewReaderOptions,
	ReviewSnapshot,
	SnapshotOutcome,
	TextOutcome,
} from "./model.ts";
export {
	MAX_DIFF_BYTES,
	NO_BASE,
	NO_COMMITS,
	NO_PARENT,
	NO_TEXT,
	NOT_A_REPOSITORY,
	baseTooLong,
	baseUnresolved,
	noCommonAncestor,
	noSuchSide,
	notOnSide,
} from "./model.ts";
export { parseNameStatusZ } from "./snapshot.ts";

/** A reader over an injected git seam: what a suite drives. */
export function createReviewReaderFrom(run: RunGit, root: string, options: ReviewReaderOptions = {}): ReviewReader {
	const context = Math.max(0, options.context ?? 3);
	const maxLines = Math.max(1, options.maxLines ?? 4000);
	const maxFiles = Math.max(1, options.maxFiles ?? 200);
	const maxFileBytes = options.maxFileBytes ?? 1024 * 1024;
	const width = Math.max(1, options.width ?? 12);
	/** Outside a repository, or told `fromGit: false`: answer as a non-repository with no git spawn. */
	const outside = (): boolean => options.repo?.fromGit === false || !insideRepository(root);
	const state = createReviewState(run, root);
	const baseRef = createBaseRef({ run, root, configured: options.base ?? "", outside, state });
	const snapshot = createSnapshotReader({
		run,
		root,
		state,
		outside,
		context,
		maxLines,
		maxFiles,
		maxFileBytes,
		width,
	});
	const text = (rel: string, side: DiffSide): Promise<TextOutcome> =>
		readSideText({ run, root, maxFileBytes, maxLines, outside }, rel, side);
	return { baseRef, text, snapshot };
}

/** The reader a page holds: the host's `exec` behind the shared seam. */
export function createReviewReader(
	pi: Pick<ExtensionAPI, "exec">,
	root: string,
	options: ReviewReaderOptions = {},
): ReviewReader {
	const run: RunGit = createExecRunner(pi, { timeoutMs: options.timeoutMs ?? 4000 });
	return createReviewReaderFrom(run, root, options);
}
