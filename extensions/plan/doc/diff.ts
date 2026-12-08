/**
 * What a review's blocks replaced, from the text the last review showed (pure).
 *
 * A review marks where the plan moved — `blockChangeMarks` answers that with one digest per block,
 * which is all the branch kept — and this answers the other half of the same question: *what did the
 * block say before*? Membership cannot say it (a block that moved matches nothing), so the two texts
 * are compared block by block: an LCS over the product's own block digests, then a run of unmatched
 * blocks on both sides paired in order, because a re-wrapped paragraph and a renamed heading both land
 * as one unmatched block facing one unmatched block.
 *
 * Inside a run, pairing is positional and stops where the shorter side ends: old blocks past the new
 * run's end are deletions, and they travel forward to the first block the plan still has after the run,
 * so a deleted paragraph is drawn above the text it stood before rather than on the last line of the
 * document. A run the plan only added has no old half and says nothing.
 *
 * The cost is one LCS over *blocks*, never over lines: two 2500-block documents would be a matrix this
 * module refuses instead of allocating (`MAX_DIFF_BLOCKS`), and a review that refuses draws today's
 * mark, which is the same answer a baseline with no text gets.
 *
 * Value-only: no host, no filesystem, no terminal.
 */

import { type PlanBlock, planBlocks } from "../blocks.ts";
import { blockDigest, reviewText } from "./digest.ts";

/**
 * Most blocks either side may hold for a pairing to be attempted.
 *
 * The matrix is one byte per cell, so this is 4 MiB at the ceiling; a plan larger than this is past
 * the point where a reader diffs it by block, and the page falls back to the mark it draws today.
 */
export const MAX_DIFF_BLOCKS = 2000;

/** Blocks a reader sees: a blank line is spacing, and both texts break it the same way. */
function drawnBlocks(text: string): PlanBlock[] {
	return planBlocks(reviewText(text)).filter((block) => block.kind !== "blank");
}

/** One block's identity for the comparison: the product's own digest, so the two surfaces agree. */
function digestOf(block: PlanBlock): string {
	return blockDigest(block.lines);
}

/**
 * The longest common subsequence of two digest sequences, as matched index pairs.
 *
 * A direction matrix rather than a width matrix: one byte per cell says which way the traceback
 * turns, which is what keeps the block-level comparison inside a few megabytes.
 */
function commonSubsequence(a: readonly string[], b: readonly string[]): Array<[number, number]> {
	const rows = a.length;
	const cols = b.length;
	const turn = new Uint8Array((rows + 1) * (cols + 1));
	const width = cols + 1;
	const at = (row: number, col: number): number => turn[row * width + col] ?? 0;
	// 1 = take both (equal), 2 = step down in `a`, 3 = step right in `b`.
	let below: number[] = new Array<number>(width).fill(0);
	for (let row = rows - 1; row >= 0; row -= 1) {
		const mine: number[] = new Array<number>(width).fill(0);
		for (let col = cols - 1; col >= 0; col -= 1) {
			if (a[row] === b[col]) {
				mine[col] = (below[col + 1] ?? 0) + 1;
				turn[row * width + col] = 1;
			} else if ((below[col] ?? 0) >= (mine[col + 1] ?? 0)) {
				mine[col] = below[col] ?? 0;
				turn[row * width + col] = 2;
			} else {
				mine[col] = mine[col + 1] ?? 0;
				turn[row * width + col] = 3;
			}
		}
		below = mine;
	}
	const pairs: Array<[number, number]> = [];
	let row = 0;
	let col = 0;
	while (row < rows && col < cols) {
		const direction = at(row, col);
		if (direction === 1) {
			pairs.push([row, col]);
			row += 1;
			col += 1;
		} else if (direction === 2) row += 1;
		else col += 1;
	}
	return pairs;
}

/**
 * The blocks the previous review showed, keyed by the start line of the block that replaced them.
 *
 * Empty when the two texts are the same, when either side is past {@link MAX_DIFF_BLOCKS}, or when
 * there is nothing to pair — a caller reads an empty map as "draw today's mark", never as an error.
 */
export function beforeByBlock(previous: string, current: string): Map<number, PlanBlock[]> {
	const before = new Map<number, PlanBlock[]>();
	if (previous === current) return before;
	const old = drawnBlocks(previous);
	const now = drawnBlocks(current);
	if (old.length === 0 || now.length === 0) return before;
	if (old.length > MAX_DIFF_BLOCKS || now.length > MAX_DIFF_BLOCKS) return before;

	const attach = (target: PlanBlock, from: readonly PlanBlock[]): void => {
		if (from.length === 0) return;
		const list = before.get(target.start) ?? [];
		for (const block of from) list.push(block);
		before.set(target.start, list);
	};

	/** The block that follows a run, which is where a deletion inside it is drawn. */
	const after = (from: number): PlanBlock | undefined => {
		const kept = pairs.find(([, newIndex]) => newIndex >= from);
		return kept === undefined ? undefined : now[kept[1]];
	};

	const pairs = commonSubsequence(old.map(digestOf), now.map(digestOf));
	let oldAt = 0;
	let newAt = 0;
	const flush = (oldUntil: number, newUntil: number): void => {
		const removed = old.slice(oldAt, oldUntil);
		const added = now.slice(newAt, newUntil);
		added.forEach((block, index) => attach(block, removed[index] === undefined ? [] : [removed[index] as PlanBlock]));
		// Deletions past the new run belong before the next block the plan still holds.
		const leftover = removed.slice(added.length);
		if (leftover.length === 0) return;
		const host = added[0] ?? after(newUntil) ?? now[now.length - 1];
		if (host !== undefined) attach(host, leftover);
	};
	for (const [oldIndex, newIndex] of pairs) {
		flush(oldIndex, newIndex);
		oldAt = oldIndex + 1;
		newAt = newIndex + 1;
	}
	flush(old.length, now.length);
	return before;
}
