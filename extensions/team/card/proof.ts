/**
 * The plan proof one card carries, for the doors that have to hand it in.
 *
 * `contract`, `move`, and now `approve` each prove a card's recorded plan before the state
 * machine sees it, so the wire-up lives here once: the id a caller was given is read through the
 * store, this repository's plan store is resolved from the session, and `artifact.ts` answers.
 * Nothing here decides *what* a plan is — that is `artifact.ts`'s one rule, and this module would
 * be a second opinion the day it grew one.
 *
 * What is handed on is the question, not the answer: the store's lock is taken after this module
 * runs, so a fact taken here would be a fact about a moment the write has left. The card read here
 * is what binds it — the rule compares the path the proof names against the card under the lock.
 *
 * The doors differ in what they know, not in what they ask. A tool call has the raw argument
 * (`"4"`, `"#4"`); a command has the id it already parsed. Both hand it in as text, and both get
 * the same answer for the same card.
 */

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { normalizeCardId } from "@gavin-hu/pi-bytefly/lib/record/board/card.ts";
import type { Lane } from "@gavin-hu/pi-bytefly/lib/record/board/lane.ts";
import { messageOf } from "@gavin-hu/pi-bytefly/lib/base/errors.ts";
import type { ArtifactProof, LandingVerdict } from "./answer.ts";
import { planForExecute } from "./artifact.ts";
import type { BoardStore } from "./door.ts";
import { type LandingCommit, type LandingProof, landedVerdict, landingVerdict, resolveLanding } from "./landing.ts";
import type { BoardSession } from "./session.ts";

/**
 * When the card's work began: its contract's approval, or its creation.
 *
 * A landing is a merge that landed *after* the work started, and the board reads that window off the
 * card. The approval is the start of an execution, and it survives a reclaim, so a card put back
 * through the pool and re-claimed after its branch merged is the same work continued. A card that
 * was never approved is older than any merge that carries it, and creation is the safe earlier bound.
 */
function workStartedAt(card: { contract?: { approved?: { at: number } }; createdAt: number }): number {
	return card.contract?.approved?.at ?? card.createdAt;
}

/**
 * What `store.mutate` should be told about the plan a card records, or `undefined` when it
 * records none.
 *
 * `undefined` is not a refusal: the state machine answers that case itself, with the route a
 * reader needs, so a caller proves only what exists. An id that cannot be read proves nothing
 * either, and the operation's own "does not exist" is the better sentence. What comes back is the
 * way to ask the question, so the answer is read where the rule asks it.
 */
export async function provedPlan(
	runtime: Pick<BoardSession, "planDir">,
	cwd: string,
	store: Pick<BoardStore, "read">,
	rawCard: string | undefined,
): Promise<ArtifactProof | undefined> {
	const id = rawCard === undefined ? undefined : normalizeCardId(rawCard);
	const card = id === undefined ? undefined : await store.read(id);
	if (card?.planPath === undefined) return undefined;
	const planDir = await runtime.planDir(cwd);
	return () => planForExecute(planDir, card);
}

/**
 * What `store.mutate` should be told about the branch a card landed on, for a move to `done`.
 *
 * The board resolves the landing rather than accepting one: the model names nothing here, so a
 * card cannot claim a merge it did not get. A handful of git calls, and only for a card whose sign
 * names a commit — a run outside a repository names none, and its card owes no landing.
 *
 * What the merge changed is the review's own change, not the card's path hints and not merely a
 * file it touched: a neighbour that landed inside a hinted directory since the fork is not this
 * review's evidence, and neither is a neighbour's bullet in a file the review also edited, so
 * `resolvedByMerge` compares the lines each side changed.
 *
 * The chain is the **default branch's**, read from the repository rather than the session's tree:
 * work is made in a worktree and lands on the default branch, so a worktree's own branch or a peer
 * branch left in the checkout must not move the landing line. `resolveLanding` is called here for
 * one reason — the diff it needs a sha for — and then the gate calls it again under the lock with
 * the same chain, so what is handed over is a question answered once and asked twice, not a
 * second rule.
 *
 * `undefined` is a card with no landing to prove: no sign naming a commit, or a repository whose
 * read succeeded and came back empty. A card whose sign named no commit is still read, because the
 * chain can declare the merge it landed by (#1070); `landedVerdict` is what that answer means. A
 * read that **failed** throws instead, naming the command,
 * the repository and git's own words — a refusal can be argued with, a failed read cannot, and the
 * sentence used to blame the branch for a read that never happened.
 */
export async function landedChain(
	store: Pick<BoardStore, "read" | "root">,
	rawCard: string | undefined,
	pi: Pick<ExtensionAPI, "exec">,
	declared?: string,
	/** The ref to read; the repository's default branch when absent. A landing retries `origin/main`. */
	ref?: string,
): Promise<LandingProof | undefined> {
	const id = rawCard === undefined ? undefined : normalizeCardId(rawCard);
	const card = id === undefined ? undefined : await store.read(id);
	if (id === undefined || card === undefined) return undefined;
	// The commit a landing was handed, and the sign it was handed with: a landing records the reviewed
	// tree before it merges (#1161), so the chain can still be read for a card whose sign a later write
	// withdrew or dropped — there is no tree left to take another one on once `main` carries it.
	const reviewed = card.review?.verified?.sha ?? card.landing?.sha;
	// The git readers and their runner load here rather than at registration: a board that never
	// closes a card pays nothing for them, and the entry's static graph stays where it was.
	const { defaultBranch, firstParentChainOrThrow, carriedBy, resolvedByMerge } = await import(
		"@gavin-hu/pi-bytefly/lib/host/git/read.ts"
	);
	const { createExecRunner } = await import("@gavin-hu/pi-bytefly/lib/host/git/runner.ts");
	const runGit = createExecRunner(pi);
	const root = store.root();
	const branch = ref ?? (await defaultBranch(runGit, root, { fallback: true }).catch(() => undefined)) ?? "main";
	// A chain that could not be read is an exception, not a refusal: `[]` from a successful read is a
	// repository with nothing to land, and only the strict door can tell the two apart.
	const chain = await firstParentChainOrThrow(runGit, root, branch).catch((error: unknown) => {
		// A card with no sign has nothing this read could prove: `none` is the answer it gave before the
		// chain was read for it at all, and a repository git cannot read is no evidence either way.
		if (reviewed === undefined) return [];
		throw new Error(`the landing read failed: \`git log --first-parent ${branch}\` in ${root} — ${messageOf(error)}`);
	});
	if (chain.length === 0) return undefined;
	// The card's work began at its *first* entry into `execute`; a card put back and re-entered after
	// its merge is continuing, so the landing has to be allowed to sit between the two entries.
	const since = workStartedAt(card);
	// Which merges carry the reviewed commit, asked once: the rule is resolved twice — for the diff
	// and again under the write's lock — and a question asked twice is two chances to disagree. A card
	// that records no commit asks nothing: its chain is read for the merge it declares (#1070).
	const carriers =
		reviewed === undefined
			? new Map<string, boolean>()
			: new Map(
					await Promise.all(
						chain
							.filter((commit) => commit.parents.length > 1 && commit.at >= since)
							.map(async (commit) => [commit.sha, await carriedBy(runGit, root, commit.parents, reviewed)] as const),
					),
				);
	// An ancestry that could not be read is not "no merge carries it": the close is refused rather
	// than guessed, and the refusal now names the read — the generic sentence blamed a branch that
	// had read perfectly well.
	const unread = [...carriers.entries()].find(([, answer]) => answer === undefined);
	if (unread !== undefined) {
		throw new Error(
			`the landing read failed: \`git merge-base --is-ancestor ${reviewed} <parent>\` in ${root} about ${unread[0]} answered neither yes nor no`,
		);
	}
	const carries = (commit: LandingCommit): boolean => carriers.get(commit.sha) === true;
	if (reviewed === undefined) return { branch, chain, since, carries };
	const check = resolveLanding({ branch, chain, since, carries }, reviewed, id, declared);
	if ("error" in check) return { branch, chain, since, carries };
	// A landing the card named is checked against the review, not against the merge's own diff: the
	// review sits above it (that is one of the three checks), so comparing the two would report every
	// line between them as moved rather than this merge's work.
	if (declared !== undefined) return { branch, chain, since, carries };
	const moved = await resolvedByMerge(runGit, root, reviewed, check.sha);
	// A diff that could not be read is not "nothing moved": the close is refused, and the refusal
	// names the two revisions whose comparison failed.
	if (moved === undefined) {
		throw new Error(
			`the landing read failed: the diff between ${reviewed} and ${check.sha} in ${root} could not be read`,
		);
	}
	return { branch, chain, since, carries, ...(moved.length === 0 ? {} : { moved }) };
}

/**
 * Both proofs a move carries: the plan it is executed against, and the branch a close landed on.
 *
 * One body because the two doors ask both questions from one lazily-loaded module, and because a
 * move to `done` is the only one that needs the second: a caller that is not closing pays nothing
 * for the chain, and `commands.ts` still reaches `provedPlan` directly for the plan alone.
 */
export async function moveProofs(
	runtime: Pick<BoardSession, "planDir">,
	cwd: string,
	store: Pick<BoardStore, "read" | "root">,
	rawCard: string | undefined,
	lane: Lane | undefined,
	pi: Pick<ExtensionAPI, "exec">,
	declared?: string,
): Promise<{ artifact?: ArtifactProof; landed?: LandingVerdict }> {
	const artifact = await provedPlan(runtime, cwd, store, rawCard);
	// The answer, not the question: `landedChain` already resolved the landing to build its verdict, so
	// what the write applies is that resolution rather than a second evaluation of the same chain.
	if (lane !== "done") return { ...(artifact === undefined ? {} : { artifact }) };
	const proof = await landedChain(store, rawCard, pi, declared);
	const id = rawCard === undefined ? undefined : normalizeCardId(rawCard);
	const card = id === undefined ? undefined : await store.read(id);
	const reviewed = card?.review?.verified?.sha ?? card?.landing?.sha;
	// A close this caller cannot read a card for hands no verdict at all, which the gate refuses as
	// unchecked. `none` is only ever "nothing to prove": a branch with nothing on it, or a card whose
	// chain declares no merge — `landedVerdict`'s answer, not this function's.
	const landed =
		card === undefined
			? undefined
			: reviewed !== undefined && proof !== undefined
				? landingVerdict(proof, reviewed, card.id, declared)
				: proof === undefined
					? ({ none: true } as const)
					: landedVerdict(proof, card.id, declared);
	return { ...(artifact === undefined ? {} : { artifact }), ...(landed === undefined ? {} : { landed }) };
}
