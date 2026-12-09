/**
 * The import graph, read from a `Tree` rather than the disk.
 *
 * `test/helpers/graph.ts` answers the same questions for the suites, but it takes a path and reads the
 * file itself — so a law handed a fixture could not use it, and a law that reached the disk would be
 * exactly the cheat this wave removes. This module is the seam: specifiers from a file's text, a
 * specifier resolved against the tree's own paths, and a closure walk from one entry.
 *
 * A package specifier resolves through the `package.json` that names it, so nothing here spells a
 * layout: `@gavin-hu/bytefly/lib/x` is `lib/x` under the package root that declares `@gavin-hu/bytefly`,
 * which is the repository root today and `packages/bytefly` once the trees move.
 *
 * It answers the *placement* question, which is about who depends on a module rather than when they pay
 * for it: every edge counts, a dynamic `import()` and an `import type` included.
 */

import ts from "typescript";
import type { Tree } from "./tree.ts";

/** One file's specifiers, in source order, with the line each was written on. */
export interface Edge {
	readonly line: number;
	readonly specifier: string;
	/** Whether this edge loads a value: false for a type-only form, which costs nothing at register. */
	readonly loadsValue: boolean;
}

/** One parse per file per tree: a closure walks the same module many times. */
const parsed = new WeakMap<Tree, Map<string, Edge[]>>();

/** Every module specifier one file names: a static import or export, a dynamic import, a `require`. */
export function edgesOf(tree: Tree, path: string, staticOnly = false): Edge[] {
	const cache = parsed.get(tree) ?? new Map<string, Edge[]>();
	parsed.set(tree, cache);
	const key = staticOnly ? `static:${path}` : path;
	const seen = cache.get(key);
	if (seen !== undefined) return seen;
	const edges = parseEdges(tree, path, staticOnly);
	cache.set(key, edges);
	return edges;
}

/** The parse itself: one file's specifiers, in source order. */
function parseEdges(tree: Tree, path: string, staticOnly: boolean): Edge[] {
	const text = tree.text(path);
	if (text === undefined) return [];
	const file = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
	const found: Edge[] = [];
	const lineOf = (node: ts.Node): number => file.getLineAndCharacterOfPosition(node.getStart(file)).line + 1;
	const record = (node: ts.Node, literal: ts.Node | undefined, loadsValue = true): void => {
		if (literal !== undefined && ts.isStringLiteralLike(literal)) {
			found.push({ line: lineOf(node), specifier: literal.text, loadsValue });
		}
	};
	const visit = (node: ts.Node): void => {
		if (ts.isImportDeclaration(node)) record(node, node.moduleSpecifier, node.importClause?.isTypeOnly !== true);
		else if (ts.isExportDeclaration(node)) record(node, node.moduleSpecifier, node.isTypeOnly !== true);
		if (!staticOnly && ts.isCallExpression(node)) {
			const callee = node.expression;
			const dynamic =
				callee.kind === ts.SyntaxKind.ImportKeyword ||
				(ts.isIdentifier(callee) && callee.text === "require") ||
				(ts.isPropertyAccessExpression(callee) && callee.name.text === "require");
			if (dynamic) record(node, node.arguments[0]);
		}
		ts.forEachChild(node, visit);
	};
	visit(file);
	return staticOnly ? found.filter((edge) => edge.loadsValue) : found;
}

/** A repository-relative path's directory, posix-spelled, `""` at the root. */
function dirOf(path: string): string {
	const slash = path.lastIndexOf("/");
	return slash === -1 ? "" : path.slice(0, slash);
}

/** `base` joined with `relative`, with `.` and `..` folded and no leading `./`. */
export function join(base: string, relative: string): string {
	const parts = [...(base === "" ? [] : base.split("/")), ...relative.split("/")];
	const folded: string[] = [];
	for (const part of parts) {
		if (part === "" || part === ".") continue;
		if (part === "..") {
			folded.pop();
			continue;
		}
		folded.push(part);
	}
	return folded.join("/");
}

/** One `package.json` the tree holds: the directory it roots, its name, and the entries it declares. */
interface Package {
	/** The directory the manifest sits in, `""` at the repository root. */
	readonly root: string;
	/** The name a specifier addresses it by, `""` when the manifest names none. */
	readonly name: string;
	/** `pi.extensions` as written, `[]` when the manifest declares none. */
	readonly entries: readonly string[];
}

/** One read of the tree's manifests: a closure resolves an edge per edge, and each parse is the same one. */
const packaged = new WeakMap<Tree, Package[]>();

/** What one manifest says, or `undefined` when the tree holds no manifest there or it does not parse. */
function manifestOf(text: string | undefined): Omit<Package, "root"> | undefined {
	if (text === undefined) return undefined;
	let parsed: unknown;
	try {
		parsed = JSON.parse(text);
	} catch {
		return undefined;
	}
	if (typeof parsed !== "object" || parsed === null) return undefined;
	const manifest = parsed as { name?: unknown; pi?: { extensions?: unknown } };
	const declared = manifest.pi?.extensions;
	return {
		name: typeof manifest.name === "string" ? manifest.name : "",
		entries: Array.isArray(declared) ? declared.filter((entry): entry is string => typeof entry === "string") : [],
	};
}

/** Every package the tree holds: each manifest it can read, with the directory that roots it. */
function packagesIn(tree: Tree): Package[] {
	const cached = packaged.get(tree);
	if (cached !== undefined) return cached;
	const found: Package[] = [];
	for (const path of tree.paths()) {
		if (path !== "package.json" && !path.endsWith("/package.json")) continue;
		const manifest = manifestOf(tree.text(path));
		if (manifest !== undefined) found.push({ root: dirOf(path), ...manifest });
	}
	packaged.set(tree, found);
	return found;
}

/** The first of a path's three candidates the tree holds: as written, with `.ts`, or a directory's index. */
function existing(tree: Tree, at: string): string | undefined {
	return [at, `${at}.ts`, `${at}/index.ts`].find((candidate) => tree.text(candidate) !== undefined);
}

/**
 * The tree path a package specifier names under the package root that declares it, or `undefined`.
 *
 * `@gavin-hu/bytefly/lib/x` names `lib/x` under whichever root the tree gives that name, so this reader
 * never spells a layout: the repository root today, `packages/bytefly` once the trees move. A specifier
 * that names no package the tree holds is not the tree's business, and one that climbs out of its package
 * answers nothing rather than folding into a path beside it.
 */
function packagePath(tree: Tree, specifier: string): string | undefined {
	const parts = specifier.split("/");
	const scoped = specifier.startsWith("@");
	const name = parts.slice(0, scoped ? 2 : 1).join("/");
	const rest = parts.slice(scoped ? 2 : 1);
	// A package name alone names a manifest's own entry points, which are the runtime's question; `..`
	// would fold to a path beside the package, which no specifier may reach.
	if (rest.length === 0 || rest.includes("..")) return undefined;
	const pkg = packagesIn(tree).find((candidate) => candidate.name === name);
	return pkg === undefined ? undefined : join(pkg.root, rest.join("/"));
}

/**
 * The path a specifier names, or `undefined` when the tree holds none.
 *
 * A specifier may carry its extension or leave it off — `./x.ts`, `./x`, `./dir` — so the candidates
 * are tried in that order and the first the tree holds wins; a package specifier (`@gavin-hu/x/lib/y`)
 * gets the same three, rooted at the package that declares the name. A host package, an unknown one or
 * a bare package name answers `undefined`.
 */
export function resolveSpecifier(tree: Tree, from: string, specifier: string): string | undefined {
	if (specifier.startsWith(".")) return existing(tree, join(dirOf(from), specifier));
	const at = packagePath(tree, specifier);
	return at === undefined ? undefined : existing(tree, at);
}

/**
 * The tree's files a module reaches: itself, and everything under it, transitively.
 *
 * `staticOnly` follows import and export declarations alone, which is what a *cost* question asks —
 * what an entry evaluates when it registers — where placement asks who depends on a module and
 * counts a deferred load too.
 */
export function reach(tree: Tree, entry: string, staticOnly = false): Set<string> {
	const seen = new Set<string>();
	const queue = [entry];
	while (queue.length > 0) {
		const path = queue.pop();
		if (path === undefined || seen.has(path)) continue;
		seen.add(path);
		for (const edge of edgesOf(tree, path, staticOnly)) {
			const target = resolveSpecifier(tree, path, edge.specifier);
			if (target !== undefined && !seen.has(target)) queue.push(target);
		}
	}
	return seen;
}

/**
 * Every entry the tree's manifests declare, sorted — `pi.extensions` is the authority, not a directory.
 *
 * Each declaration is resolved against the package root that wrote it, so `./extensions/board/index.ts`
 * at the root and at `packages/bytefly` are the same answer to two layouts. A directory holding an
 * `index.ts` that no manifest declares is not an entry: the manifest is a claim, and this reads the
 * claim. An entry's name is the directory holding it (`entryName`, in `test/helpers/graph.ts`), which is
 * why a package root cannot change what an extension is called.
 */
export function entriesOf(tree: Tree): string[] {
	return packagesIn(tree)
		.flatMap((pkg) => pkg.entries.map((entry) => join(pkg.root, entry)))
		.sort();
}

/** The machine's own roots: a floor that reads a file, spawns a process or opens a socket is not a
 * floor — it is `host/`, which owns the machine, or a surface above it. */
const IO_ROOTS: readonly string[] = [
	"node:fs",
	"node:child_process",
	"node:net",
	"node:http",
	"node:https",
	"node:tls",
	"node:dgram",
];

/** One import as a floor rule reads it. */
export interface FloorEdge {
	readonly file: string;
	readonly line: number;
	readonly specifier: string;
}

/** The specifiers that reach the machine from the floor. */
export function ioOffenders(specs: readonly FloorEdge[]): string[] {
	return specs.flatMap((spec) => {
		if (!spec.file.startsWith("lib/base/") || spec.file.endsWith(".test.ts")) return [];
		if (!IO_ROOTS.some((root) => spec.specifier === root || spec.specifier.startsWith(`${root}/`))) return [];
		return [`${spec.file}:${spec.line}: names ${spec.specifier} — the floor holds no I/O; put it in host/`];
	});
}
