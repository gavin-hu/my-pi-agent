/**
 * Finding an executable on the host's PATH without starting a process.
 *
 * Git, CodeGraph and the job daemon each asked the same question — is this program on
 * PATH, and where — so the walk over PATH directories, Windows' PATHEXT suffixes and the
 * executable bit lives here once. Value-only: the environment and platform are parameters,
 * so a suite covers a platform without running on it.
 */

import { accessSync, constants, statSync } from "node:fs";
import { delimiter, join } from "node:path";

/** The directories on PATH, reading `PATH` or Windows' `Path`, split and empty entries dropped. */
export function pathDirs(env: NodeJS.ProcessEnv = process.env): string[] {
	return (env.PATH ?? env.Path ?? "").split(delimiter).filter((dir) => dir !== "");
}

/** What a caller knows about the host whose PATH it asks; each field defaults to this process. */
interface PathSearch {
	/** The environment holding PATH (and PATHEXT on Windows). */
	env?: NodeJS.ProcessEnv;
	/** The platform whose executable naming applies. */
	platform?: NodeJS.Platform;
	/** The PATH directories to search, when a caller already split or injected them. */
	path?: readonly string[];
	/** The candidate file names, when a caller needs a different spelling than the platform default. */
	names?: readonly string[];
}

/** A program's candidate file names on one platform, from PATHEXT on Windows. */
function candidateNames(name: string, env: NodeJS.ProcessEnv, platform: NodeJS.Platform): string[] {
	if (platform !== "win32") return [name];
	const extensions = (env.PATHEXT ?? ".COM;.EXE;.BAT;.CMD").split(";").filter((ext) => ext !== "");
	return extensions.map((ext) => `${name}${ext.toLowerCase()}`);
}

/**
 * The first executable `name` on PATH, as its full path, or `undefined` when none is.
 *
 * The first match wins, as a shell would. On Windows the PATHEXT suffixes are tried rather
 * than the bare name, because a shell never runs a suffixless Windows program either.
 */
export function findExecutable(name: string, search: PathSearch = {}): string | undefined {
	const env = search.env ?? process.env;
	const platform = search.platform ?? process.platform;
	const dirs = search.path ?? pathDirs(env);
	const names = search.names ?? candidateNames(name, env, platform);
	for (const dir of dirs) {
		for (const candidateName of names) {
			const candidate = join(dir, candidateName);
			try {
				if (!statSync(candidate).isFile()) continue;
				accessSync(candidate, constants.X_OK);
				return candidate;
			} catch {
				// Not an executable here; keep looking.
			}
		}
	}
	return undefined;
}
