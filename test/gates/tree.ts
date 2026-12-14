/**
 * The tree a law reads, instead of the disk.
 *
 * A law is pure over a `Tree`, which is what lets one loop hand it the repository and another hand
 * it a tree with one thing put back. Production reads through the same interface, so a law cannot
 * quietly reach the filesystem for a path its fixture never had — and a fixture is
 * `treeOf({ "lib/x.ts": "…" })` rather than a temp directory.
 *
 * The tree is a text seam on purpose. A law that needs bytes (a PNG's header), a process (`git tag`)
 * or a loaded module (a registered tool) is not a law — it stays a root contract, and
 * `test/gates/migration.ts` names it with the reason.
 */

import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { posixPath } from "../helpers/files.ts";
import { filesIn, relative, repo } from "../helpers/scan.ts";
import { packagesOf } from "./graph.ts";

/** What a law reads: every file the tree holds, and each one's text. */
export interface Tree {
	/** One file's text, or `undefined` when the tree holds no such path. */
	text(path: string): string | undefined;
	/** Every path the tree holds, repository-relative and posix, sorted. */
	paths(): readonly string[];
}

/** A tree as a case writes one: the files it holds, and nothing else. */
export function treeOf(files: Readonly<Record<string, string>>): Tree {
	const paths = Object.keys(files).sort();
	return { text: (path) => files[path], paths: () => paths };
}

/** The same tree with the named files added or replaced: what a law's broken fixture is made of. */
export function withFiles(tree: Tree, changed: Readonly<Record<string, string>>): Tree {
	const paths = [...new Set([...tree.paths(), ...Object.keys(changed)])].sort();
	return { text: (path) => changed[path] ?? tree.text(path), paths: () => paths };
}

/**
 * The trees a law may read, and the root's own files beside them.
 *
 * It is the directory set the layout and documentation gates already walk, not the whole checkout:
 * a build's cache, a `node_modules` and this tooling's own state are not the repository's text.
 */
const ROOTS = [
	"assets",
	"docs",
	"extensions",
	"lib",
	"packages",
	"scripts",
	"skills",
	"test",
	"themes",
	".github",
] as const;

/** Every root-level file, as the repository holds them: the manifests, the entry docs, the changelog. */
function rootFiles(): string[] {
	return readdirSync(repo)
		.filter((name) => statSync(join(repo, name)).isFile())
		.sort();
}

/** One path's text, or `undefined` when the tree cannot answer for it. */
function readMaybe(path: string): string | undefined {
	try {
		if (!statSync(join(repo, path)).isFile()) return undefined;
		return readFileSync(join(repo, path), "utf-8");
	} catch {
		return undefined;
	}
}

/** Paths a law never reads: an installed dependency's tree, and this tooling's own cache. */
const NOT_THE_TREES = ["node_modules", ".pi", ".codegraph"];

/** Whether a repository path belongs to something no law may read. */
function unreadable(path: string): boolean {
	return path.split("/").some((segment) => NOT_THE_TREES.includes(segment));
}

/**
 * The repository, read on demand and cached per path.
 *
 * Lazy rather than eager so a law that reads two files does not pay for the tree, and cached so two
 * laws reading the changelog read it once. A package's `node_modules` is under `packages/` now, which
 * is a root the tree walks: a manifest there is a dependency's, not one of this repository's packages.
 */
export function realTree(): Tree {
	const cache = new Map<string, string | undefined>();
	let paths: readonly string[] | undefined;
	return {
		text(path) {
			if (!cache.has(path)) cache.set(path, readMaybe(path));
			return cache.get(path);
		},
		paths() {
			paths ??= [
				...rootFiles().filter((path) => !unreadable(path)),
				...ROOTS.filter((root) => existsSync(join(repo, root))).flatMap((root) =>
					filesIn(join(repo, root))
						.map((file) => posixPath(relative(file)))
						.filter((path) => !unreadable(path)),
				),
			];
			return paths;
		},
	};
}

/** The roots a renderer rule scans: every extension's own sources, and `lib/`'s. */
export const SCANNED_ROOTS: readonly string[] = ["extensions/", "lib/"] as const;

/** The roots an extension-only rule scans. */
export const EXTENSION_ROOTS: readonly string[] = ["extensions/"] as const;

/** One directory kind as a repository prefix under a package: `extensions/` under the base, whichever root that is. */
export function prefixIn(root: string, kind: string): string {
	const named = kind.endsWith("/") ? kind : `${kind}/`;
	return root === "" ? named : `${root}/${named}`;
}

/**
 * Every repository prefix of one kind across the packages that have it: each package's `extensions/`.
 *
 * A rule names the kind and the packages supply the location, so one rule reads a tree with a single
 * root and a tree with four without a row per layout.
 */
export function kindDirs(tree: Tree, kind: string): string[] {
	const found = new Set<string>();
	const paths = tree.paths();
	for (const pkg of packagesOf(tree)) {
		const prefix = prefixIn(pkg.root, kind);
		if (paths.some((path) => path.startsWith(prefix))) found.add(prefix);
	}
	return [...found].sort();
}

/** Every directory a walk over these kinds starts from, across every package. */
export function sourceRoots(tree: Tree, kinds: readonly string[] = SCANNED_ROOTS): string[] {
	return kinds.flatMap((kind) => kindDirs(tree, kind));
}

/** Every suite the tree holds: a `*.test.ts` under `test/`, beside a package's extension or `lib/`, or under `scripts/`. */
export function suitePaths(tree: Tree): string[] {
	const roots = ["test/", ...sourceRoots(tree), ...kindDirs(tree, "scripts/")];
	return tree
		.paths()
		.filter((path) => path.endsWith(".test.ts") && roots.some((root) => path.startsWith(root)))
		.sort();
}

/** Every package-level contract: the suites under `test/`, which have no module to sit beside. */
export function rootSuites(tree: Tree): string[] {
	return tree
		.paths()
		.filter((path) => path.startsWith("test/") && path.endsWith(".test.ts"))
		.sort();
}

/** Every source module under the named kinds — `.ts`, suites excluded — sorted. */
export function sourcePaths(tree: Tree, roots: readonly string[] = SCANNED_ROOTS): string[] {
	const prefixes = sourceRoots(tree, roots);
	return tree
		.paths()
		.filter((path) => prefixes.some((prefix) => path.startsWith(prefix)))
		.filter((path) => path.endsWith(".ts") && !path.endsWith(".test.ts"));
}
