/**
 * Where a path lands, and the filesystem facts a shell command's effects are read against.
 *
 * Pure calls can be tested with a table; the extension passes the real functions. One resolver maps a
 * path to `workspace`, `temp`, `system`, `outside` or `secret`, following symlinks on the existing
 * ancestor so a link inside the checkout cannot walk a write out of it. A resolver canonicalizes its
 * root, home and sensitive roots once, so every path in a session reuses those answers.
 */

import { realpathSync, statSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { basename, dirname, isAbsolute, join, resolve, sep } from "node:path";
import type { PathScope } from "@gavin-hu/pi-bytefly/lib/host/effects.ts";
import { pathFold, systemRoots, tempCandidates } from "@gavin-hu/pi-bytefly/lib/host/platform.ts";

/** Filesystem seams a resolver reads; tests inject them to count canonicalization. */
export interface ScopeIO {
	realpath(path: string): string;
	homedir(): string;
	tmpdir(): string;
}

const machineIO: ScopeIO = {
	realpath: (path) => realpathSync(path),
	homedir: () => homedir(),
	tmpdir: () => tmpdir(),
};

/** The existing spelling of a path, or the path itself when it cannot be read yet. */
function realOr(path: string, io: ScopeIO): string {
	try {
		return io.realpath(path);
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
	const fold = pathFold(platform);
	const roots = new Set<string>();
	for (const candidate of tempCandidates(platform, machineIO.tmpdir())) {
		const raw = resolve(candidate);
		roots.add(fold(raw));
		roots.add(fold(realOr(raw, machineIO)));
	}
	return [...roots];
}

/** The home directory with a leading `~`, `$HOME` or `${HOME}` expanded. */
function expandHome(raw: string, home: string): string {
	if (raw === "~") return home;
	if (raw.startsWith("~/") || raw.startsWith("~\\")) return join(home, raw.slice(2));
	if (raw === "$HOME" || raw === "${HOME}") return home;
	if (raw.startsWith("$HOME/") || raw.startsWith("$HOME\\")) return join(home, raw.slice(6));
	if (raw.startsWith("${HOME}/") || raw.startsWith("${HOME}\\")) return join(home, raw.slice(8));
	return raw;
}

/** The normalized identity of a command path: home-expanded, absolute against `root`, case-folded on Windows. */
export function normalizeEffectPath(path: string, root: string, platform: NodeJS.Platform = process.platform): string {
	return pathFold(platform)(resolve(root, expandHome(path, homedir())));
}

interface CanonicalContext {
	readonly home: string;
	readonly io: ScopeIO;
	readonly known: ReadonlyMap<string, string>;
}

/** The canonical spelling of a path, resolving the nearest existing ancestor for a target not made yet. */
function canonical(raw: string, root: string, context: CanonicalContext): string {
	const expanded = expandHome(raw, context.home);
	const target = isAbsolute(expanded) ? expanded : resolve(root, expanded);
	let current = resolve(target);
	const tail: string[] = [];
	for (;;) {
		const known = context.known.get(current);
		if (known !== undefined) return tail.length === 0 ? known : join(known, ...tail.reverse());
		try {
			const real = context.io.realpath(current);
			return tail.length === 0 ? real : join(real, ...tail.reverse());
		} catch {
			const parent = dirname(current);
			if (parent === current) return resolve(target);
			tail.push(basename(current));
			current = parent;
		}
	}
}

/**
 * Sensitive home-relative roots and files: a read or write here asks even when the path also lands
 * outside. Pi's own configuration and records under `.pi/agent` stay ordinary files; only its
 * credential stores are listed here.
 */
const SECRET_HOME_PATHS = [
	".ssh",
	".aws",
	".gnupg",
	".kube",
	".docker",
	".netrc",
	".npmrc",
	".pypirc",
	".git-credentials",
	".config/gcloud",
	".pi/agent/auth.json",
	".pi/agent/mcp-auth.json",
	".pi/agent/wechat/credentials.json",
];

/** Options a path scope reads. */
export interface ScopeOptions {
	/** The session's active workspace root. */
	root: string;
	/** The repository family root (main checkout or worktree root); enables the `checkout` rung. */
	repoRoot?: string;
	/** Platform whose paths and separators are read; defaults to the running one. */
	platform?: NodeJS.Platform;
	/** Filesystem seams for fixtures; omitted uses the running machine. */
	io?: Partial<ScopeIO>;
}

/** Resolve one path to the surface it lands on. */
export function scopeOf(path: string, options: ScopeOptions): PathScope {
	return scopeResolver(options)(path);
}

/** A resolver over one workspace root, for the shell effect extractor. */
export function scopeResolver(options: ScopeOptions): (path: string) => PathScope {
	const platform = options.platform ?? process.platform;
	const io: ScopeIO = {
		realpath: options.io?.realpath ?? machineIO.realpath,
		homedir: options.io?.homedir ?? machineIO.homedir,
		tmpdir: options.io?.tmpdir ?? machineIO.tmpdir,
	};
	const fold = pathFold(platform);
	const homeRaw = io.homedir();
	const home = canonical(homeRaw, homeRaw, { home: homeRaw, io, known: new Map() });
	const known = new Map<string, string>();
	known.set(resolve(homeRaw), home);
	const rootRaw = resolve(options.root);
	const root = canonical(rootRaw, rootRaw, { home: homeRaw, io, known });
	known.set(rootRaw, root);
	const repoRaw = options.repoRoot === undefined ? undefined : resolve(options.repoRoot);
	const repo = repoRaw === undefined ? undefined : canonical(repoRaw, repoRaw, { home: homeRaw, io, known });
	if (repoRaw !== undefined && repo !== undefined) known.set(repoRaw, repo);
	const secrets = SECRET_HOME_PATHS.map((entry) => {
		const raw = resolve(homeRaw, entry);
		const canon = canonical(raw, homeRaw, { home: homeRaw, io, known });
		known.set(raw, canon);
		return canon;
	});
	const temps = new Set<string>();
	for (const candidate of tempCandidates(platform, io.tmpdir())) {
		const raw = resolve(candidate);
		const canon = canonical(raw, raw, { home: homeRaw, io, known });
		known.set(raw, canon);
		temps.add(fold(raw));
		temps.add(fold(canon));
	}
	const systems = systemRoots(platform).map((path) => {
		const raw = resolve(path);
		const canon = canonical(raw, raw, { home: homeRaw, io, known });
		known.set(raw, canon);
		return canon;
	});
	const context: CanonicalContext = { home: homeRaw, io, known };
	const tempList = [...temps];
	return (path) => {
		const target = canonical(path, rootRaw, context);
		if (secrets.some((secret) => within(target, secret, fold))) return "secret";
		if (within(target, root, fold)) return "workspace";
		if (repo !== undefined && within(target, repo, fold)) return "checkout";
		if (tempList.some((temp) => within(target, temp, fold))) return "temp";
		if (systems.some((system) => within(target, system, fold))) return "system";
		return "outside";
	};
}

/** Home-relative startup and configuration files that change later execution when written. */
const PROTECTED_HOME_FILES = [
	".bashrc",
	".bash_profile",
	".profile",
	".zshrc",
	".zprofile",
	".zshenv",
	".config/fish/config.fish",
];

/** Repo-relative paths whose write changes policy or runs code on later git activity. */
const PROTECTED_REPO_PATHS = [".pi", ".git/hooks", ".git/config"];

/** Options a protected-surface predicate reads. */
export interface ProtectedOptions extends ScopeOptions {
	/** Pi's agent directory; defaults to `<home>/.pi/agent`. */
	agentDir?: string;
}

/**
 * Whether a path lands on a surface whose write changes later decisions or startups: Pi's agent
 * configuration, shell startup files, the project `.pi` documents and git hooks/config.
 */
export function protectedIn(options: ProtectedOptions): (path: string) => boolean {
	const platform = options.platform ?? process.platform;
	const io: ScopeIO = {
		realpath: options.io?.realpath ?? machineIO.realpath,
		homedir: options.io?.homedir ?? machineIO.homedir,
		tmpdir: options.io?.tmpdir ?? machineIO.tmpdir,
	};
	const fold = pathFold(platform);
	const homeRaw = io.homedir();
	const home = canonical(homeRaw, homeRaw, { home: homeRaw, io, known: new Map() });
	const known = new Map<string, string>();
	known.set(resolve(homeRaw), home);
	const rootRaw = resolve(options.root);
	const root = canonical(rootRaw, rootRaw, { home: homeRaw, io, known });
	known.set(rootRaw, root);
	const repoRaw = resolve(options.repoRoot ?? options.root);
	const repo = repoRaw === rootRaw ? root : canonical(repoRaw, repoRaw, { home: homeRaw, io, known });
	known.set(repoRaw, repo);
	const context: CanonicalContext = { home: homeRaw, io, known };
	const protectedRoots: string[] = [];
	const addRoot = (raw: string, base: string): void => {
		protectedRoots.push(canonical(raw, base, context));
	};
	addRoot(resolve(options.agentDir ?? join(homeRaw, ".pi", "agent")), homeRaw);
	for (const file of PROTECTED_HOME_FILES) addRoot(resolve(homeRaw, file), homeRaw);
	for (const base of new Set([rootRaw, repoRaw])) {
		for (const entry of PROTECTED_REPO_PATHS) addRoot(resolve(base, entry), base);
	}
	return (path) => {
		const target = canonical(path, rootRaw, context);
		return protectedRoots.some((root) => within(target, root, fold));
	};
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
export function existsIn(
	cwd: string,
	platform: NodeJS.Platform = process.platform,
	boundary?: string,
): (path: string) => boolean {
	const fold = pathFold(platform);
	const root = resolve(cwd);
	const base = resolve(boundary ?? cwd);
	const realBase = realOr(base, machineIO);
	const temps = tempRoots(platform);
	return (path) => {
		if (path.startsWith("-") || path.trim() === "") return false;
		const full = resolve(root, path);
		if (!within(full, base, fold)) return false;
		if (temps.some((temp) => within(full, temp, fold))) return false;
		let real: string;
		try {
			if (!statSync(full).isFile()) return false;
			real = realpathSync(full);
		} catch {
			return false;
		}
		if (!within(real, realBase, fold)) return false;
		if (temps.some((temp) => within(real, temp, fold))) return false;
		return true;
	};
}

/** Whether a path is under a temporary root, where shell output is not an in-place edit. */
export function temporaryIn(cwd: string, platform: NodeJS.Platform = process.platform): (path: string) => boolean {
	const fold = pathFold(platform);
	const root = resolve(cwd);
	const temps = tempRoots(platform);
	return (path) => {
		if (path.trim() === "") return false;
		const full = resolve(root, path);
		const real = realOr(full, machineIO);
		return temps.some((temp) => within(full, temp, fold) || within(real, temp, fold));
	};
}

/** Whether a path word looks like a file target rather than a shell literal. */
export function looksLikePath(word: string): boolean {
	return word !== "" && !word.startsWith("&") && !/^\d+$/.test(word);
}
