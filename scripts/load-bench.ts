/**
 * Load benchmark (dev tooling).
 *
 * Pi imports each extension with its own module cache — `createJiti(…, { moduleCache: false })`
 * — so a shared `lib/` module is transformed and evaluated once *per importing entry*,
 * and the package's load cost is the sum of what each entry drags in. This script
 * asks two different questions about that cost, and keeps them apart:
 *
 * - **Deterministic, and read here:** how many local modules an entry statically
 *   evaluates, and which modules more than one entry evaluates. This script walks the graph
 *   itself. Nothing here gates on time.
 * - **Wall-clock, and read by a person:** what those modules cost to transform and
 *   evaluate. The host packages are warmed in the child first, because every
 *   session pays them once whatever this package does; the number that varies is
 *   the entry's own graph.
 *
 *   load-bench.ts              the tables above
 *   reading() below           the walk this script reads
 */

import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import type { Node } from "typescript";
import {
	createSourceFile,
	forEachChild,
	isCallExpression,
	isExportDeclaration,
	isExternalModuleReference,
	isImportDeclaration,
	isImportEqualsDeclaration,
	isNamespaceImport,
	isStringLiteral,
	ScriptTarget,
	SyntaxKind,
} from "typescript";
import { displayPath } from "@gavin-hu/pi-bytefly/lib/base/text.ts";
import { printTable } from "./cli.ts";

/** The repository root this script reads. */
const repo = join(import.meta.dir, "..");

/** The package name of each manifest, for resolving workspace specifiers. */
function packageRoots(): Array<{ name: string; root: string }> {
	const roots: Array<{ name: string; root: string }> = [];
	const readName = (path: string): string | undefined => {
		try {
			const parsed = JSON.parse(readFileSync(path, "utf-8")) as { name?: unknown };
			return typeof parsed.name === "string" ? parsed.name : undefined;
		} catch {
			return undefined;
		}
	};
	const rootName = readName(join(repo, "package.json"));
	if (rootName !== undefined) roots.push({ name: rootName, root: "" });
	const packagesDir = join(repo, "packages");
	if (existsSync(packagesDir)) {
		for (const dir of readdirSync(packagesDir).sort()) {
			const name = readName(join(packagesDir, dir, "package.json"));
			if (name !== undefined) roots.push({ name, root: `packages/${dir}` });
		}
	}
	return roots;
}

/** Whether an import or re-export loads a runtime value (a bare `import "x"` does). */
function bindsValue(node: Node): boolean {
	if (isExportDeclaration(node)) return !node.isTypeOnly;
	if (!isImportDeclaration(node)) return true;
	const clause = node.importClause;
	if (!clause) return true;
	if (clause.isTypeOnly) return false;
	if (clause.name) return true;
	const named = clause.namedBindings;
	if (!named) return false;
	if (isNamespaceImport(named)) return true;
	return named.elements.some((element) => !element.isTypeOnly);
}

/** One specifier a module names: where it is, what it says, and whether it loads a value. */
interface ImportEdge {
	line: number;
	specifier: string;
	loadsValue: boolean;
	deferred: boolean;
}

/** Every specifier one module names, in source order. */
function importEdges(file: string): ImportEdge[] {
	const source = createSourceFile(file, readFileSync(file, "utf-8"), ScriptTarget.Latest, true);
	const found: ImportEdge[] = [];
	const lineOf = (node: Node): number => source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1;
	const visit = (node: Node): void => {
		if (isImportDeclaration(node) || isExportDeclaration(node)) {
			const specifier = node.moduleSpecifier;
			if (specifier && isStringLiteral(specifier))
				found.push({ line: lineOf(node), specifier: specifier.text, loadsValue: bindsValue(node), deferred: false });
		} else if (isImportEqualsDeclaration(node) && isExternalModuleReference(node.moduleReference)) {
			const expression = node.moduleReference.expression;
			if (isStringLiteral(expression))
				found.push({ line: lineOf(node), specifier: expression.text, loadsValue: true, deferred: false });
		} else if (isCallExpression(node) && node.expression.kind === SyntaxKind.ImportKeyword) {
			const argument = node.arguments[0];
			if (argument !== undefined && isStringLiteral(argument))
				found.push({ line: lineOf(node), specifier: argument.text, loadsValue: false, deferred: true });
		}
		forEachChild(node, visit);
	};
	forEachChild(source, visit);
	return found;
}

/** The specifiers one module loads at import time. */
function staticSpecifiersOf(file: string): string[] {
	return importEdges(file)
		.filter((edge) => edge.loadsValue)
		.map((edge) => edge.specifier);
}

/** The package a bare specifier names, or `null` for a path or a host built-in. */
function packageOf(specifier: string): string | null {
	if (specifier.startsWith(".") || specifier.startsWith("/")) return null;
	if (specifier.startsWith("node:") || specifier.startsWith("bun:")) return null;
	const parts = specifier.split("/");
	if (specifier.startsWith("@")) return parts.length >= 2 ? `${parts[0]}/${parts[1]}` : null;
	return parts[0] || null;
}

let knownRoots: Array<{ name: string; root: string }> | undefined;

/** The file a workspace package's own specifier names, or `null` for a host package or a stranger. */
function resolvePackage(specifier: string): string | null {
	const name = packageOf(specifier);
	if (name === null) return null;
	knownRoots ??= packageRoots();
	const pkg = knownRoots.find((entry) => entry.name === name);
	if (pkg === undefined) return null;
	const rest = specifier.slice(name.length + 1);
	if (rest === "") return null;
	const base = pkg.root === "" ? rest : `${pkg.root}/${rest}`;
	const at = join(repo, base);
	for (const candidate of [at, `${at}.ts`, `${at}.tsx`, join(at, "index.ts")]) {
		if (existsSync(candidate) && statSync(candidate).isFile()) return candidate;
	}
	return null;
}

/** The file a relative specifier resolves to, or `null` when it is not a source file here. */
function resolveFile(from: string, specifier: string): string | null {
	if (!specifier.startsWith(".")) return resolvePackage(specifier);
	const base = resolve(dirname(from), specifier);
	for (const candidate of [base, `${base}.ts`, `${base}.tsx`, join(base, "index.ts")]) {
		if (existsSync(candidate) && statSync(candidate).isFile()) return candidate;
	}
	return null;
}

/** Every local module one entrypoint loads statically, its entry included. */
function staticGraph(entry: string, read: (file: string) => string[] = staticSpecifiersOf): Set<string> {
	const seen = new Set<string>();
	const queue = [entry];
	while (queue.length > 0) {
		const file = queue.shift() as string;
		if (seen.has(file)) continue;
		seen.add(file);
		for (const specifier of read(file)) {
			const target = resolveFile(file, specifier);
			if (target !== null) queue.push(target);
		}
	}
	return seen;
}

/** Every entry `package.json`'s `pi` manifest declares, resolved, in manifest order. */
export function manifestEntries(packageRoot: string): string[] {
	const manifest = JSON.parse(readFileSync(join(packageRoot, "package.json"), "utf-8")) as {
		pi?: { extensions?: string[] };
	};
	return (manifest.pi?.extensions ?? []).map((path) => resolve(packageRoot, path));
}

/** An entry's name: the directory that holds it. */
function entryName(entry: string): string {
	return entry.split(/[\\/]/).at(-2) ?? "";
}

/** A read of one module's static specifiers, memoised for the length of a row. */
function cachedSpecifiers(read: (file: string) => string[] = staticSpecifiersOf): (file: string) => string[] {
	const cache = new Map<string, string[]>();
	return (file) => {
		const seen = cache.get(file);
		if (seen !== undefined) return seen;
		const specifiers = read(file);
		cache.set(file, specifiers);
		return specifiers;
	};
}

/** Children per entry. Each pays the entry's graph once, so a repeat is a new process. */
const RUNS = 3;

/** One entry's static graph, and how much of it another entry pays again. */
export interface GraphRow {
	/** The extension's name, from its entry path. */
	name: string;
	/** The entry module Pi is handed. */
	entry: string;
	/** Local modules this entry evaluates at registration. */
	modules: number;
	/** How many of them are `lib/` — the shared modules each entry re-evaluates. */
	lib: number;
	/** How many another entry also reaches, so this is the duplication this entry adds. */
	shared: number;
}

/** How many of the most-shared modules the second table prints. */
export const SHARED_ROWS = 10;

/** One module more than one entry evaluates: the duplication, named. */
export interface SharedModule {
	/** Its path from the package root, posix-spelled — the form the docs quote. */
	file: string;
	/** How many entries evaluate it. */
	entries: number;
}

/** What the whole manifest evaluates, and how much of it is the same module twice. */
export interface Reading {
	rows: GraphRow[];
	/** Every entry's modules, added up — the evaluations one session pays. */
	evaluations: number;
	/** Distinct modules behind them. */
	unique: number;
	/**
	 * Every module more than one entry evaluates, most-shared first.
	 *
	 * The list is the same count the totals agree with — a module evaluated `k` times
	 * contributes `k - 1` to `evaluations - unique` — so the paragraph that names the hot
	 * modules quotes one reading rather than a second, hand-kept number.
	 */
	shared: SharedModule[];
}

/** What one entry evaluates, and the `lib/` and duplicated parts of it. */
function rowOf(entry: string, modules: Set<string>, packageRoot: string, times: ReadonlyMap<string, number>): GraphRow {
	const libDir = join(packageRoot, "lib");
	return {
		name: entryName(entry),
		entry,
		modules: modules.size,
		lib: [...modules].filter((file) => file.startsWith(libDir)).length,
		shared: [...modules].filter((file) => (times.get(file) ?? 0) > 1).length,
	};
}

/** Every declared entry's graph, in manifest order, with the totals behind them. */
export function reading(packageRoot: string): Reading {
	const entries = manifestEntries(packageRoot);
	const read = cachedSpecifiers();
	const graphs = entries.map((entry) => [entry, staticGraph(entry, read)] as const);
	// A module's count is how many entries evaluate it, which is what makes it duplication.
	const times = new Map<string, number>();
	const distinct = new Set<string>();
	let evaluations = 0;
	for (const [, graph] of graphs) {
		evaluations += graph.size;
		for (const file of graph) {
			times.set(file, (times.get(file) ?? 0) + 1);
			distinct.add(file);
		}
	}
	return {
		rows: graphs.map(([entry, graph]) => rowOf(entry, graph, packageRoot, times)),
		evaluations,
		unique: distinct.size,
		shared: sharedOf(times, packageRoot),
	};
}

/** The modules more than one entry evaluates, most-shared first. */
function sharedOf(times: ReadonlyMap<string, number>, packageRoot: string): SharedModule[] {
	return [...times.entries()]
		.filter(([, count]) => count > 1)
		.map(([file, entries]) => ({ file: displayPath(file, packageRoot), entries }))
		.sort((a, b) => b.entries - a.entries || a.file.localeCompare(b.file));
}

/**
 * The bare specifiers any entry imports, warmed before an entry is timed.
 *
 * They are the host packages — Pi has them loaded by the time an extension
 * registers — so charging them to one entry reports the host's cost as ours. The
 * set is the tree's, not one entry's: warming only what that entry imports leaves
 * an entry's own peers cold and swamps the reading with their load time.
 */
export function hostSpecifiers(packageRoot: string): string[] {
	const found = new Set<string>();
	const read = cachedSpecifiers();
	for (const entry of manifestEntries(packageRoot)) {
		for (const file of staticGraph(entry, read)) {
			for (const specifier of staticSpecifiersOf(file)) {
				if (packageOf(specifier) !== null) found.add(specifier);
			}
		}
	}
	return [...found].sort();
}

/** A child that warms the host packages, then times only the entry's own import. */
function probe(entry: string, hosts: readonly string[]): string {
	return [
		`for (const spec of ${JSON.stringify(hosts)}) await import(spec);`,
		"const started = performance.now();",
		`await import(${JSON.stringify(entry)});`,
		"process.stdout.write(String(performance.now() - started));",
	].join("\n");
}

/**
 * What one entry's graph costs to transform and evaluate, in milliseconds, or
 * `undefined` when every child failed.
 *
 * Indicative by construction: it depends on the machine, on the runtime's
 * transform cache, and on the loader, so it is compared with the budget in
 * `CONTRIBUTING.md` and never asserted in a test.
 */
export function importMs(packageRoot: string, entry: string, hosts: readonly string[]): number | undefined {
	const source = probe(entry, hosts);
	const runs: number[] = [];
	for (let index = 0; index < RUNS; index++) {
		const child = spawnSync(process.execPath, ["-e", source], { cwd: packageRoot, encoding: "utf8" });
		const ms = Number(child.stdout);
		if (child.status === 0 && Number.isFinite(ms)) runs.push(ms);
	}
	return runs.length === 0 ? undefined : Math.min(...runs);
}

/** `bun run bench:load` */
if (import.meta.main) {
	const root = join(import.meta.dir, "..");
	const { rows, evaluations, unique, shared } = reading(root);
	const hosts = hostSpecifiers(root);
	// Most expensive first: the reading is for finding the entry that grew.
	const timed = rows
		.map((row) => ({ ...row, ms: importMs(root, row.entry, hosts) }))
		.sort((a, b) => b.modules - a.modules || a.name.localeCompare(b.name));
	printTable(
		["entry", "modules", "lib", "shared", "import", "per module"],
		timed.map((row) => [
			row.name,
			String(row.modules),
			String(row.lib),
			String(row.shared),
			row.ms === undefined ? "?" : `${row.ms.toFixed(1)}ms`,
			row.ms === undefined ? "?" : `${(row.ms / row.modules).toFixed(2)}ms`,
		]),
	);

	console.log("");
	console.log(
		`${rows.length} entries · ${evaluations} static evaluations over ${unique} unique modules (×${(evaluations / unique).toFixed(2)})`,
	);
	console.log(`host packages warmed before each entry · ${RUNS} runs, fastest`);

	// Third block: the duplication, named. The totals above say how much of it there is; this
	// says which modules it is, so a sentence that quotes one (`lib/env.ts` by every entry)
	// can be checked against the same run rather than kept by hand beside it.
	console.log("");
	printTable(
		["module", "entries"],
		shared.slice(0, SHARED_ROWS).map((module) => [module.file, String(module.entries)]),
	);
	if (shared.length > SHARED_ROWS) console.log(`… and ${shared.length - SHARED_ROWS} more shared modules`);

	// The gate's own failure mode: a walker that resolved nothing would print a
	// table of zeroes and read as a cheap package.
	const unresolved = rows.filter((row) => row.modules === 0);
	if (unresolved.length > 0) {
		console.error(`\nNo modules resolved for: ${unresolved.map((row) => row.name).join(", ")}`);
		process.exit(1);
	}
}
