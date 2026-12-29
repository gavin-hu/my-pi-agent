/**
 * Opening the round's one root: which repository this is, where its state lives, and any older
 * root taken across on the way.
 *
 * Four surfaces ask this — the board's store, the bus's, the round's read window, and the footer
 * that draws a roster label — and they must agree, so they ask one body. It is also the *only*
 * place the upgrade happens: a build that stored cards under `repos/<id>/board` and mail under
 * `repos/<id>/session-bus` has that state carried into `repos/<id>/team/` here, once, on the first
 * read that opens the root.
 *
 * Two properties are the reason this is not a line in each caller:
 *
 * - **One identity, one lock.** The two concepts used to resolve the repository separately, paying
 *   the git calls twice; they now resolve once, and the lock they share is filed by the same id.
 * - **A failed adoption is loud.** A store that cannot be carried is a board that would read as
 *   empty — every card gone, every claim free — so the open raises with the entry that stayed
 *   instead of answering a root it knows is incomplete.
 *
 * The round is a git repository's: outside one the open raises with the one sentence every door
 * repeats, and no door opens, joins, serves or writes. `plan`, `todo` and `goal` still work there.
 *
 * Deferred by every caller (`await import()` at the open), so an entry's registration graph pays
 * nothing for it and a session that never touches the round loads none of it.
 */

import { homedir } from "node:os";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { shortenPath } from "@gavin-hu/pi-bytefly/lib/base/text.ts";
import { presenceDirFor } from "./path.ts";
import { resolveEffectiveCwd } from "@gavin-hu/pi-bytefly/lib/host/worktree.ts";
import { gitOnPath } from "@gavin-hu/pi-bytefly/lib/host/git/probe.ts";
import { adoptStoreDir } from "@gavin-hu/pi-bytefly/lib/record/store/adopt.ts";
import { repoIdFor, repoKeyFor, storeIdOf } from "@gavin-hu/pi-bytefly/lib/record/store/repo-key.ts";
import { adoptPreGitStore, type StoreRepo } from "@gavin-hu/pi-bytefly/lib/record/store/store-paths.ts";
import { type TeamPaths, adoptionSources, teamDirFor, teamPaths } from "./root.ts";

/** The repository shape this body needs: what a caller may have resolved already. */
export type TeamRepo = StoreRepo;

/** Why the round refuses outside a git repository: one sentence, every door. */
export function teamNeedsGit(cwd: string): string {
	return `team requires a git repository: ${shortenPath(cwd, homedir())} is not inside one — run \`git init\` there, or open Pi in a git project.`;
}

/** Why the round refuses a host without a runnable git: install it, then restart Pi. */
export function teamNeedsGitOnPath(): string {
	return "team requires git on PATH: install git, then restart Pi before opening the round.";
}

/** Host seams for team git checks: whether git can run, instead of reading process PATH. */
export interface TeamGitOptions {
	readonly gitAvailable?: () => boolean;
}

/** Whether `cwd` is outside a git repository, and the one sentence refusing the round when it is. */
export async function teamGitRefusal(
	pi: Pick<ExtensionAPI, "exec">,
	cwd: string,
	options: TeamGitOptions = {},
): Promise<string | undefined> {
	const base = resolveEffectiveCwd(cwd);
	if (!(options.gitAvailable ?? gitOnPath)()) return teamNeedsGitOnPath();
	const repo = await repoKeyFor(pi, base);
	return repo.fromGit ? undefined : teamNeedsGit(base);
}

/** Where the round's state is, once it has been opened. */
export interface TeamLocation {
	/** The root: `<agent-dir>/repos/<id>/team`. */
	dir: string;
	/** The identity it is filed under — a shared id, or `local-<pathKey>`. */
	id: string;
	/** The repository it belongs to. */
	repo: StoreRepo;
	/** The directory the record's write lock is held in: this machine's, outside any replicated store. */
	lockDir: string;
	/** The layout inside {@link TeamLocation.dir}. */
	paths: TeamPaths;
}

/** Options a caller may supply instead of a working directory. */
export interface OpenTeamOptions extends TeamGitOptions {
	/**
	 * A repository the caller has already resolved, for the seam `session-bus` takes
	 * (`options.repo`), which a suite supplies instead of a git double.
	 */
	repo?: TeamRepo;
}

/**
 * Open the round's root for a working directory, taking any older root across on the way.
 *
 * The cwd a command or a tool receives is the session's, which in a worktree is the worktree, so
 * the effective root is resolved first — a store filed under the worktree's own hash would be a
 * second board for the same repository.
 */
export async function openTeamStore(
	pi: Pick<ExtensionAPI, "exec">,
	cwd: string,
	agentDir: string,
	options: OpenTeamOptions = {},
): Promise<TeamLocation> {
	const base = resolveEffectiveCwd(cwd);
	if (!(options.gitAvailable ?? gitOnPath)()) throw new Error(teamNeedsGitOnPath());
	const repo = options.repo ?? (await repoKeyFor(pi, base));
	// A seam that says `fromGit: false` is outside git by construction: the round refuses there too.
	if (repo.fromGit === false) throw new Error(teamNeedsGit(base));
	const id = storeIdOf(await repoIdFor(pi, base, repo), repo.key);
	// A board worked before `git init` lived under a `local-<pathKey>` root: carry it into this identity.
	await adoptPreGitStore(agentDir, id, base, repo);
	const dir = teamDirFor(agentDir, id);
	for (const source of adoptionSources({ agentDir, id, key: repo.key })) {
		const answer = await adoptStoreDir(source.from, dir, source.entries);
		if (answer.status !== "failed") continue;
		// Named, not swallowed: a root that still holds an entry is a store that would read as
		// empty from here, and an empty board is a session that believes every card is gone.
		throw new Error(`the round's store could not be adopted: ${answer.failed.join(", ")} stayed in ${source.from}`);
	}
	return { dir, id, repo, lockDir: presenceDirFor(agentDir, id), paths: teamPaths(dir) };
}
