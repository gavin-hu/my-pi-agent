/**
 * The packages the repository publishes, as one shape read two ways.
 *
 * A tree that publishes five packages has one question asked of it in several places: which roots
 * exist, what each one is called, which entries it declares, what it publishes, and what it depends
 * on. `test/gates/graph.ts` asks it of a `Tree` so a law stays pure over a fixture, and the disk-side
 * gates ask it of the checkout. Both read the same manifest here, so a rule and a fixture cannot
 * disagree about what a package is.
 *
 * The root package is in the list with `root: ""`. It is a package like the others — the difference
 * is only that its sources sit at the repository root until the split moves them.
 */

import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { repo } from "./root.ts";

/** The directory a focused pack sits in, beside the root package. */
export const PACKAGES_DIR = "packages";

/** One `package.json`, read as the questions a gate asks of it. */
export interface PackageManifest {
	/** The directory the manifest sits in, `""` at the repository root. */
	readonly root: string;
	/** The name a specifier addresses it by, `""` when the manifest names none. */
	readonly name: string;
	/** Whether it publishes at all: a workspace root that ships nothing says `true` here. */
	readonly private: boolean;
	/** `pi.extensions` as written, `[]` when the manifest declares none. */
	readonly entries: readonly string[];
	/** The `files` globs its tarball carries, `[]` when it names none. */
	readonly files: readonly string[];
	/** The runtime packages it declares, by name. */
	readonly dependencies: readonly string[];
}

/** The string members of a value that may be an array, and nothing else. */
function stringsOf(value: unknown): string[] {
	if (!Array.isArray(value)) return [];
	return value.filter((item): item is string => typeof item === "string");
}

/** The keys of a value that may be an object, and nothing else. */
function keysOf(value: unknown): string[] {
	if (typeof value !== "object" || value === null) return [];
	return Object.keys(value);
}

/**
 * What one manifest says, or `undefined` when it is absent or does not parse.
 *
 * A manifest that cannot be read is no package rather than an error: a gate walks what the tree holds,
 * and a half-written file is a path the next read will answer for.
 */
export function manifestAt(root: string, text: string | undefined): PackageManifest | undefined {
	if (text === undefined) return undefined;
	let parsed: unknown;
	try {
		parsed = JSON.parse(text);
	} catch {
		return undefined;
	}
	if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return undefined;
	const manifest = parsed as {
		name?: unknown;
		private?: unknown;
		pi?: { extensions?: unknown };
		files?: unknown;
		dependencies?: unknown;
	};
	return {
		root,
		name: typeof manifest.name === "string" ? manifest.name : "",
		private: manifest.private === true,
		entries: stringsOf(manifest.pi?.extensions),
		files: stringsOf(manifest.files),
		dependencies: keysOf(manifest.dependencies),
	};
}

/** One repository-relative path's text, or `undefined` when the checkout holds no file there. */
function readMaybe(path: string): string | undefined {
	try {
		return readFileSync(join(repo, path), "utf-8");
	} catch {
		return undefined;
	}
}

/** Every directory directly under `packages/`, sorted; `[]` before the directory exists. */
export function packageDirs(): string[] {
	const at = join(repo, PACKAGES_DIR);
	if (!existsSync(at) || !statSync(at).isDirectory()) return [];
	return readdirSync(at)
		.filter((name) => statSync(join(at, name)).isDirectory())
		.sort();
}

/**
 * Every package the checkout publishes: the root's manifest first, then each `packages/*` that has
 * one. A directory under `packages/` with no manifest is not a package yet, and answers nothing.
 *
 * Read once: a law asks this per path it classifies, and the checkout does not change under a run.
 */
let known: PackageManifest[] | undefined;

export function packageRoots(): PackageManifest[] {
	if (known !== undefined) return known;
	const roots: PackageManifest[] = [];
	const root = manifestAt("", readMaybe("package.json"));
	if (root !== undefined) roots.push(root);
	for (const name of packageDirs()) {
		const at = `${PACKAGES_DIR}/${name}`;
		const manifest = manifestAt(at, readMaybe(`${at}/package.json`));
		if (manifest !== undefined) roots.push(manifest);
	}
	known = roots;
	return known;
}

/** The package a repository-relative path belongs to: the deepest root that names it. */
export function packageOf(
	path: string,
	roots: readonly PackageManifest[] = packageRoots(),
): PackageManifest | undefined {
	let found: PackageManifest | undefined;
	for (const root of roots) {
		if (root.root !== "" && !path.startsWith(`${root.root}/`)) continue;
		if (found === undefined || root.root.length > found.root.length) found = root;
	}
	return found;
}

/** A repository-relative path as its own package spells it: `lib/base/text.ts`, whichever root holds it. */
export function packageRelative(path: string, roots: readonly PackageManifest[] = packageRoots()): string {
	const pkg = packageOf(path, roots);
	return pkg === undefined || pkg.root === "" ? path : path.slice(pkg.root.length + 1);
}
