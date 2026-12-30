/**
 * Recoverability evidence for a delete: whether a path is tracked by git and currently clean, so a
 * removed file or directory can be restored from history or the index.
 *
 * This is evidence, not a guarantee: any failure (no git, not a repository, timeout, untracked or
 * ignored content inside a directory) answers `false`, which leaves the atom irreversible and the
 * call at `ask`. It is consulted only for delete atoms, so the rest of the session pays no git I/O.
 */

import { execFileSync } from "node:child_process";
import { realpathSync } from "node:fs";
import { isAbsolute, relative, resolve } from "node:path";
import { pathFold } from "@gavin-hu/pi-bytefly/lib/host/platform.ts";

/** Options a recoverability predicate reads. */
export interface RestorableOptions {
	/** The session workspace root (a git worktree or checkout). */
	root: string;
	platform?: NodeJS.Platform;
	/** The git executable; defaults to `git` on PATH. */
	git?: string;
	/** Budget for one git query in milliseconds; defaults to 2000. */
	timeoutMs?: number;
}

function realOr(path: string): string {
	try {
		return realpathSync(path);
	} catch {
		return path;
	}
}

function run(git: string, root: string, args: readonly string[], timeoutMs: number): { ok: boolean; out: string } {
	try {
		const out = execFileSync(git, ["-C", root, ...args], {
			encoding: "utf8",
			stdio: ["ignore", "pipe", "ignore"],
			timeout: timeoutMs,
			windowsHide: true,
		});
		return { ok: true, out };
	} catch (error) {
		const failed = error as { status?: number | null; stdout?: string };
		return { ok: false, out: typeof failed.stdout === "string" ? failed.stdout : "" };
	}
}

/** A predicate answering whether a path inside the root is tracked and clean. */
export function restorableIn(options: RestorableOptions): (path: string) => boolean {
	const root = resolve(options.root);
	const realRoot = realOr(root);
	const git = options.git ?? "git";
	const timeoutMs = options.timeoutMs ?? 2000;
	const fold = pathFold(options.platform ?? process.platform);
	const contains = (base: string, target: string): boolean => {
		const rel = relative(fold(base), fold(target));
		return rel === "" || (!rel.startsWith("..") && !isAbsolute(rel));
	};
	return (path) => {
		if (path.trim() === "") return false;
		const full = resolve(root, path);
		const real = realOr(full);
		const useReal = contains(realRoot, real);
		if (!useReal && !contains(root, full)) return false;
		const base = useReal ? realRoot : root;
		const relativePath = relative(fold(base), fold(useReal ? real : full));
		if (relativePath === "" || relativePath.startsWith("..") || isAbsolute(relativePath)) return false;
		const tracked = run(git, root, ["ls-files", "--error-unmatch", "--", relativePath], timeoutMs);
		if (!tracked.ok) return false;
		const status = run(
			git,
			root,
			["status", "--porcelain", "--untracked-files=all", "--ignored", "--", relativePath],
			timeoutMs,
		);
		return status.ok && status.out.trim() === "";
	};
}
