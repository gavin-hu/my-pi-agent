/**
 * The landing verb's shared shapes: the trunk, the options, the answer and the loaded verb.
 *
 * A leaf so the loader (`verb.ts`) and the merge (`land.ts`) name one contract without either
 * importing the other.
 */

import type { RunGit } from "@gavin-hu/pi-bytefly/lib/host/git/runner.ts";
import type { LandingMode } from "../board/settings.ts";
import type { Card } from "../board/types.ts";
import type { LandRow } from "./git-call.ts";

/** The trunk a landing publishes to, resolved from the configured landing mode and the remote it finds. */
export interface LandTrunk {
	/** The mode the landing actually runs: remote with an origin, local without one. */
	mode: "remote" | "local";
	/** The branch a landing publishes: the repository's default branch. */
	branch: string;
	/** The ref git resolves for the trunk: `origin/<branch>` remotely, `refs/heads/<branch>` locally. */
	ref: string;
	/** How the landing's answer names the published trunk: `origin <branch>` or `local <branch>`. */
	label: string;
}

/** The four moments a landing is in, named by the verb's own order. */
export type LandPhase = "fetch" | "arena" | "merge" | "publish";

/** What a landing needs: the card, the tree that locates the repository, and the git seam. */
export interface LandOptions {
	/** The card being landed: its title and paths write the subject, and nothing else is read. */
	card: Card;
	/**
	 * The session's tree. It locates the repository the arena belongs to; the merge never runs here,
	 * so a dirty trunk and a worktree are both valid.
	 */
	cwd: string;
	/**
	 * What the spot-check recorded: the commit that was read, the branch it was made on, and the tree the
	 * sign named.
	 *
	 * The first two come from the review's own evidence, so a branch that moved after the sign is caught
	 * by the ancestry check rather than merged because a caller said so. `tree` is the third, and it is
	 * what a review written over uncommitted work could not say before #1320: the landing compares it with
	 * the tree the commit carries, and a record without it — an older sign — binds nothing.
	 */
	reviewed: { sha: string; branch: string; tree?: string };
	/** The git seam: `createExecRunner` in production, a fake in a suite. */
	run: RunGit;
	/** The configured landing mode (`team.land.mode`), defaulting to auto. */
	mode?: LandingMode;
	/**
	 * A landing already on the published trunk, checked after the fetch and before the arena.
	 *
	 * The retry after a crash between the push and the close: the chain names the merge, the card
	 * recorded the tree, and there is nothing to merge again. `undefined` is a landing that still
	 * needs the arena; `{ error }` is a chain read that failed, which refuses rather than guessing.
	 */
	resume?: (trunk: LandTrunk) => Promise<{ merge: string; subject: string } | { error: string } | undefined>;
	/**
	 * The verb this landing runs: the subject and the scope check, loaded from disk at this call
	 * rather than held since the process imported them.
	 *
	 * Injected rather than imported because a cache-busted `import()` of this module cannot bust its
	 * own static imports: the door loads them under the digest and hands them in here. The arena and
	 * the push are this module's own halves, so the digest that loads `land.ts` loads them too.
	 */
	verb: LandingVerb;
	/**
	 * The card's own record of the tree and words this landing was handed, or the sentence
	 * refusing it.
	 *
	 * Called once every refusal above has passed, after the fence and immediately before the push,
	 * because that position is the whole of the guarantee: the push is the first shared mutation, so a
	 * process that dies after it must leave the reviewed tree on the card, and a refusal anywhere
	 * before it writes nothing at all — no record of a merge that never happened.
	 */
	record?: (subject: string) => Promise<string | undefined>;
	/**
	 * Whether this session still holds the seat, asked after the proof and before the push.
	 *
	 * A landing is long enough for a person to steal the seat; the fence is what keeps a stolen
	 * landing from publishing, and its `undefined` is the only answer that lets the push run.
	 */
	fence?: () => Promise<string | undefined>;
	/**
	 * This attempt's own name under the arena root, and the whole of what keeps two landings apart.
	 *
	 * The seat is meant to serialize landings, but a landing is long enough to steal and the fence is
	 * the code's own admission of it: a second attempt must be able to open its arena without deleting
	 * the first's. Generated when the caller does not name one, so no caller can land into a shared
	 * arena by forgetting the argument.
	 */
	token?: string;
	/**
	 * Told the phase this landing has reached, as it reaches it.
	 *
	 * The verb stays UI-free: it states the phase and the caller draws it, the same split `fence` and
	 * `record` already have. Optional, and fired only after every refusal the verb can answer before it,
	 * so a landing that never starts says nothing here (#1769).
	 */
	phase?: (phase: LandPhase) => void;
}

/** What a landing produced, or the sentence stopping it. */
export type LandAnswer =
	| {
			/** The merge commit that carried the reviewed tree. */
			merge: string;
			/** The subject it was given, which the arena merged under. */
			subject: string;
			/** Its numstat, so the caller can print what moved. */
			rows: LandRow[];
			/** The ref that now carries the merge, as `origin main` or `local main`. */
			published: string;
			/**
			 * What became of the branch the merge landed: the deletion it made, or the reason it stood.
			 *
			 * Always a sentence, and never an error: the merge is on `main` by the time this answers, so a
			 * ref git would not let go is a fact to say rather than a landing to undo.
			 */
			branch: string;
			/** `true` when this call closed a crash the previous attempt left, rather than merging again. */
			resumed?: true;
	  }
	| { error: string };

/** One call's verb: the modules the digest names, and the merge that runs them. */
export interface LandingVerb {
	/** The merge and its proof, from `land.ts`. */
	landCard: (options: LandOptions) => Promise<LandAnswer>;
	/** The merge's words, from `land-subject.ts`. */
	landSubject: (card: Pick<Card, "id" | "title" | "paths">) => string;
	/** Why the card names no surface, from `land-subject.ts`. */
	landScopeProblem: (card: Pick<Card, "title" | "paths">) => string | undefined;
}
