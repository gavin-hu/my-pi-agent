/**
 * The pair a sign records, and the check that its two halves name each other.
 *
 * A run records a commit and that commit's tree. Nothing read them together until #1623: a present wrote
 * `sha f5b393e74` — the day's `origin/main` tip — beside `tree e963e5616`, the branch's own, and five
 * spot-checks refused the run before anybody could look at the work. A commit id names exactly one tree, so
 * the pair could not be true, and no reader asked.
 *
 * Two responsibilities, and they are one: {@link commitAndTree} reads both halves in **one** `git
 * rev-parse`, so a ref moving between two calls cannot produce the contradiction in the first place;
 * {@link pairRefusal} asks git what tree the recorded commit names, so a pair from anywhere else — a record
 * this build did not write, a reuse it did not check — is refused before it becomes evidence. It sits with
 * the record's own shape rather than in the module that runs the command, because none of this starts a
 * process, holds an output or waits on a bound.
 */

import { revParse, revParseMany, type RunGit } from "@gavin-hu/pi-bytefly/lib/host/git/index.ts";
import { short } from "@gavin-hu/pi-bytefly/lib/host/git/read.ts";
import type { Verification } from "@gavin-hu/pi-bytefly/lib/record/board/contract.ts";

/** The tree a commit names, or `undefined` when git will not say. */
export type TreeOfSha = (sha: string) => Promise<string | undefined>;

/**
 * The commit this tree is on and that commit's own tree, from **one** `git rev-parse`.
 *
 * One call rather than two, because the pair is one fact: two `rev-parse` calls run in parallel let a ref
 * move between them, and the record then names a commit it took before the move with a tree it took after
 * it. `revParseMany` answers nothing unless every revision resolves, so an unplaceable tree is no evidence
 * rather than half of one.
 */
export async function commitAndTree(runGit: RunGit, cwd: string): Promise<[string | undefined, string | undefined]> {
	const ids = await revParseMany(runGit, cwd, ["HEAD", "HEAD^{tree}"]).catch(() => []);
	return [ids[0], ids[1]];
}

/**
 * The tree one commit names, as `rev-parse <sha>^{tree}` answers it, bound to the tree the run was made in.
 *
 * A git that will not resolve the revision answers `undefined`, which refuses nothing: the module's rule
 * for every unproved fact, and the same one the tree's own facts keep for a status, a branch and a base it
 * cannot read.
 */
export function treeOfCommit(runGit: RunGit, cwd: string): TreeOfSha {
	return (sha) => revParse(runGit, cwd, `${sha}^{tree}`).catch(() => undefined);
}

/**
 * Whether the recorded commit actually names the recorded tree, or the sentence saying it does not.
 *
 * Both halves are needed to ask: an older record carries one or neither, and a record cannot be blamed for
 * a field it never had. A read that failed is a silence for the same reason it is everywhere else here — a
 * tree nobody can place is not evidence of a wrong one.
 */
export async function pairRefusal(verified: Verification, read: TreeOfSha | undefined): Promise<string | undefined> {
	const { sha, tree } = verified;
	if (sha === undefined || tree === undefined || read === undefined) return undefined;
	const named = await read(sha);
	if (named === undefined || named === tree) return undefined;
	return mismatchSentence(sha, tree, named);
}

/** How a commit and a tree are named in a refusal: the same length, so the two read as a pair. */
function twin(id: string): string {
	return short(id.trim());
}

/**
 * What a present is refused with when its own record contradicts itself.
 *
 * Both trees are named, not only the commit: a reader told "the sha names another tree" cannot say whether
 * the stamp is stale or the branch moved, and those have different fixes. It ends on the two things a
 * person can do, because the record is evidence of a defect rather than a mistake to repair — rewriting it
 * would destroy the proof that the present wrote a pair no commit can satisfy.
 */
function mismatchSentence(sha: string, recorded: string, actual: string): string {
	return (
		`the run records tree ${twin(recorded)} for commit ${twin(sha)}, but that commit names tree ${twin(actual)} — ` +
		"a sign on this pair would vouch for a commit carrying none of this work: " +
		"re-present from the tree the work is in (`root`), and report the stamp if it comes back the same way."
	);
}
