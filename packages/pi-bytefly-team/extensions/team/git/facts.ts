/**
 * The facts of the tree a run is about to happen in, read from git rather than guessed.
 *
 * A sign asks four questions of a tree before it records anything — does it carry work of its own, has
 * the base moved, would the base's merge be clean, what is uncommitted — and each one has the same rule: a
 * read that failed answers nothing and refuses nothing, because a tree nobody can place is not evidence of
 * an empty one (`#1320`, `#1073`). The readers live here, with the git module they speak to, so the caller
 * that owns the run stays about the run: this module starts no process, holds no record and decides nothing.
 */

import { dirname, resolve } from "node:path";
import { sanitizeLine } from "@gavin-hu/pi-bytefly/lib/base/text.ts";
import type { RunGit } from "@gavin-hu/pi-bytefly/lib/host/git/index.ts";
import type { LandingMode } from "@gavin-hu/pi-bytefly/lib/record/board/settings.ts";

/**
 * The two path answers a tree comparison reads, so a case can hand in the platform it must ask about.
 *
 * `node:path` is what production gets. A suite passes `win32` because the install running the
 * suite is not Windows, and a comparison that only fails there has to be answerable from here.
 */
export interface TreePaths {
	/** The parent of a path, in the platform's own spelling. */
	dirname(path: string): string;
	/** An absolute path, with the platform's separators and roots. */
	resolve(path: string): string;
}

/** The tree a reader compares `common` and `cwd` with: this platform, unless a case says otherwise. */
export const PLATFORM_PATHS: TreePaths = { dirname, resolve };

/**
 * Whether HEAD holds a commit `base` does not already have: git's own `--is-ancestor` answer.
 *
 * Exit 0 is "already in the base", so no work of its own; 1 is a commit past it. Anything else is
 * a read that failed — the rule for a question git will not answer is that it refuses nothing,
 * because a tree nobody can place is not evidence of an empty one.
 */
export async function carriedPast(runGit: RunGit, cwd: string, base: string): Promise<boolean | undefined> {
	const answer = await runGit(["merge-base", "--is-ancestor", "HEAD", base], { cwd }).catch(() => undefined);
	if (answer === undefined) return undefined;
	if (answer.code === 0) return false;
	return answer.code === 1 ? true : undefined;
}

/**
 * The base's tip, when HEAD does not already contain it: {@link carriedPast}'s reverse question.
 *
 * `auto` asks about the remote's (`origin/<base>`) when the repository has one, because the landing
 * fetches before it merges and a local branch left stale by an unfetched remote would answer about a
 * commit nobody is landing onto; a repository with no remote answers about the local branch. An
 * explicit `local` or `remote` mode names which ref the landing will actually use.
 *
 * `merge-base --is-ancestor <ref> HEAD` exits 0 when the base is already in the tree, 1 when it holds
 * a commit this tree lacks, and anything else is a read that failed — which asserts nothing, the same
 * rule `carriedPast` follows, because a base nobody can place is not evidence of a synced one. The tip
 * is read second and its own failure is a silence too: a branch named beside a sha that would not read
 * is worse than no sentence at all.
 */
export async function behindBase(
	runGit: RunGit,
	cwd: string,
	base: string,
	mode: LandingMode = "auto",
): Promise<{ base: string; sha: string } | undefined> {
	const remote = "origin/" + base;
	const ref =
		mode === "local"
			? base
			: mode === "remote"
				? remote
				: (await runGit(["rev-parse", "--verify", "--quiet", remote], { cwd }).catch(() => undefined))?.code === 0
					? remote
					: base;
	const ahead = await runGit(["merge-base", "--is-ancestor", ref, "HEAD"], { cwd }).catch(() => undefined);
	if (ahead === undefined || ahead.code !== 1) return undefined;
	const tip = await runGit(["rev-parse", ref], { cwd }).catch(() => undefined);
	const sha = tip?.code === 0 ? tip.stdout.trim() : "";
	return sha === "" ? undefined : { base: ref, sha };
}

/**
 * The paths a tree holds uncommitted, or `undefined` when it holds none **and** when git will not say.
 *
 * One answer deliberately: a read that failed refuses nothing, an answer with no paths is a clean tree,
 * and a caller that told them apart would refuse every present in a broken repository or accept one it
 * never read (#1320).
 */
export async function dirtyTree(runGit: RunGit, cwd: string): Promise<string[] | undefined> {
	// The unquoted spelling, so a path is one path rather than a C-quoted literal (`core.quotePath`).
	const answer = await runGit(["-c", "core.quotePath=false", "status", "--porcelain"], { cwd }).catch(() => undefined);
	if (answer === undefined || answer.code !== 0) return undefined;
	const paths = statusPaths(answer.stdout);
	return paths.length === 0 ? undefined : paths;
}

/**
 * The paths in one `git status --porcelain` answer: `XY path`, so the path starts at the fourth character,
 * and a rename writes both ends on one line — the new name is the one a holder has to look at.
 */
function statusPaths(stdout: string): string[] {
	const paths: string[] = [];
	for (const line of stdout.split("\n")) {
		const rest = line.slice(3);
		if (rest === "") continue;
		const arrow = rest.indexOf(" -> ");
		paths.push(sanitizeLine(arrow === -1 ? rest : rest.slice(arrow + 4)));
	}
	return paths;
}

/**
 * Whether `sha` and this tree merge without a conflict: git's own trial merge, writing nothing.
 *
 * `merge-tree --write-tree` answers exit 0 for a merge it could write and 1 for one it could not, and
 * anything else — an older git without the flag, a read that failed — is a silence, because a tree no
 * git will place is not evidence of a clean merge (card #1073).
 */
export async function mergeClean(runGit: RunGit, cwd: string, sha: string): Promise<boolean | undefined> {
	const answer = await runGit(["merge-tree", "--write-tree", sha, "HEAD"], { cwd }).catch(() => undefined);
	if (answer === undefined) return undefined;
	if (answer.code === 0) return true;
	return answer.code === 1 ? false : undefined;
}
