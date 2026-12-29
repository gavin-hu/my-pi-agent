/**
 * Where a project's store sits: `repos/<id>/jobs`, beside the board.
 *
 * One repository's state is one directory, so this is the last store to join it. The resolution is
 * the daemon client's own — a session's lease is a socket in that directory — while the flat
 * `<agent-dir>/jobs/<project>-<hash>` is the spelling a store is taken across from once, kept here
 * because the mover and the daemon's first bind both name it.
 *
 * `jobsDir` loads `repo-key.ts` or `store-paths.ts` in the call rather than at the top: each brings
 * the git cluster with it, and an entry does not pay for a store it may never open.
 */

import { createHash } from "node:crypto";
import { join, resolve } from "node:path";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { getAgentDir } from "@earendil-works/pi-coding-agent";
import { resolveEffectiveCwd } from "@gavin-hu/pi-bytefly/lib/host/worktree.ts";
import type { StoreRepo } from "@gavin-hu/pi-bytefly/lib/record/store/store-paths.ts";

/** The store's name inside a repository's directory: `<agent-dir>/repos/<id>/jobs`. */
export const JOBS_DIR_NAME = "jobs";

/** Stable per-directory key so each project gets its own registry. */
export function projectKey(cwd: string): string {
	const hash = createHash("sha1").update(resolve(cwd)).digest("hex").slice(0, 12);
	const base = resolve(cwd).split(/[\\/]/).filter(Boolean).pop() ?? "root";
	return `${base.replace(/[^\w.-]+/g, "_")}-${hash}`;
}

/**
 * The flat store an older build wrote: `<agent-dir>/jobs/<project>-<hash>`.
 *
 * It is the mover's `legacy` argument now — the spelling a store is taken across from once — and
 * not a destination: every session files under `repos/`, so nothing writes this path.
 */
export function registryDirFor(cwd: string, override?: string): string {
	if (override) return resolve(override);
	return join(getAgentDir(), "jobs", projectKey(cwd));
}

/**
 * Where this session's registry and logs live: `repos/<id>/jobs`, the sibling of the board (#771).
 *
 * With the host, the shared mover asks git which repository the directory is and takes the flat
 * store across once; without one — a runtime built in a suite — the same layout is computed from
 * the path alone, so a hostless session still files under `repos/local-<pathKey>/jobs` and never at
 * the flat spelling the storage table no longer reserves.
 */
export async function jobsDir(
	cwd: string,
	override?: string,
	pi?: Pick<ExtensionAPI, "exec">,
	options: { repo?: StoreRepo } = {},
): Promise<string> {
	if (override !== undefined) return resolve(override);
	const agentDir = getAgentDir();
	const base = resolveEffectiveCwd(cwd);
	if (pi === undefined) {
		const { projectRootOf, repoKeyOf, repoStoreDir, storeIdOf } = await import(
			"@gavin-hu/pi-bytefly/lib/record/store/repo-key.ts"
		);
		return repoStoreDir(agentDir, storeIdOf({}, repoKeyOf(projectRootOf(base))), JOBS_DIR_NAME);
	}
	const { repoStoreDirFor } = await import("@gavin-hu/pi-bytefly/lib/record/store/store-paths.ts");
	return (
		await repoStoreDirFor(
			pi,
			base,
			agentDir,
			JOBS_DIR_NAME,
			() => registryDirFor(cwd),
			options.repo === undefined ? {} : { repo: options.repo },
		)
	).dir;
}

/**
 * A store resolver for one client: each working directory's store, resolved once.
 *
 * The identity is a git call, so the answer is kept; a failure is not, because a store that could
 * not be opened once is asked again rather than filed as a truth.
 */
export function createStoreResolver(
	registryDir: () => string | undefined,
	pi: Pick<ExtensionAPI, "exec"> | undefined,
): (cwd: string) => Promise<string> {
	const stores = new Map<string, Promise<string>>();
	return (cwd) => {
		const override = registryDir();
		const key = `${cwd}\u0000${override ?? ""}`;
		const kept = stores.get(key);
		if (kept !== undefined) return kept;
		const resolved = jobsDir(cwd, override, pi).catch((error: unknown) => {
			stores.delete(key);
			throw error;
		});
		stores.set(key, resolved);
		return resolved;
	};
}
