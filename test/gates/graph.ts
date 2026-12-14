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
import { manifestAt, type PackageManifest } from "../helpers/packages.ts";
import type { Tree } from "./tree.ts";

/** One file's specifiers, in source order, with the line each was written on. */
export interface Edge {
	readonly line: number;
	readonly specifier: string;
	/** Whether this edge loads a value: false for a type-only form, which costs nothing at register. */
	readonly loadsValue: boolean;
	/**
	 * Whether the edge is a dynamic `import()`: the one form that loads after the module initialises.
	 *
	 * `loadsValue: false` covers two unlike things — a type-only form, which `tsc` erases, and this — so
	 * a rule asking "is this a deferral" asks here rather than inferring it from `loadsValue`.
	 */
	readonly deferred: boolean;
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
	const record = (node: ts.Node, literal: ts.Node | undefined, loadsValue = true, deferred = false): void => {
		if (literal !== undefined && ts.isStringLiteralLike(literal)) {
			found.push({ line: lineOf(node), specifier: literal.text, loadsValue, deferred });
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
			if (dynamic) record(node, node.arguments[0], true, true);
		}
		ts.forEachChild(node, visit);
	};
	visit(file);
	return staticOnly ? found.filter((edge) => edge.loadsValue) : found;
}

/** One import clause: the specifier as written, the names it reads, and whether it takes the module whole. */
export interface Binding {
	readonly specifier: string;
	/** Every exported name the clause reads, `default` included. */
	readonly names: readonly string[];
	/** Whether the clause takes the module whole, which reads every export it has. */
	readonly namespace: boolean;
}

/** The names one import or re-export clause takes from the module it names. */
function boundNamesOf(node: ts.ImportDeclaration | ts.ExportDeclaration): Omit<Binding, "specifier"> {
	if (ts.isImportDeclaration(node)) {
		const clause = node.importClause;
		if (!clause) return { names: [], namespace: false };
		const names = clause.name ? ["default"] : [];
		const named = clause.namedBindings;
		if (!named) return { names, namespace: false };
		if (ts.isNamespaceImport(named)) return { names, namespace: true };
		return {
			names: [...names, ...named.elements.map((element) => (element.propertyName ?? element.name).text)],
			namespace: false,
		};
	}
	const clause = node.exportClause;
	if (!clause || !ts.isNamedExports(clause)) return { names: [], namespace: true };
	return { names: clause.elements.map((element) => (element.propertyName ?? element.name).text), namespace: false };
}

/**
 * What each import or re-export clause in one module binds, in source order.
 *
 * `edgesOf` answers *that* a module is named, which is what a placement rule asks. A rule asking
 * *which* of its exports another module reads needs this: `import { a as b }` reads `a`, a
 * side-effect import binds nothing, and a namespace import reads everything.
 */
export function bindingsOf(tree: Tree, path: string): Binding[] {
	const text = tree.text(path);
	if (text === undefined) return [];
	const file = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
	const found: Binding[] = [];
	const visit = (node: ts.Node): void => {
		if (ts.isImportDeclaration(node)) {
			if (ts.isStringLiteral(node.moduleSpecifier)) {
				found.push({ specifier: node.moduleSpecifier.text, ...boundNamesOf(node) });
			}
		} else if (ts.isExportDeclaration(node) && node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)) {
			found.push({ specifier: node.moduleSpecifier.text, ...boundNamesOf(node) });
		} else if (ts.isImportEqualsDeclaration(node) && ts.isExternalModuleReference(node.moduleReference)) {
			const expression = node.moduleReference.expression;
			if (ts.isStringLiteral(expression)) found.push({ specifier: expression.text, names: [], namespace: true });
		}
		ts.forEachChild(node, visit);
	};
	visit(file);
	return found;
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

/** One read of the tree's manifests: a closure resolves an edge per edge, and each parse is the same one. */
const packaged = new WeakMap<Tree, PackageManifest[]>();

/**
 * Every package the tree holds: each manifest it can read, with the directory that roots it.
 *
 * The manifest shape is `test/helpers/packages.ts`'s, so a disk-side gate and a rule handed a
 * fixture agree about what a package is. Read from the tree rather than the checkout, so a law
 * stays pure and a fixture can hold two packages in four files.
 */
export function packagesOf(tree: Tree): PackageManifest[] {
	const cached = packaged.get(tree);
	if (cached !== undefined) return cached;
	const found: PackageManifest[] = [];
	for (const path of tree.paths()) {
		if (path !== "package.json" && !path.endsWith("/package.json")) continue;
		const manifest = manifestAt(dirOf(path), tree.text(path));
		if (manifest !== undefined) found.push(manifest);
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
	const pkg = packagesOf(tree).find((candidate) => candidate.name === name);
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
 * Each declaration is resolved against the package root that wrote it, so `./extensions/team/index.ts`
 * at the root and at `packages/bytefly` are the same answer to two layouts. A directory holding an
 * `index.ts` that no manifest declares is not an entry: the manifest is a claim, and this reads the
 * claim. An entry's name is the directory holding it (`entryName`, in `test/helpers/graph.ts`), which is
 * why a package root cannot change what an extension is called.
 */
export function entriesOf(tree: Tree): string[] {
	return packagesOf(tree)
		.flatMap((pkg) => pkg.entries.map((entry) => join(pkg.root, entry)))
		.sort();
}

/** The package a tree path belongs to: the deepest root that names it, or nothing for no package. */
export function packageOfPath(tree: Tree, path: string): PackageManifest | undefined {
	let found: PackageManifest | undefined;
	for (const pkg of packagesOf(tree)) {
		if (pkg.root !== "" && !path.startsWith(`${pkg.root}/`)) continue;
		if (found === undefined || pkg.root.length > found.root.length) found = pkg;
	}
	return found;
}

/** A tree path as its own package spells it: `lib/base/text.ts`, whichever root holds it. */
export function insideOf(tree: Tree, path: string): string {
	const pkg = packageOfPath(tree, path);
	return pkg === undefined || pkg.root === "" ? path : path.slice(pkg.root.length + 1);
}

/**
 * Every packaged skill's own directory, by the name its directory gives it.
 *
 * A skill is a directory holding a `SKILL.md` — the loader's own rule — and the packs' skills no longer
 * share one root: `board-triage` is the team pack's while `next` is the base's. A law that read a single
 * root would stop seeing whichever skill moved, and go on counting the ones left behind.
 */
export function skillDirs(tree: Tree): Map<string, string> {
	const dirs = new Map<string, string>();
	for (const path of tree.paths()) {
		if (!path.endsWith("/SKILL.md")) continue;
		const dir = path.slice(0, path.length - "/SKILL.md".length);
		dirs.set(dir.slice(dir.lastIndexOf("/") + 1), dir);
	}
	return dirs;
}

/** The directory a named skill sits in, wherever the package that ships it roots it. */
export function skillDir(tree: Tree, name: string): string | undefined {
	return skillDirs(tree).get(name);
}

/**
 * Where a shipped theme lives: `themes/<name>.json` under the package that owns the themes.
 *
 * Read by kind rather than spelled, so a law about the palette reads the same file before and after
 * the themes move into the package that publishes them.
 */
export function themePath(tree: Tree, name: string): string {
	const found = tree.paths().find((path) => path.endsWith(`/themes/${name}.json`));
	return found ?? `themes/${name}.json`;
}

/**
 * Whether a path is a module the runtime loads: a source file under `extensions/` or `lib/`.
 *
 * Read through `insideOf`, like every other rule that names a kind: the tree is repo-relative
 * (`packages/<pkg>/…`), so a filter asking for a bare `lib/` prefix answers no module at all — which
 * is what this one did until #1704, leaving `import-cycles` green over an empty walk.
 */
function isValueSource(tree: Tree, path: string): boolean {
	if (!path.endsWith(".ts") || path.endsWith(".test.ts") || path.endsWith(".d.ts")) return false;
	const inside = insideOf(tree, path);
	return inside.startsWith("extensions/") || inside.startsWith("lib/");
}

/**
 * Every module the runtime loads, as {@link valueCycles} walks them.
 *
 * Exported so a law can hold a floor over what was walked: a cycle list cannot tell "no cycles" from
 * "no modules", and a law that passes over an empty walk is the bug #1704 fixes.
 */
export function valueSources(tree: Tree): string[] {
	return tree
		.paths()
		.filter((path) => isValueSource(tree, path))
		.sort();
}

/**
 * Every set of source modules that load each other's values, largest first.
 *
 * The instrument for an init-order failure (#1608). A cycle is the only shape that can hand a module a
 * binding the runtime has not initialised yet, so its absence is what separates "this tree cannot do
 * that" from "this pane is stale" — the two panes that threw `Cannot access 'TOOL_LANES' before
 * initialization` on a sound tree, and the `TOOL_LANES` nobody could place. A module found here is a
 * module whose order matters.
 *
 * Only a *static value* edge counts (`edgesOf(..., true)`): a dynamic `import()` runs after the module
 * finished initialising, so it cannot read a binding too early, and `import type` is erased. `*.test.ts`
 * is out — a suite is not loaded by the runtime — and each returned set is sorted, so a failure prints
 * the same line twice on one tree.
 */
export function valueCycles(tree: Tree): string[][] {
	const paths = valueSources(tree);
	const graph = new Map<string, string[]>();
	for (const path of paths) {
		const targets: string[] = [];
		for (const edge of edgesOf(tree, path, true)) {
			const target = resolveSpecifier(tree, path, edge.specifier);
			if (target !== undefined) targets.push(target);
		}
		graph.set(path, targets);
	}
	// Tarjan, iteratively: a repository's modules are a few hundred deep at worst, but a law that blew
	// the stack on one pathological chain would fail the gate with a stack trace instead of a sentence.
	const index = new Map<string, number>();
	const low = new Map<string, number>();
	const onStack = new Set<string>();
	const stack: string[] = [];
	const sets: string[][] = [];
	let next = 0;
	for (const root of paths) {
		if (index.has(root)) continue;
		const work: { node: string; at: number }[] = [{ node: root, at: 0 }];
		while (work.length > 0) {
			const frame = work[work.length - 1];
			if (frame === undefined) break;
			const { node } = frame;
			if (frame.at === 0) {
				index.set(node, next);
				low.set(node, next);
				next += 1;
				stack.push(node);
				onStack.add(node);
			}
			const targets = (graph.get(node) ?? []).filter((target) => graph.has(target));
			const target = targets[frame.at];
			if (target !== undefined) {
				frame.at += 1;
				if (!index.has(target)) work.push({ node: target, at: 0 });
				else if (onStack.has(target)) low.set(node, Math.min(low.get(node) ?? 0, index.get(target) ?? 0));
				continue;
			}
			work.pop();
			const parent = work[work.length - 1]?.node;
			if (parent !== undefined) low.set(parent, Math.min(low.get(parent) ?? 0, low.get(node) ?? 0));
			if (low.get(node) !== index.get(node)) continue;
			const set: string[] = [];
			for (let member = stack.pop(); member !== undefined; member = stack.pop()) {
				onStack.delete(member);
				set.push(member);
				if (member === node) break;
			}
			const selfEdge = set.length === 1 && (graph.get(node) ?? []).includes(node);
			if (set.length > 1 || selfEdge) sets.push(set.sort());
		}
	}
	return sets.sort((left, right) => right.length - left.length || (left[0] ?? "").localeCompare(right[0] ?? ""));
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
