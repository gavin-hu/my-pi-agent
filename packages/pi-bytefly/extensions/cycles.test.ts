/**
 * The import-cycle gate for this pack: no module under `lib/` or `extensions/` reaches back
 * through its imports to itself.
 *
 * Type-only imports count as edges too: a contract that both directions read is one home in two
 * places, and the type back-edge is how the next value edge starts. Dynamic `import()` and
 * `typeof import()` are edges for the same reason — the module is still a dependency, whether it
 * loads at entry or at call time.
 */

import { afterAll, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const PACKAGE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const PACKAGE_NAME = "@gavin-hu/pi-bytefly";

const temps: string[] = [];
afterAll(() => {
	for (const dir of temps) rmSync(dir, { recursive: true, force: true });
});

/** Every `.ts` source under the pack's `lib/` and `extensions/`, tests excluded. */
function sourceFiles(root: string): string[] {
	const found: string[] = [];
	const walk = (dir: string): void => {
		for (const entry of readdirSync(dir, { withFileTypes: true })) {
			if (entry.name === "node_modules") continue;
			const full = join(dir, entry.name);
			if (entry.isDirectory()) {
				walk(full);
				continue;
			}
			if (entry.name.endsWith(".ts") && !entry.name.endsWith(".test.ts")) found.push(full);
		}
	};
	for (const area of ["lib", "extensions"]) walk(join(root, area));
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

/** The file a specifier names inside the pack, when it names one. */
function targetOf(specifier: string, fromFile: string, root: string): string | undefined {
	if (specifier.startsWith(".")) {
		const target = resolve(dirname(fromFile), specifier);
		return target.startsWith(`${root}${sep}`) ? target : undefined;
	}
	if (specifier.startsWith(`${PACKAGE_NAME}/lib/`)) {
		return join(root, "lib", specifier.slice(`${PACKAGE_NAME}/lib/`.length));
	}
	return undefined;
}

/** The strongly connected groups with more than one member, as root-relative posix paths. */
function cyclesIn(root: string): string[][] {
	const files = sourceFiles(root);
	const known = new Set(files);
	const edges = new Map<string, string[]>();
	for (const file of files) {
		const targets: string[] = [];
		for (const specifier of specifiersOf(file, readFileSync(file, "utf8"))) {
			const target = targetOf(specifier, file, root);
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
			group.push(relative(root, member).split(sep).join("/"));
			if (member === node) break;
		}
		if (group.length > 1) groups.push(group.sort());
	};
	for (const file of files) if (!index.has(file)) strong(file);
	return groups.sort((left, right) => left.join("\0").localeCompare(right.join("\0")));
}

/** A synthetic package root with the given root-relative files. */
function syntheticRoot(files: Record<string, string>): string {
	const root = mkdtempSync(join(tmpdir(), "bytefly-cycles-"));
	temps.push(root);
	for (const [path, source] of Object.entries(files)) {
		const full = join(root, path);
		mkdirSync(dirname(full), { recursive: true });
		writeFileSync(full, source);
	}
	mkdirSync(join(root, "lib"), { recursive: true });
	mkdirSync(join(root, "extensions"), { recursive: true });
	return root;
}

describe("import cycles", () => {
	test("no module under lib/ or extensions/ reaches back to itself", () => {
		expect(cyclesIn(PACKAGE_ROOT)).toEqual([]);
	});

	test("flags a relative pair and a package-subpath pair, counting type-only imports", () => {
		const root = syntheticRoot({
			"lib/record/a.ts": 'import type { B } from "./b.ts";\nexport interface A { b: B }\n',
			"lib/record/b.ts": 'import { a } from "./a.ts";\nexport interface B { a: typeof a }\nexport const a = 1;\n',
			"extensions/x/one.ts": 'import { two } from "./two.ts";\nexport const one = () => two;\n',
			"extensions/x/two.ts":
				'import { one } from "./one.ts";\nimport type { A } from "@gavin-hu/pi-bytefly/lib/record/a.ts";\nexport const two = () => one;\nexport type T = A;\n',
			"extensions/x/leaf.ts": 'import type { B } from "@gavin-hu/pi-bytefly/lib/record/b.ts";\nexport type L = B;\n',
		});
		expect(cyclesIn(root)).toEqual([
			["extensions/x/one.ts", "extensions/x/two.ts"],
			["lib/record/a.ts", "lib/record/b.ts"],
		]);
	});
});
