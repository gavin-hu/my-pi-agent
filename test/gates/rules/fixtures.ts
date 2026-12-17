/**
 * The fixture directories, and the six rules that keep them a harness rather than a second tree.
 *
 * `test/helpers/fixtures/` and each package's own `fixtures/` hold the modules a suite builds its
 * world from. Six kinds of drift are mechanical and therefore gated: a module no suite reaches, an
 * export no file outside the directory reads, a stem the shared helpers already own, a *double* whose
 * name a helper's export repeats, a module-level binding a second suite could share, and a file that
 * is neither a capability module nor one of the committed binaries under `files/`.
 *
 * The rules read the tree, so a fixture's reach is the import graph a law can walk — and the readers
 * are the files whose text names `fixtures/`, because a module that never spells the directory cannot
 * read from it, while a fixture is always a candidate since a sibling imports it as `./picker.ts`.
 */

import ts from "typescript";
import { bindingsOf, edgesOf, packagesOf, resolveSpecifier } from "../graph.ts";
import type { Law } from "../law.ts";
import { type Tree, withFiles } from "../tree.ts";

/** The workspace's own harness; package-local harnesses sit under each pack's root. */
const FIXTURES = "test/helpers/fixtures";

/** The shared doubles, whose names a fixture may not shadow. */
const HELPERS = "test/helpers";

/** The one directory under `fixtures/` that holds committed bytes rather than a module. */
const BINARIES = "files";

/** Whether `path` sits under `dir`. */
function under(dir: string, path: string): boolean {
	return path.startsWith(`${dir}/`);
}

/** A path relative to one directory. */
function relativeTo(dir: string, path: string): string {
	return path.slice(dir.length + 1);
}

/** Every fixture root: the workspace's own, then each pack's `fixtures/` directory. */
function fixtureRoots(tree: Tree): readonly string[] {
	return [
		FIXTURES,
		...packagesOf(tree)
			.filter((pkg) => pkg.root !== "")
			.map((pkg) => `${pkg.root}/fixtures`),
	];
}

/** The fixture root a path belongs to, or `undefined` when it sits outside every harness. */
function fixtureRootOf(tree: Tree, path: string): string | undefined {
	return fixtureRoots(tree).find((root) => under(root, path));
}

/** The modules the fixture roots hold: `.ts` files directly under a root, sorted. */
function fixtureModules(tree: Tree): string[] {
	const modules: string[] = [];
	for (const root of fixtureRoots(tree)) {
		modules.push(
			...tree
				.paths()
				.filter(
					(path) => under(root, path) && relativeTo(root, path).split("/").length === 1 && path.endsWith(".ts"),
				),
		);
	}
	return modules.sort();
}

/** Every suite in the tree: a `.test.ts` under a source root, the dev scripts or the workspace's tests. */
function suites(tree: Tree): string[] {
	return tree.paths().filter((path) => path.endsWith(".test.ts") && fixtureRootOf(tree, path) === undefined);
}

/** The files whose text could name a fixture root, plus the fixtures themselves. */
function candidateReaders(tree: Tree): string[] {
	return tree
		.paths()
		.filter(
			(path) =>
				path.endsWith(".ts") &&
				(fixtureRootOf(tree, path) !== undefined || (tree.text(path) ?? "").includes("fixtures/")),
		);
}

/** Every module a set of entries reaches by static import, never leaving the tests and fixtures. */
function reachedFrom(tree: Tree, entries: readonly string[]): Set<string> {
	const seen = new Set<string>();
	const queue = [...entries];
	while (queue.length > 0) {
		const path = queue.shift() as string;
		if (seen.has(path)) continue;
		seen.add(path);
		for (const edge of edgesOf(tree, path)) {
			if (edge.deferred) continue;
			const target = resolveSpecifier(tree, path, edge.specifier);
			if (target !== undefined && (target.startsWith("test/") || fixtureRootOf(tree, target) !== undefined)) {
				queue.push(target);
			}
		}
	}
	return seen;
}

/** What each module in a set binds from the modules it names, keyed by the resolved target. */
function bindingsInto(tree: Tree, files: readonly string[]): Map<string, { names: Set<string>; namespace: boolean }> {
	const read = new Map<string, { names: Set<string>; namespace: boolean }>();
	for (const file of files) {
		for (const binding of bindingsOf(tree, file)) {
			const target = resolveSpecifier(tree, file, binding.specifier);
			if (target === undefined) continue;
			const seen = read.get(target) ?? { names: new Set<string>(), namespace: false };
			for (const name of binding.names) seen.names.add(name);
			seen.namespace = seen.namespace || binding.namespace;
			read.set(target, seen);
		}
	}
	return read;
}

/** One parsed module, read once per law run. */
function sourceOf(tree: Tree, path: string): ts.SourceFile | undefined {
	const text = tree.text(path);
	if (text === undefined) return undefined;
	return ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
}

/** Whether a declaration carries `export`. */
function isExported(statement: ts.Statement): boolean {
	const modifiers = ts.canHaveModifiers(statement) ? ts.getModifiers(statement) : undefined;
	return modifiers?.some((modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword) ?? false;
}

/** The names a module exports, as its own declarations spell them. */
function exportNames(tree: Tree, path: string): string[] {
	const source = sourceOf(tree, path);
	if (source === undefined) return [];
	const names: string[] = [];
	for (const statement of source.statements) {
		if (!isExported(statement)) continue;
		if (
			ts.isFunctionDeclaration(statement) ||
			ts.isClassDeclaration(statement) ||
			ts.isInterfaceDeclaration(statement) ||
			ts.isTypeAliasDeclaration(statement) ||
			ts.isEnumDeclaration(statement)
		) {
			if (statement.name) names.push(statement.name.text);
		} else if (ts.isVariableStatement(statement)) {
			for (const declaration of statement.declarationList.declarations) {
				if (ts.isIdentifier(declaration.name)) names.push(declaration.name.text);
			}
		}
	}
	return names.sort();
}

/** The names a module declares as a function or a class: the double a reader narrows by name. */
function callableNames(tree: Tree, path: string): string[] {
	const source = sourceOf(tree, path);
	if (source === undefined) return [];
	const names: string[] = [];
	for (const statement of source.statements) {
		if (!isExported(statement)) continue;
		if ((ts.isFunctionDeclaration(statement) || ts.isClassDeclaration(statement)) && statement.name) {
			names.push(statement.name.text);
		}
	}
	return names.sort();
}

/** Whether a module holds a `let`, a `var`, or a `Map`/`WeakMap` a second suite could share. */
function holdsState(tree: Tree, path: string): boolean {
	const source = sourceOf(tree, path);
	if (source === undefined) return false;
	for (const statement of source.statements) {
		if (!ts.isVariableStatement(statement)) continue;
		const mutable =
			(statement.declarationList.flags & ts.NodeFlags.Let) !== 0 ||
			statement.declarationList.flags === ts.NodeFlags.None;
		const container = statement.declarationList.declarations.some((declaration) => {
			const initializer = declaration.initializer;
			if (!initializer || !ts.isNewExpression(initializer) || !ts.isIdentifier(initializer.expression)) return false;
			return ["Map", "WeakMap"].includes(initializer.expression.text);
		});
		if (mutable || container) return true;
	}
	return false;
}

/** A module's stem: its file name without `.ts`. */
function stem(path: string): string {
	return path.slice(path.lastIndexOf("/") + 1, -".ts".length);
}

export const fixtures: Law = {
	id: "fixtures",
	why: "every fixture is reached from a suite and read outside it, shadows no shared helper, keeps no module state, and is a capability module or a file under files/",
	check(tree: Tree): string[] {
		const modules = fixtureModules(tree);
		if (modules.length === 0) return [`${FIXTURES} holds no module; the harness this law guards is gone`];
		const problems: string[] = [];

		const reached = reachedFrom(tree, suites(tree));
		for (const path of modules) {
			if (!reached.has(path)) problems.push(`${path}: no suite reaches it — delete it`);
		}

		const read = bindingsInto(tree, candidateReaders(tree));
		for (const path of modules) {
			const seen = read.get(path);
			if (seen?.namespace === true) continue;
			for (const name of exportNames(tree, path)) {
				if (seen?.names.has(name) !== true) problems.push(`${path}: ${name} is read by nothing outside the directory`);
			}
		}

		const helpers = tree
			.paths()
			.filter((path) => under(HELPERS, path) && fixtureRootOf(tree, path) === undefined && path.endsWith(".ts"));
		const ownedStems = new Set(helpers.map(stem));
		const ownedCallables = new Set(helpers.flatMap((path) => callableNames(tree, path)));
		for (const path of modules) {
			if (ownedStems.has(stem(path))) problems.push(`${path}: a shared helper owns that stem — name it <capability>`);
			for (const name of callableNames(tree, path)) {
				if (ownedCallables.has(name)) problems.push(`${path}: ${name} repeats a shared helper's double`);
			}
			if (holdsState(tree, path)) problems.push(`${path}: module-level state — carry it in the harness's closure`);
		}

		for (const root of fixtureRoots(tree)) {
			const at = `${root}/`;
			for (const path of tree.paths().filter((entry) => entry.startsWith(at))) {
				const inside = relativeTo(root, path);
				if (inside.split("/").length === 1) {
					if (!inside.endsWith(".ts")) {
						problems.push(`${path}: the directory holds capability modules and files/ only`);
					}
				} else if (!inside.startsWith(`${BINARIES}/`) || inside.endsWith(".ts")) {
					problems.push(`${path}: only ${BINARIES}/ may hold committed bytes`);
				}
			}
		}
		return problems;
	},
	broken(tree: Tree): Tree {
		// A fixture nothing reads in each root: the module the next session forgot to delete, and the
		// package-local copy that proves both roots are scanned.
		const packRoot = fixtureRoots(tree).find((root) => root !== FIXTURES) ?? FIXTURES;
		return withFiles(tree, {
			[`${FIXTURES}/ghost.ts`]: "export const nothingReads = 1;\n",
			[`${packRoot}/ghost.ts`]: "export const nothingReads = 1;\n",
		});
	},
};
