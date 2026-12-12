/**
 * A claim path as the store keeps it: repository-relative, posix, canonical.
 *
 * A path is data — it is resolved against the repository root, and canonicalised
 * through its real target before it is compared or stored — so a symlinked
 * spelling inside the repository and the file it names are one claim, and a path
 * that leaves the repository is refused before anything is written.
 *
 * The caller hands in what a person typed — relative to the session's own directory or
 * to the repository — and what is decided here is what it *resolves* to: the root
 * itself, a target outside it, or a claim. `protocol.ts` owns the spelling rule, and
 * this calls it rather than restating it: a path spelled one way and stored another is
 * one claim in two files.
 *
 * `lib/path.ts` owns the containment predicates; this owns the claim's shape.
 */

import { join, relative, sep } from "node:path";
import { isInside } from "@gavin-hu/pi-bytefly/lib/base/path.ts";
import { realPathOfNearest } from "@gavin-hu/pi-bytefly/lib/host/real-path.ts";
import { normalizePaths } from "./protocol.ts";

/** A path this module declined, with the reason a caller can print. */
export interface ClaimPathError {
	/** The path as the caller passed it, so a refusal names what it read. */
	path: string;
	/** Why it cannot be a claim. */
	reason: string;
}

/** Every path resolved and deduplicated, or the first one refused. */
export type ResolvedClaimPaths = { paths: string[] } | { error: ClaimPathError };

/**
 * The wording of the one refusal: the caller prefixes the subject it knows, so the path and the
 * reason are worded once.
 */
export function claimPathMessage(error: ClaimPathError): string {
	return `path "${error.path}" ${error.reason}.`;
}

/**
 * What the root itself resolves to, which is never a claim: it would cover every
 * file in the repository, so a unit that lists it owns the repository.
 */
const ROOT_ITSELF = "is the repository, not a path in it";

/** What a path outside the root resolves to. */
const OUTSIDE = "does not resolve to a file in the repository";

/**
 * The paths a door is about to store, from the caller's spelling to the claim's.
 *
 * `me` is the record's two roots: a relative path resolves against the session's own directory, and
 * the claim it becomes is relative to the repository. Two rules meet here — `protocol.ts`'s spelling
 * and this module's containment — and the sentence a refusal prints is this module's own.
 */
export async function storedPaths(me: { repoRoot: string; cwd: string }, raw: unknown): Promise<string[]> {
	const normalized = normalizePaths(me.repoRoot, me.cwd, raw);
	if ("error" in normalized) throw new Error(normalized.error);
	const keyed = resolveClaimPaths(me.repoRoot, normalized.paths);
	if ("error" in keyed) throw new Error(claimPathMessage(keyed.error));
	return keyed.paths;
}

/**
 * Resolve `paths` against `root`, or refuse the first one that is not in it.
 *
 * A path that does not exist yet is accepted: `realPathOfNearest` resolves the
 * nearest existing ancestor, so a unit may name the directory its work creates.
 */
export function resolveClaimPaths(root: string, paths: readonly string[]): ResolvedClaimPaths {
	const realRoot = realPathOfNearest(root);
	const canonical: string[] = [];
	for (const path of paths) {
		const target = realPathOfNearest(join(root, path));
		const rel = relative(realRoot, target);
		if (rel === "") return { error: { path, reason: ROOT_ITSELF } };
		if (!isInside(realRoot, target)) return { error: { path, reason: OUTSIDE } };
		const normalized = rel.split(sep).join("/");
		if (!canonical.includes(normalized)) canonical.push(normalized);
	}
	return { paths: canonical };
}
