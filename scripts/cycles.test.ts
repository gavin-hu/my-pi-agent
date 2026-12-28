/**
 * The import-cycle gate for every pack: no module under a pack's `lib/` or `extensions/` reaches back
 * through its imports to itself.
 *
 * Type-only imports count as edges too: a contract that both directions read is one home in two
 * places, and the type back-edge is how the next value edge starts. Dynamic `import()` and
 * `typeof import()` are edges for the same reason — the module is still a dependency, whether it
 * loads at entry or at call time.
 */

import { afterAll, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve, sep } from "node:path";
import ts from "typescript";

/** The repository root: this suite sits in `scripts/`. */
const REPO = join(import.meta.dir, "..");

const temps: string[] = [];
afterAll(() => {
	for (const dir of temps) rmSync(dir, { recursive: true, force: true });
});

interface Pack {
	dir: string;
	name: string;
}

/** The packs under `packagesRoot`, with their manifest names. */
function packsUnder(packagesRoot: string): Pack[] {
	const packs: Pack[] = [];
	for (const entry of readdirSync(packagesRoot, { withFileTypes: true })) {
		if (!entry.isDirectory() || entry.name === "node_modules") continue;
		const dir = join(packagesRoot, entry.name);
		let manifest: { name?: unknown };
		try {
			manifest = JSON.parse(readFileSync(join(dir, "package.json"), "utf8")) as { name?: unknown };
		} catch {
			continue;
		}
		if (typeof manifest.name === "string") packs.push({ dir, name: manifest.name });
	}
	return packs.sort((left, right) => left.name.localeCompare(right.name));
}

/** Every `.ts` source under one directory, tests excluded. */
function sourceFiles(dir: string): string[] {
	if (!existsSync(dir)) return [];
	const found: string[] = [];
	const walk = (current: string): void => {
		for (const entry of readdirSync(current, { withFileTypes: true })) {
			if (entry.name === "node_modules") continue;
			const full = join(current, entry.name);
			if (entry.isDirectory()) {
				walk(full);
				continue;
			}
			if (entry.name.endsWith(".ts") && !entry.name.endsWith(".test.ts")) found.push(full);
		}
	};
	walk(dir);
	return found.sort();
}

/** Every module specifier one source names, static, dynamic and type-level alike. */
function specifiersOf(file: string, source: string): string[] {
	const found: string[] = [];
	const parsed = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
	const visit = (node: ts.Node): void => {
		if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && node.moduleSpecifier !== undefined) {
			if (ts.isStringLiteral(node.moduleSpecifier)) found.push(node.moduleSpecifier.text);
		} else if (
			ts.isImportEqualsDeclaration(node) &&
			ts.isExternalModuleReference(node.moduleReference) &&
			ts.isStringLiteral(node.moduleReference.expression)
		) {
			found.push(node.moduleReference.expression.text);
		} else if (ts.isCallExpression(node)) {
			const isImport = node.expression.kind === ts.SyntaxKind.ImportKeyword;
			const isRequire = ts.isIdentifier(node.expression) && node.expression.text === "require";
			const argument = node.arguments[0];
			if ((isImport || isRequire) && argument !== undefined && ts.isStringLiteral(argument)) {
				found.push(argument.text);
			}
		} else if (ts.isImportTypeNode(node)) {
			const argument = node.argument;
			if (ts.isLiteralTypeNode(argument) && ts.isStringLiteral(argument.literal)) found.push(argument.literal.text);
		}
		ts.forEachChild(node, visit);
	};
	visit(parsed);
	return found;
}

/** The file a specifier names, when it names a known source in the repository. */
function targetOf(specifier: string, fromFile: string, packs: readonly Pack[]): string | undefined {
	if (specifier.startsWith(".")) return resolve(dirname(fromFile), specifier);
	for (const pack of packs) {
		if (specifier.startsWith(`${pack.name}/`)) return join(pack.dir, specifier.slice(pack.name.length + 1));
	}
	return undefined;
}

/** The strongly connected groups with more than one member, as repo-relative posix paths. */
function cyclesIn(repoRoot: string): string[][] {
	const packagesRoot = join(repoRoot, "packages");
	const packs = packsUnder(packagesRoot);
	const files = packs.flatMap((pack) => [...sourceFiles(join(pack.dir, "lib")), ...sourceFiles(join(pack.dir, "extensions"))]);
	const known = new Set(files);
	const edges = new Map<string, string[]>();
	for (const file of files) {
		const targets: string[] = [];
		for (const specifier of specifiersOf(file, readFileSync(file, "utf8"))) {
			const target = targetOf(specifier, file, packs);
			if (target !== undefined && known.has(target) && target !== file) targets.push(target);
		}
		edges.set(file, [...new Set(targets)].sort());
	}

	const index = new Map<string, number>();
	const low = new Map<string, number>();
	const onStack = new Set<string>();
	const stack: string[] = [];
	const groups: string[][] = [];
	let counter = 0;
	const strong = (node: string): void => {
		index.set(node, counter);
		low.set(node, counter);
		counter += 1;
		stack.push(node);
		onStack.add(node);
		for (const next of edges.get(node) ?? []) {
			if (!index.has(next)) {
				strong(next);
				low.set(node, Math.min(low.get(node) ?? 0, low.get(next) ?? 0));
			} else if (onStack.has(next)) {
				low.set(node, Math.min(low.get(node) ?? 0, index.get(next) ?? 0));
			}
		}
		if (low.get(node) !== index.get(node)) return;
		const group: string[] = [];
		for (;;) {
			const member = stack.pop();
			if (member === undefined) break;
			onStack.delete(member);
			group.push(relative(repoRoot, member).split(sep).join("/"));
			if (member === node) break;
		}
		if (group.length > 1) groups.push(group.sort());
	};
	for (const file of files) if (!index.has(file)) strong(file);
	return groups.sort((left, right) => left.join("\0").localeCompare(right.join("\0")));
}

/** A synthetic repository root with the given repo-relative files. */
function syntheticRoot(files: Record<string, string>): string {
	const root = mkdtempSync(join(tmpdir(), "bytefly-cycles-"));
	temps.push(root);
	for (const [path, source] of Object.entries(files)) {
		const full = join(root, path);
		mkdirSync(dirname(full), { recursive: true });
		writeFileSync(full, source);
	}
	return root;
}

describe("import cycles", () => {
	test("no module under any pack's lib/ or extensions/ reaches back to itself", () => {
		expect(cyclesIn(REPO)).toEqual([]);
	});

	test("flags relative, type-only, package-subpath and dynamic cycles", () => {
		const root = syntheticRoot({
			"packages/pack-a/package.json": JSON.stringify({ name: "@gavin-hu/pack-a" }),
			"packages/pack-a/lib/record/a.ts": 'import type { B } from "./b.ts";\nexport interface A { b: B }\n',
			"packages/pack-a/lib/record/b.ts":
				'import { a } from "./a.ts";\nexport interface B { a: typeof a }\nexport const a = 1;\n',
			"packages/pack-a/extensions/x/one.ts": 'import { two } from "./two.ts";\nexport const one = () => two;\n',
			"packages/pack-a/extensions/x/two.ts":
				'import { one } from "./one.ts";\nimport type { A } from "@gavin-hu/pack-a/lib/record/a.ts";\nexport const two = () => one;\nexport type T = A;\n',
			"packages/pack-a/extensions/p/alpha.ts":
				'import { beta } from "@gavin-hu/pack-a/extensions/p/beta.ts";\nexport const alpha = () => beta;\n',
			"packages/pack-a/extensions/p/beta.ts": 'import { alpha } from "./alpha.ts";\nexport const beta = () => alpha;\n',
			"packages/pack-a/extensions/d/three.ts":
				'export const three = async () => (await import("./four.ts")).four;\n',
			"packages/pack-a/extensions/d/four.ts": 'import { three } from "./three.ts";\nexport const four = () => three;\n',
		});
		expect(cyclesIn(root)).toEqual([
			[
				"packages/pack-a/extensions/d/four.ts",
				"packages/pack-a/extensions/d/three.ts",
			],
			[
				"packages/pack-a/extensions/p/alpha.ts",
				"packages/pack-a/extensions/p/beta.ts",
			],
			[
				"packages/pack-a/extensions/x/one.ts",
				"packages/pack-a/extensions/x/two.ts",
			],
			["packages/pack-a/lib/record/a.ts", "packages/pack-a/lib/record/b.ts"],
		]);
	});
});
