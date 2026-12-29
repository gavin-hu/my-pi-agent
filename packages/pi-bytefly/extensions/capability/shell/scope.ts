/**
 * Where a path lands, and the filesystem facts a shell command's effects are read against.
 *
 * Pure calls can be tested with a table; the extension passes the real functions. One resolver maps a
 * path to `workspace`, `temp`, `system`, `outside` or `secret`, following symlinks on the existing
 * ancestor so a link inside the checkout cannot walk a write out of it.
 */

import { realpathSync, statSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { basename, dirname, isAbsolute, join, resolve, sep } from "node:path";
import type { PathScope } from "@gavin-hu/pi-bytefly/lib/host/effects.ts";

/** Case folding for path comparison, per platform. */
function foldPath(platform: NodeJS.Platform): (value: string) => string {
	return (value) => (platform === "win32" ? value.toLowerCase() : value);
}

/** The existing spelling of a path, or the path itself when it cannot be read yet. */
function realOr(path: string): string {
	try {
		return realpathSync(path);
	} catch {
		return path;
	}
}

/** Whether `path` is `root` or sits below it, after the given fold. */
function within(path: string, root: string, fold: (value: string) => string): boolean {
	const key = fold(path);
	const base = fold(root);
	return key === base || key.startsWith(`${base}${sep}`);
}

/** Temp roots on this platform: `tmpdir`, POSIX `/tmp`, and their resolved spellings. */
function tempRoots(platform: NodeJS.Platform): string[] {
	const fold = foldPath(platform);
	const candidates = [tmpdir(), ...(platform === "win32" ? [] : ["/tmp"])];
	const roots = new Set<string>();
	for (const candidate of candidates) {
		const resolved = fold(resolve(candidate));
		roots.add(resolved);
		roots.add(fold(realOr(resolved)));
	}
	return [...roots];
}

/** The home directory with a leading `~`, `$HOME` or `${HOME}` expanded. */
function expandHome(raw: string): string {
	const home = homedir();
	if (raw === "~") return home;
	if (raw.startsWith("~/") || raw.startsWith("~\\")) return join(home, raw.slice(2));
	if (raw === "$HOME" || raw === "${HOME}") return home;
	if (raw.startsWith("$HOME/") || raw.startsWith("$HOME\\")) return join(home, raw.slice(6));
	if (raw.startsWith("${HOME}/") || raw.startsWith("${HOME}\\")) return join(home, raw.slice(8));
	return raw;
}

/** The normalized identity of a command path: home-expanded, absolute against `root`, case-folded on Windows. */
export function normalizeEffectPath(path: string, root: string, platform: NodeJS.Platform = process.platform): string {
	return foldPath(platform)(resolve(root, expandHome(path)));
}

/** The canonical spelling of a path, resolving the nearest existing ancestor for a target not made yet. */
function canonical(raw: string, root: string): string {
	const expanded = expandHome(raw);
	const target = isAbsolute(expanded) ? expanded : resolve(root, expanded);
	let current = resolve(target);
	const tail: string[] = [];
	for (;;) {
		try {
			const real = realpathSync(current);
			return tail.length === 0 ? real : join(real, ...tail.reverse());
		} catch {
			const parent = dirname(current);
			if (parent === current) return resolve(target);
			tail.push(basename(current));
			current = parent;
		}
	}
}

/** Sensitive home-relative roots: a read or write here asks even when the path also lands outside. */
const SECRET_HOME_ROOTS = [
	".ssh",
	".aws",
	".gnupg",
	".kube",
	".docker",
	".netrc",
	".npmrc",
	".pypirc",
	".git-credentials",
	".pi/agent",
	".config/gcloud",
];

/** Roots that belong to the machine rather than the session: readable, not a workspace write. */
function systemRoots(platform: NodeJS.Platform): string[] {
	if (platform === "win32") {
		return ["C:\\Windows", "C:\\Program Files", "C:\\Program Files (x86)"];
	}
	return ["/usr", "/bin", "/sbin", "/lib", "/lib64", "/opt", "/etc", "/System", "/Library"];
}

/** Options a path scope reads. */
export interface ScopeOptions {
	/** The session's active workspace root. */
	root: string;
	/** Platform whose paths and separators are read; defaults to the running one. */
	platform?: NodeJS.Platform;
}

/** Resolve one path to the surface it lands on. */
export function scopeOf(path: string, options: ScopeOptions): PathScope {
	const platform = options.platform ?? process.platform;
	const fold = foldPath(platform);
	const root = canonical(options.root, options.root);
	const target = canonical(path, root);
	const home = canonical(homedir(), homedir());
	const secrets = SECRET_HOME_ROOTS.map((entry) => canonical(join(home, entry), home));
	if (secrets.some((secret) => within(target, secret, fold))) return "secret";
	if (within(target, root, fold)) return "workspace";
	if (tempRoots(platform).some((temp) => within(target, temp, fold))) return "temp";
	if (systemRoots(platform).some((rootPath) => within(target, canonical(rootPath, rootPath), fold))) return "system";
	return "outside";
}

/** A resolver over one workspace root, for the shell effect extractor. */
export function scopeResolver(options: ScopeOptions): (path: string) => PathScope {
	return (path) => scopeOf(path, options);
}

/**
 * Whether a script an interpreter names is a runnable file inside the checkout.
 *
 * A script in the tree is a program someone can review, and it is allowed. Anything outside the
 * resolved checkout, a symlink escaping it, or any path under a temporary root answers "no": the
 * temp script is the fragment with a detour, and a script outside the checkout is not the reviewed
 * file.
 *
 * The comparison is case-folded on Windows, whose paths are: `C:\USERS\…\Temp\x.py` is the same
 * directory as `%TEMP%`, and a byte comparison would let its spelling walk out of the rule.
 */
export function existsIn(cwd: string, platform: NodeJS.Platform = process.platform): (path: string) => boolean {
	const fold = foldPath(platform);
	const root = resolve(cwd);
	const realRoot = realOr(root);
	const temps = tempRoots(platform);
	return (path) => {
		if (path.startsWith("-") || path.trim() === "") return false;
		const full = resolve(root, path);
		if (!within(full, root, fold)) return false;
		if (temps.some((temp) => within(full, temp, fold))) return false;
		let real: string;
		try {
			if (!statSync(full).isFile()) return false;
			real = realpathSync(full);
		} catch {
			return false;
		}
		if (!within(real, realRoot, fold)) return false;
		if (temps.some((temp) => within(real, temp, fold))) return false;
		return true;
	};
}

/** Whether a path is under a temporary root, where shell output is not an in-place edit. */
export function temporaryIn(cwd: string, platform: NodeJS.Platform = process.platform): (path: string) => boolean {
	const fold = foldPath(platform);
	const root = resolve(cwd);
	const temps = tempRoots(platform);
	return (path) => {
		if (path.trim() === "") return false;
		const full = resolve(root, path);
		const real = realOr(full);
		return temps.some((temp) => within(full, temp, fold) || within(real, temp, fold));
	};
}

/** Whether a path word looks like a file target rather than a shell literal. */
export function looksLikePath(word: string): boolean {
	return word !== "" && !word.startsWith("&") && !/^\d+$/.test(word);
}
