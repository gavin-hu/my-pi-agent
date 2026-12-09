/**
 * Path handling shared by the extensions that resolve a target a person typed.
 *
 * The file-browse extension serves files under a root, the worktree guards keep tool
 * calls inside the active worktree, and the doc extension canonicalizes the path
 * it hands a parser; all must answer the same question — is a resolved target
 * the root itself or beneath it? Keeping the predicates here means the guards
 * cannot drift apart.
 *
 * `normalizeTarget` is the step before all of that: the argument a command received,
 * unwrapped from what the editor's completion wrote around it. `isInside` compares path
 * strings, which is this module's whole job — the symlink-resolving answer is
 * `host/real-path.ts`'s, because reading a link is the machine's work and not this floor's.
 * `lastSegment` names the part a path ends in — the directory a session is read as, the last
 * folder of a root-relative page.
 *
 * One spelling rule, stated here because four functions read it: `posixPath` is the
 * POSIX spelling this package prints, compares and encodes in, and its separators come
 * from `node:path` rather than from a typed character — `win32.sep` as well as
 * `posix.sep`, because git prints forward slashes on Windows and a page served here may
 * name a root another platform built.
 *
 * No runtime dependency beyond `node:path`.
 */

import { isAbsolute, posix, relative, sep, win32 } from "node:path";
import { stripControlChars } from "./text.ts";

/** The separators a path may arrive with, taken from `node:path` rather than typed. */
const SEPARATORS = [win32.sep, posix.sep] as const;

/**
 * Strip Pi's `@` file-mention prefix and any surrounding quotes from a target.
 * The editor's `@` completion keeps the `@` in the text, so `/open @src/app.ts`
 * and `/open @"my file.txt"` must be unwrapped before resolving. Control
 * characters are removed first so a pasted path cannot smuggle an escape into
 * the process arguments or the notification.
 */
export function normalizeTarget(raw: string): string {
	let target = stripControlChars(raw).trim();
	if (target.startsWith("@")) target = target.slice(1).trim();
	const quoted = (target.startsWith('"') && target.endsWith('"')) || (target.startsWith("'") && target.endsWith("'"));
	if (target.length >= 2 && quoted) target = target.slice(1, -1);
	return target.trim();
}

/** `value` in the POSIX spelling this package prints, compares and encodes in. */
export function posixPath(value: string): string {
	return SEPARATORS.reduce((out, separator) => out.split(separator).join(posix.sep), value);
}

/** Whether `target` is `root` itself or sits underneath it. */
export function isInside(root: string, target: string): boolean {
	const rel = relative(root, target);
	return rel === "" || (rel !== ".." && !rel.startsWith(`..${sep}`) && !isAbsolute(rel));
}

/**
 * The segment a path ends in, with trailing separators and a root ignored.
 *
 * `posixPath` normalises first, so a path git printed on Windows and a path built by
 * this platform give the same answer; a path that has no segment — `/`, or the empty
 * string — yields the empty string rather than its own punctuation.
 */
export function lastSegment(path: string): string {
	return posixPath(path).split(posix.sep).filter(Boolean).at(-1) ?? "";
}

/**
 * Percent-encode each segment of a root-relative path, keeping its separators.
 *
 * A URL is built from a path git printed, and a path may hold a space, a `#` or a `?`:
 * encoding per segment keeps the separators readable while the segments are safe.
 */
export function encodePath(rel: string): string {
	return posixPath(rel)
		.split(posix.sep)
		.filter(Boolean)
		.map((segment) => encodeURIComponent(segment))
		.join(posix.sep);
}
