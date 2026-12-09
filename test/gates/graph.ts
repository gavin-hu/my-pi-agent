/**
 * The import graph, read from a `Tree` rather than the disk.
 *
 * `test/helpers/graph.ts` answers the same questions for the suites, but it takes a path and reads the
 * file itself — so a law handed a fixture could not use it, and a law that reached the disk would be
 * exactly the cheat this wave removes. This module is the seam: specifiers from a file's text, a
 * relative specifier resolved against the tree's own paths, and a closure walk from one entry.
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

/**
 * The path a relative specifier names, or `undefined` when the tree holds none.
 *
 * A specifier may carry its extension or leave it off — `./x.ts`, `./x`, `./dir` — so the candidates
 * are tried in that order and the first the tree holds wins. A bare package name is not the tree's
 * business and answers `undefined`.
 */
export function resolveSpecifier(tree: Tree, from: string, specifier: string): string | undefined {
	if (!specifier.startsWith(".")) return undefined;
	const at = join(dirOf(from), specifier);
	const candidates = [at, `${at}.ts`, `${at}/index.ts`];
	return candidates.find((candidate) => tree.text(candidate) !== undefined);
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

/** The extension `extensions/<name>/index.ts` entries the tree holds, sorted. */
export function entriesOf(tree: Tree): string[] {
	return tree
		.paths()
		.filter((path) => path.startsWith("extensions/") && path.endsWith("/index.ts"))
		.filter((path) => path.split("/").length === 3)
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
