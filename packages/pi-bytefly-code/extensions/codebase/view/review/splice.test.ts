/**
 * The review client's spliced bodies stay free of imported bindings.
 *
 * `pageSource` splices a function's source into the served module, where the page's own scope
 * provides the helpers the body calls. The host loads extensions through a transpiler that
 * rewrites an imported binding to a module namespace read (`_clientState.byId`) the page never
 * defines, so a spliced body that calls an import throws in the browser while `bun` tests pass.
 */

import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { describe, expect, test } from "bun:test";
import ts from "typescript";

interface ModuleModel {
	source: ts.SourceFile;
	imports: Set<string>;
	targets: Map<string, { file: string; name: string }>;
	functions: Map<string, ts.Node>;
}

/** Every non-test module under the review view, so a new fragment is scanned without a list to keep. */
function reviewModules(dir: string): string[] {
	const found: string[] = [];
	for (const entry of readdirSync(dir, { withFileTypes: true })) {
		const path = join(dir, entry.name);
		if (entry.isDirectory()) found.push(...reviewModules(path));
		else if (entry.isFile() && entry.name.endsWith(".ts") && !entry.name.endsWith(".test.ts")) found.push(path);
	}
	return found;
}

/** Runtime import bindings, and where each one comes from; type-only imports erase before the page. */
function importsOf(source: ts.SourceFile, file: string): Pick<ModuleModel, "imports" | "targets"> {
	const names = new Set<string>();
	const targets = new Map<string, { file: string; name: string }>();
	for (const statement of source.statements) {
		if (!ts.isImportDeclaration(statement)) continue;
		const clause = statement.importClause;
		if (!clause || clause.isTypeOnly) continue;
		const specifier = statement.moduleSpecifier;
		const modulePath =
			ts.isStringLiteral(specifier) && specifier.text.startsWith(".") ? resolve(dirname(file), specifier.text) : "";
		if (clause.name) {
			names.add(clause.name.text);
			targets.set(clause.name.text, { file: modulePath, name: "default" });
		}
		const bindings = clause.namedBindings;
		if (!bindings) continue;
		if (ts.isNamespaceImport(bindings)) {
			names.add(bindings.name.text);
			targets.set(bindings.name.text, { file: modulePath, name: "*" });
		} else {
			for (const element of bindings.elements) {
				if (element.isTypeOnly) continue;
				names.add(element.name.text);
				targets.set(element.name.text, { file: modulePath, name: element.propertyName?.text ?? element.name.text });
			}
		}
	}
	return { imports: names, targets };
}

/** Functions a module can splice through `pageSource` / `moduleSource`, by their local names. */
function localFunctions(source: ts.SourceFile): Map<string, ts.Node> {
	const found = new Map<string, ts.Node>();
	for (const statement of source.statements) {
		if (ts.isFunctionDeclaration(statement) && statement.name) found.set(statement.name.text, statement);
		if (ts.isVariableStatement(statement)) {
			for (const declaration of statement.declarationList.declarations) {
				if (!ts.isIdentifier(declaration.name) || !declaration.initializer) continue;
				if (ts.isArrowFunction(declaration.initializer) || ts.isFunctionExpression(declaration.initializer))
					found.set(declaration.name.text, declaration.initializer);
			}
		}
	}
	return found;
}

/** Every identifier a module passes to `pageSource` / `moduleSource`. */
function splicedNames(source: ts.SourceFile): string[] {
	const names = new Set<string>();
	const visit = (node: ts.Node): void => {
		if (ts.isCallExpression(node)) {
			const callee = node.expression;
			const first = node.arguments[0];
			if (ts.isIdentifier(callee) && (callee.text === "pageSource" || callee.text === "moduleSource")) {
				if (first && ts.isIdentifier(first)) names.add(first.text);
			}
			if (
				ts.isPropertyAccessExpression(callee) &&
				callee.name.text === "map" &&
				first &&
				ts.isIdentifier(first) &&
				(first.text === "pageSource" || first.text === "moduleSource")
			) {
				const array = callee.expression;
				if (ts.isArrayLiteralExpression(array)) {
					for (const element of array.elements) if (ts.isIdentifier(element)) names.add(element.text);
				}
			}
		}
		ts.forEachChild(node, visit);
	};
	visit(source);
	return [...names];
}

/** Imported names a body reads, ignoring property/declaration names that merely shadow the text. */
function importedReferences(node: ts.Node, imports: ReadonlySet<string>): string[] {
	const found = new Set<string>();
	const visit = (child: ts.Node): void => {
		if (ts.isIdentifier(child) && imports.has(child.text)) {
			const parent = child.parent;
			const isName =
				(ts.isPropertyAccessExpression(parent) && parent.name === child) ||
				(ts.isPropertyAssignment(parent) && parent.name === child) ||
				(ts.isMethodDeclaration(parent) && parent.name === child) ||
				(ts.isPropertyDeclaration(parent) && parent.name === child) ||
				(ts.isParameter(parent) && parent.name === child) ||
				(ts.isVariableDeclaration(parent) && parent.name === child) ||
				(ts.isFunctionDeclaration(parent) && parent.name === child) ||
				(ts.isImportSpecifier(parent) && parent.name === child) ||
				(ts.isImportClause(parent) && parent.name === child) ||
				(ts.isNamespaceImport(parent) && parent.name === child);
			if (!isName) found.add(child.text);
		}
		ts.forEachChild(child, visit);
	};
	ts.forEachChild(node, visit);
	return [...found];
}

describe("the review client's spliced bodies", () => {
	test("read no runtime import binding", () => {
		const cache = new Map<string, ModuleModel>();
		const modelOf = (file: string): ModuleModel => {
			const cached = cache.get(file);
			if (cached) return cached;
			const source = ts.createSourceFile(
				file,
				readFileSync(file, "utf8"),
				ts.ScriptTarget.Latest,
				true,
				ts.ScriptKind.TS,
			);
			const model: ModuleModel = {
				source,
				...importsOf(source, file),
				functions: localFunctions(source),
			};
			cache.set(file, model);
			return model;
		};
		const violations: string[] = [];
		const checked = new Set<string>();
		const check = (file: string, name: string): void => {
			const key = `${file}:${name}`;
			if (checked.has(key)) return;
			checked.add(key);
			const model = modelOf(file);
			const local = model.functions.get(name);
			if (local) {
				for (const imported of importedReferences(local, model.imports))
					violations.push(`${file}: ${name} reads imported ${imported}`);
				return;
			}
			const target = model.targets.get(name);
			if (!target || target.name === "default" || target.name === "*" || !target.file) {
				violations.push(`${file}: spliced ${name} is not a local function`);
				return;
			}
			check(target.file, target.name);
		};
		for (const file of reviewModules(import.meta.dir)) {
			const text = readFileSync(file, "utf8");
			if (!/pageSource|moduleSource/.test(text)) continue;
			for (const name of splicedNames(modelOf(file).source)) check(file, name);
		}
		expect(violations).toEqual([]);
	});
});
