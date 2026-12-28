/**
 * The base a review compares against: the configured ref, or the repository's default
 * branch read through `origin/` when that resolves, cached against the refs fingerprint.
 */

import { defaultBranch, revParse, type RunGit } from "@gavin-hu/pi-bytefly/lib/host/git/index.ts";
import { MAX_BASE_LENGTH } from "./scope.ts";
import type { ReviewStateProbe } from "./state.ts";
import { baseTooLong, baseUnresolved, NO_BASE, NOT_A_REPOSITORY, type BaseOutcome } from "./model.ts";

/** What the base reader needs of one checkout. */
export interface BaseRefDeps {
	run: RunGit;
	root: string;
	/** The configured base ref, or `""` to detect the default branch. */
	configured: string;
	/** Outside a repository, or told `fromGit: false`: answer as a non-repository with no git spawn. */
	outside: () => boolean;
	state: ReviewStateProbe;
}

/**
 * Build the base-ref reader: the branch a `base` review compares against, cached for one refs
 * fingerprint, with one read in flight per fingerprint.
 *
 * The chain is `lib/git`'s, and only the chain is: which line a change lands on is a
 * different question from which line a branch is cut from, so the `origin/` preference
 * and the three fault sentences live here rather than in `defaultBranch`.
 */
export function createBaseRef(deps: BaseRefDeps): () => Promise<BaseOutcome> {
	const { run, root, configured } = deps;
	/** The base answer held for one refs fingerprint, and the read in flight for another. */
	let heldBase: { fingerprint: string; outcome: BaseOutcome } | undefined;
	let pendingBase: { fingerprint: string; promise: Promise<BaseOutcome> } | undefined;

	async function resolveBaseRef(): Promise<BaseOutcome> {
		if (configured !== "") {
			// A configured ref never falls through to detection: a typo would otherwise review
			// against the default branch and nobody would learn the key is wrong.
			if (await revParse(run, root, configured)) return { kind: "ref", ref: configured };
			return { kind: "failed", message: baseUnresolved(configured) };
		}
		const name = await defaultBranch(run, root, { fallback: true });
		if (name !== undefined) {
			// The shared chain names a branch, not a ref that resolves: `origin/HEAD` can point at
			// a deleted remote branch, and a base that does not resolve is a diff git refuses.
			const tracked = `origin/${name}`;
			if (await revParse(run, root, tracked)) return { kind: "ref", ref: tracked };
			if (await revParse(run, root, name)) return { kind: "ref", ref: name };
		}
		return { kind: "failed", message: NO_BASE };
	}

	return async () => {
		if (deps.outside()) return { kind: "failed", message: NOT_A_REPOSITORY };
		if (configured !== "" && configured.length > MAX_BASE_LENGTH) {
			return { kind: "failed", message: baseTooLong(configured.length) };
		}
		const fingerprint = await deps.state.refs();
		if (fingerprint === undefined) return resolveBaseRef();
		if (heldBase?.fingerprint === fingerprint) return heldBase.outcome;
		if (pendingBase?.fingerprint === fingerprint) return pendingBase.promise;
		const promise = resolveBaseRef()
			.then((outcome) => {
				heldBase = { fingerprint, outcome };
				return outcome;
			})
			.finally(() => {
				if (pendingBase?.promise === promise) pendingBase = undefined;
			});
		pendingBase = { fingerprint, promise };
		return promise;
	};
}
