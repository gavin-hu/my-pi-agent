/**
 * The landing's one shared mutation: the push that publishes the merge.
 *
 * The remote ref is the compare-and-swap. A landing merged onto the fetched trunk and proved the
 * merge; the push is accepted only while `origin/<branch>` still holds that base, so a peer's
 * landing that moved the remote rejects it and every local byte stays as it was. That is why this
 * runs after the proof rather than instead of the old "local main equals the remote" precheck: the
 * remote itself is the lock, and a rejected push is a retry rather than a repaired checkout.
 *
 * Loaded by `verb.ts` under the landing's digest, so these are the functions on disk.
 */

import type { RunGit } from "../../../lib/git/runner.ts";
import { firstLine } from "./git-call.ts";

/** What a publish needs: the arena the merge lives in, and where it goes. */
export interface PublishOptions {
	arena: { path: string };
	run: RunGit;
	remote: string;
	branch: string;
	timeoutMs: number;
}

/** The ref that is now published, or the sentence saying why it is not. */
export type PublishAnswer = { published: string } | { error: string };

/**
 * Publish the arena's HEAD to `<remote>/<branch>`.
 *
 * A refusal is not an undo: nothing local is mutated, the branch is untouched, and the card stays
 * in `execute` so its holder or seat can retry after a fetch. The sentence quotes git's first line,
 * because "rejected" and "Permission denied" are different repairs and a reader must be able to
 * tell them apart.
 */
export async function publish(options: PublishOptions): Promise<PublishAnswer> {
	const { arena, run, remote, branch, timeoutMs } = options;
	try {
		const result = await run(["push", remote, `HEAD:${branch}`], { cwd: arena.path, timeoutMs });
		if (result.code === 0) return { published: `${remote} ${branch}` };
		const said = firstLine(`${result.stdout}${result.stderr}`.trim());
		return {
			error: `the push to ${remote} ${branch} was refused${said === "" ? "" : ` (${said})`}: nothing shared changed — the branch and the remote are as they were.`,
		};
	} catch (error) {
		const said = firstLine(error instanceof Error ? error.message : String(error));
		return {
			error: `the push to ${remote} ${branch} failed${said === "" ? "" : ` (${said})`}: nothing shared changed — the branch and the remote are as they were.`,
		};
	}
}
