/**
 * The page-source hole gate: no function spliced with `pageSource`/`moduleSource` spells a page
 * hole token, including in comments.
 *
 * `pageSource` checks `String(fn)` at runtime, but Bun strips comments when stringifying a
 * function while Node keeps them: a comment that spells a page's `__TOKEN__` is invisible to a
 * Bun-run check and arrives in the page on Node. This static pass reads the declaration text from
 * the source (comments intact), follows relative named imports, and flags the hole before either
 * runtime sees it.
 */

import { afterAll, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve, sep } from "node:path";
import ts from "typescript";

const REPO = join(import.meta.dir, "..");
const PACKAGES_ROOT = join(REPO, "packages");
const HOLE = /__(?!PROTO__)[A-Z][A-Z0-9_]*__/;

const temps: string[] = [];
afterAll(() => {
	for (const dir of temps) rmSync(dir, { recursive: true, force: true });
});

function shippedFiles(root: string): string[] {
	const found: string[] = [];
	const walk = (dir: string): void => {
		for (const entry of readdirSync(dir, { withFileTypes: true })) {
			if (entry.name === "node_modules") continue;
			const full = join(dir, entry.name);
			if (entry.isDirectory()) {
				walk(full);
				continue;
			}
			if (!entry.name.endsWith(".ts") || entry.name.endsWith(".test.ts")) continue;
			found.push(full);
		}
	};
	walk(root);
	return found.sort();
}

interface ResolvedFunction {
	readonly file: string;
	readonly text: string;
}

/** One parsed source file's function declarations and relative import bindings. */
interface FileIndex {
	readonly functions: Map<string, string>;
	readonly imports: Map<string, { target: string; imported: string }>;
}

function resolveTarget(from: string, specifier: string): string | undefined {
	const base = resolve(dirname(from), specifier);
	return [base, `${base}.ts`, `${base}.tsx`, join(base, "index.ts")].find((candidate) => existsSync(candidate));
}

function indexOf(file: string): FileIndex {
	const source = readFileSync(file, "utf8");
	const parsed = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
	const functions = new Map<string, string>();
	const imports = new Map<string, { target: string; imported: string }>();
	for (const statement of parsed.statements) {
		if (ts.isFunctionDeclaration(statement) && statement.name !== undefined) {
			functions.set(statement.name.text, statement.getText(parsed));
			continue;
		}
		if (ts.isVariableStatement(statement)) {
			for (const declaration of statement.declarationList.declarations) {
				if (!ts.isIdentifier(declaration.name) || declaration.initializer === undefined) continue;
				if (ts.isArrowFunction(declaration.initializer) || ts.isFunctionExpression(declaration.initializer)) {
					functions.set(declaration.name.text, declaration.initializer.getText(parsed));
				}
			}
			continue;
		}
		if (
			ts.isImportDeclaration(statement) &&
			ts.isStringLiteral(statement.moduleSpecifier) &&
			(statement.moduleSpecifier.text.startsWith(".") || statement.moduleSpecifier.text.startsWith("../"))
		) {
			const target = resolveTarget(file, statement.moduleSpecifier.text);
			if (target === undefined) continue;
			const clause = statement.importClause;
			if (clause?.name !== undefined) imports.set(clause.name.text, { target, imported: "default" });
			if (clause?.namedBindings !== undefined && ts.isNamedImports(clause.namedBindings)) {
				for (const element of clause.namedBindings.elements) {
					imports.set(element.name.text, {
						target,
						imported: element.propertyName?.text ?? element.name.text,
					});
				}
			}
		}
	}
	return { functions, imports };
}

function resolveFunction(
	file: string,
	name: string,
	cache: Map<string, FileIndex>,
	visited: Set<string>,
): ResolvedFunction | undefined {
	const key = `${file}\u0000${name}`;
	if (visited.has(key)) return undefined;
	visited.add(key);
	const index = cache.get(file) ?? indexOf(file);
	cache.set(file, index);
	const local = index.functions.get(name);
	if (local !== undefined) return { file, text: local };
	const imported = index.imports.get(name);
	if (imported === undefined) return undefined;
	return resolveFunction(imported.target, imported.imported, cache, visited);
}

interface HoleFault {
	readonly file: string;
	readonly functionName: string;
	readonly token: string;
}

/** Hole tokens inside spliced function declarations across `packagesRoot`. */
function holeFaults(packagesRoot: string): HoleFault[] {
	const repoRoot = dirname(packagesRoot);
	const cache = new Map<string, FileIndex>();
	const faults: HoleFault[] = [];
	for (const file of shippedFiles(packagesRoot)) {
		const source = readFileSync(file, "utf8");
		const parsed = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
		const visit = (node: ts.Node): void => {
			if (ts.isCallExpression(node)) {
				const callee = node.expression;
				const name = ts.isIdentifier(callee)
					? callee.text
					: ts.isPropertyAccessExpression(callee)
						? callee.name.text
						: undefined;
				if (name === "pageSource" || name === "moduleSource") {
					const argument = node.arguments[0];
					if (argument !== undefined && ts.isIdentifier(argument)) {
						const resolved = resolveFunction(file, argument.text, cache, new Set());
						const token = resolved === undefined ? undefined : HOLE.exec(resolved.text)?.[0];
						if (token !== undefined && resolved !== undefined) {
							faults.push({
								file: relative(repoRoot, resolved.file).split(sep).join("/"),
								functionName: argument.text,
								token,
							});
						}
					}
				}
			}
			ts.forEachChild(node, visit);
		};
		visit(parsed);
	}
	return faults.sort((left, right) =>
		`${left.file}:${left.functionName}`.localeCompare(`${right.file}:${right.functionName}`),
	);
}

function syntheticPackages(files: Record<string, string>): string {
	const root = mkdtempSync(join(tmpdir(), "bytefly-page-source-"));
	temps.push(root);
	for (const [path, source] of Object.entries(files)) {
		const full = join(root, "packages", path);
		mkdirSync(dirname(full), { recursive: true });
		writeFileSync(full, source);
	}
	return join(root, "packages");
}

describe("page source holes", () => {
	test("no spliced function declaration carries a page hole token", () => {
		expect(holeFaults(PACKAGES_ROOT)).toEqual([]);
	});

	test("flags a hole in a comment or imported body while allowing __proto__ and unrelated holes", () => {
		const packages = syntheticPackages({
			"pack-a/extensions/a/page.ts": [
				'import { importedBody } from "./client.ts";',
				'const TOKEN = "__SKIPPED__";',
				"export const bad = pageSource(commentHole);",
				"export const ok = pageSource(protoBody);",
				"export const imported = moduleSource(importedBody);",
				'function commentHole() { // filled as __RUNTIME__',
				"  return TOKEN;",
				"}",
				"function protoBody() { return { __proto__: null }; }",
			].join("\n"),
			"pack-a/extensions/a/client.ts": [
				"export function importedBody() {",
				"  const note = \"/** __CAPTION__ */\";",
				"  return note;",
				"}",
			].join("\n"),
		});
		expect(holeFaults(packages)).toEqual([
			{ file: "packages/pack-a/extensions/a/client.ts", functionName: "importedBody", token: "__CAPTION__" },
			{ file: "packages/pack-a/extensions/a/page.ts", functionName: "commentHole", token: "__RUNTIME__" },
		]);
	});
});
