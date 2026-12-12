/**
 * `codebase.review` in the shared `bytefly.json`, falling back to the old
 * `code-review` section when the document names no such block.
 *
 * The base a review compares against and the caps its page reads. A repository
 * whose default branch is not detectable names it once here; the numbers are
 * the same three the browse block's diff page takes, under the same names, because
 * they mean the same thing.
 */

import { loadConfigSection } from "@gavin-hu/pi-bytefly/lib/host/config.ts";
import { clampInteger, cleanString } from "@gavin-hu/pi-bytefly/lib/base/value.ts";
import { codebaseBlock } from "../config.ts";

export interface ReviewConfig {
	/** The ref a `base` review compares against; `""` detects one. */
	base: string;
	/** Unified context lines around each hunk. */
	diffContext: number;
	/** Rendered diff lines per file before truncation. */
	maxDiffLines: number;
	/** Changed files one page renders; the rest are counted, not drawn. */
	maxFiles: number;
}

/** Every key at its default: detect the base, three lines of context, 4 000 lines, 200 files. */
export const DEFAULT_REVIEW_CONFIG: ReviewConfig = {
	base: "",
	diffContext: 3,
	maxDiffLines: 4000,
	maxFiles: 200,
};

/** Validate and clamp a raw config object over the defaults. */
export function normalizeReviewConfig(
	raw: Record<string, unknown> | undefined,
	base: ReviewConfig = DEFAULT_REVIEW_CONFIG,
): ReviewConfig {
	if (!raw) return base;
	const configured = cleanString(raw.base, base.base);
	return {
		// Kept whole: the reader owns the bound and names a ref that is too long, where a cut
		// here would quietly resolve to a different branch and say nothing about it.
		base: configured,
		diffContext: clampInteger(raw.diffContext, base.diffContext, 0, 100),
		maxDiffLines: clampInteger(raw.maxDiffLines, base.maxDiffLines, 1, 1_000_000),
		maxFiles: clampInteger(raw.maxFiles, base.maxFiles, 1, 10_000),
	};
}

/** Load the effective config for a working directory. */
export function loadReviewConfig(cwd: string, agentDir?: string): ReviewConfig {
	const block = codebaseBlock("review", cwd, agentDir);
	// Key by key: a key the `codebase.review` block names wins, and every key it omits is still
	// read from the old `code-review` section, then from the defaults.
	return loadConfigSection(
		cwd,
		"code-review",
		DEFAULT_REVIEW_CONFIG,
		(raw, base) => normalizeReviewConfig({ ...raw, ...block }, base),
		{ ...(agentDir === undefined ? {} : { agentDir }) },
	);
}
