/**
 * Which run an ask makes: the card's own check, and nothing it can reuse.
 *
 * A review proves the card, and the landing proves the repository — so the green path is one
 * command: the contract's `verify`. What used to run before it, the repository's size gates, was a
 * classifier rather than evidence: its one job was the sentence that blames the tree instead of the
 * card. That sentence is now bought on the failing path, by `board.gate`, where a reader needs it.
 *
 * The second answer here is reuse. A run is evidence about a *tree and a command*: two asks about the
 * same commit and the same command are the same question, so the second one is the first record cited
 * rather than a second process. Both halves are named or nothing is reused — a tree git cannot place
 * is no tree to prove, and a dirty tree was never a run's own — so a moved, unknown or modified tree
 * always runs.
 *
 * Value-only: no clock, no I/O, no store. The caller reads the tree and the board, and this module
 * answers what an ask does with them.
 */

import type { Card } from "@gavin-hu/pi-bytefly/lib/record/board/card.ts";
import type { Verification } from "@gavin-hu/pi-bytefly/lib/record/board/contract.ts";

/** A green run this board already recorded, and the card whose record carries it. */
export interface RecordedRun {
	/** The card the record was made for, by its unpadded id: what a reuse cites. */
	card: string;
	/** The run itself — its command, its tree, and the moment it finished. */
	run: Verification;
}

/** The tree an ask is about, as the gate read it before deciding anything. */
export interface TargetTree {
	/** The commit it is on, when git says. */
	sha?: string;
	/** That commit's tree, which uncommitted work cannot move. */
	tree?: string;
	/** The paths no commit holds; a tree carrying any of them is refused before this module is asked. */
	dirty?: string[];
}

/** What an ask does with its tree and its board. */
export type EvidencePlan =
	/** The card's command, run now: nothing on this board proved it on this tree. */
	| { kind: "run"; cmd: string }
	/** A run this board already made on this very tree and command: cite it, start nothing. */
	| { kind: "reuse"; run: RecordedRun };

/**
 * Every green run the board's own records hold, as candidates for a reuse.
 *
 * The board is the cache: a sign's evidence and a presented ask's evidence are the two places a run
 * is written, and both are read here — so nothing new grows on disk, nothing is pruned, and a
 * citation dies with the card whose record it names. A completed card keeps its record, which is what
 * lets a second card on the same tip reuse the first one's work.
 */
export function recordedRuns(cards: readonly Card[]): RecordedRun[] {
	const runs: RecordedRun[] = [];
	for (const card of cards) {
		for (const run of [card.review?.verified, card.contract?.request?.verified]) {
			if (run === undefined) continue;
			// Only a green run is evidence, and only a clean one: a record that named uncommitted work
			// signed a different tree, and the check is the sign's own promise rather than a statistic.
			if (run.exit !== 0 || run.dirty !== undefined) continue;
			runs.push({ card: card.id, run });
		}
	}
	return runs;
}

/**
 * What an ask does: reuse a recorded run, or make it.
 *
 * `undefined` is a card whose contract names no command — a record written by a build before the
 * fourth line was required — and it starts nothing, which is the same answer it has always given.
 * A target that git could not place (`sha` or `tree` absent) is never a reuse: an unplaceable tree is
 * no evidence of an empty one, so the run is made and recorded as the tree it turned out to be.
 */
export function planEvidence(input: {
	cmd: string | undefined;
	target: TargetTree | undefined;
	recorded: readonly RecordedRun[];
}): EvidencePlan | undefined {
	const { cmd, target } = input;
	if (cmd === undefined) return undefined;
	const sha = target?.sha;
	const tree = target?.tree;
	if (sha === undefined || tree === undefined) return { kind: "run", cmd };
	const reused = input.recorded.find(
		(candidate) =>
			candidate.run.cmd === cmd &&
			candidate.run.exit === 0 &&
			// A record that named uncommitted work signed a different tree, so it is never a hit — the
			// rule is the decision's, not the collector's, because a caller may hand in its own list.
			candidate.run.dirty === undefined &&
			candidate.run.sha === sha &&
			candidate.run.tree === tree,
	);
	return reused === undefined ? { kind: "run", cmd } : { kind: "reuse", run: reused };
}

/**
 * The evidence a reuse records: the run it cites, unchanged, with the card that made it.
 *
 * The moment stays the original run's — a record says when the check passed, and copying the ask's
 * own clock into it would claim a run at a time nothing ran. `reused` is the fact that says why a
 * green ask started no process.
 */
export function reusedEvidence(run: RecordedRun): Verification {
	return { ...run.run, reused: { card: run.card } };
}
