/**
 * Shell path expansion and escape checks for the worktree guard.
 *
 * The shell grammar itself lives in `lib/host/shell.ts`, beside the other extensions that read a
 * command line; this module keeps the two worktree questions built on that reading: does a path
 * expand outside the root, and does a command carry a construct whose target cannot be inspected.
 */

import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { isInsideReal } from "@gavin-hu/pi-bytefly/lib/host/real-path.ts";

/**
 * Expand `~` and environment variables so a path that only leaves the worktree
 * after shell expansion is still caught. `unresolved` marks a value that cannot
 * be expanded statically (unknown variable, `$`, backtick, `~user`); callers
 * treat it as escaping, because guessing could allow a bypass.
 */
export function expandShellPath(raw: string): { path?: string; unresolved: boolean } {
	let value = raw;
	if (value === "~") value = homedir();
	else if (value.startsWith("~/")) value = join(homedir(), value.slice(2));
	else if (value.startsWith("~")) return { unresolved: true };

	let unresolved = false;
	value = value.replace(/\$\{([A-Za-z_][A-Za-z0-9_]*)\}|\$([A-Za-z_][A-Za-z0-9_]*)/g, (match, braced, plain) => {
		const name = braced ?? plain;
		const env = process.env[name];
		if (env === undefined) {
			unresolved = true;
			return match;
		}
		return env;
	});
	if (value.includes("$") || value.includes("`")) unresolved = true;
	return { path: value, unresolved };
}

/**
 * Whether a shell path argument leaves the worktree once expanded.
 *
 * Resolved through symlinks, as the file tools are: a link committed in the repository — or one a
 * command just made with `ln -s` — makes a target that reads as inside and writes outside, and
 * `pathEscapes` is what the redirect, `cd` and git-flag rules all ask.
 */
export function pathEscapes(root: string, raw: string): boolean {
	const expanded = expandShellPath(raw);
	if (expanded.unresolved || !expanded.path) return true;
	return !isInsideReal(root, resolve(root, expanded.path));
}

/**
 * Constructs whose text does not spell out the git command that runs. Exported
 * so the `tool_call` handler counts exactly the commands this check would have
 * refused, instead of guessing at a second list.
 */
export function isUnverifiable(command: string): boolean {
	return /\$\(|`|\$\{!|\beval\b|\b(?:sh|bash|zsh|dash|ksh)\s+-c\b/.test(command);
}
