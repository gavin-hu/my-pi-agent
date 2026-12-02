/**
 * The board's rules: which files they are, what this process holds, and what the disk says now.
 *
 * A board write runs the code its process imported, and a process outlives the tree it started in —
 * a landed card changes `lib/workflow` while three sessions are still working through the board. A
 * close from one of those answers with the rule it was born with, which is how a card-shaped refusal
 * can turn out to be a sentence about last night's rule. `staleRule` is the door out: it compares the
 * rules this process holds with the ones on disk and names a restart when they differ.
 *
 * A second list, not the verb's. `VERB_SOURCES` decides a merge — `land.ts`, the changelog line, the
 * subject — and none of it decides a close; a guard sharing it would refuse a board write the day a
 * changelog module moved, and stay silent the day a lane rule did. It is not derived from imports
 * either: derivation over-includes (`git/read.ts` is data, not rule), and nothing can ask a process
 * which modules it found.
 *
 * The comparison cannot be fooled by a tree that adds a module, and it needs no parsing to know:
 * {@link RULE_SOURCES} is read *out of the tree* by the paths this list names, hashed in the same
 * order — and this file, which spells the list, is itself one of the files compared, so changing the
 * list is changing a file the comparison already reads.
 *
 * The digest is `land-verb.ts`'s, re-exported as {@link digestOf}: one body, two lists. And this file
 * is loaded by `door.ts` at a write and by `board`'s `session_start`, both with `import()` rather than
 * at registration — `board`'s static graph is at its budget, and the start is where the baseline has
 * to be taken for {@link staleRule}'s sentence to mean what it says.
 */

import { fileURLToPath } from "node:url";
import { verbFingerprint as digestOf } from "./land-verb.ts";

/**
 * The files whose text *is* the board's judgement.
 *
 * `landing.ts` decides a close and the chain it reads, `steps.ts` a plan's progress, `rules.ts` every
 * operation's preconditions, `board/lane.ts` the record's lanes and its blocks, and `transitions.ts`
 * which moves exist at all — so a guard holding fewer of them would pass a stale rule. The moves
 * table is named on its own because it left `board/lane.ts` when the record and the rule split: without
 * it, a process could write against a lane change that is no longer there. `signs.ts` and `seat-lease.ts`
 * are out on purpose: they decide who may ask, and a stale close is about the chain rather than the asker.
 */
export const RULE_SOURCES: readonly string[] = [
	fileURLToPath(new URL("./landing.ts", import.meta.url)),
	fileURLToPath(new URL("./steps.ts", import.meta.url)),
	fileURLToPath(new URL("./rules.ts", import.meta.url)),
	fileURLToPath(new URL("../board/lane.ts", import.meta.url)),
	fileURLToPath(new URL("./transitions.ts", import.meta.url)),
	// Last, and here at all because this file spells the list: a tree that changes only this one —
	// weakening `staleRule` itself — would otherwise be invisible to the comparison it runs.
	fileURLToPath(import.meta.url),
];

/**
 * The sha256 of every source in a list, or `undefined` when one could not be read.
 *
 * The landing's verb hashed a list for the same reason, so this is that function under the name its
 * second caller reads it by: two guards, two lists, one walk.
 */
export { digestOf };

/** The digest of the rule files this process imported, taken as this module loaded. */
const IMPORTED_RULE_FINGERPRINT: string | undefined = digestOf(RULE_SOURCES);

/**
 * Why the rules this process holds are not the ones a write would apply, or `undefined` when they are.
 *
 * Both sentences name every source, because one digest cannot say which of them moved or which could
 * not be read, and a refusal that guessed would be a fact nobody checked. Both name the restart, and
 * neither offers a reload or a new session as a door: neither re-imports a `lib/` module this process
 * already holds, and a reader told otherwise would spend a turn finding out.
 */
export function staleRule(seam?: () => string | undefined): string | undefined {
	const current = seam === undefined ? digestOf(RULE_SOURCES) : seam();
	const sources = RULE_SOURCES.map((path) => `\`${path}\``).join(" and ");
	if (IMPORTED_RULE_FINGERPRINT === undefined || current === undefined) {
		return `could not read the board's rules' own files (${sources}): this process cannot prove it holds the rule on disk, so restart Pi before writing to the board — a running process keeps the \`lib/\` modules it imported.`;
	}
	if (current !== IMPORTED_RULE_FINGERPRINT) {
		return `${sources} changed since this process imported them: a board write would apply the rules from before the edit, so restart Pi — a running process keeps the \`lib/\` modules it imported, however many cards it reads.`;
	}
	return undefined;
}
