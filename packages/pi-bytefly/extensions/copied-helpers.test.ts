/**
 * The copied-helper gate: an extension does not restate a function `lib/` already exports.
 *
 * The rule lives in `lib/README.md`: "A helper that exists here must be imported, not redefined."
 * A name alone cannot measure it — several extensions have their own `clip` or `repoRoot` with a
 * different body — so the gate compares the name and the normalized body together. Only an exact
 * copy trips it; a deliberate wrapper around the lib function keeps its own body and passes.
 */

import { afterAll, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const PACKAGE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

const temps: string[] = [];
afterAll(() => {
	for (const dir of temps) rmSync(dir, { recursive: true, force: true });
});

/** Every `.ts` source one directory tree holds, tests excluded, sorted. */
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
	walk(root);
	return found.sort();
}

/** The normalized body of one top-level function declaration, or undefined when it has none. */
function bodyOf(node: ts.FunctionDeclaration, sourceFile: ts.SourceFile, printer: ts.Printer): string | undefined {
	if (node.body === undefined || node.name === undefined) return undefined;
	return printer.printNode(ts.EmitHint.Unspecified, node.body, sourceFile);
}

/** Top-level function declarations of one file, as name → normalized body. */
function functionsOf(file: string): Map<string, string> {
	const source = readFileSync(file, "utf8");
	const sourceFile = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
	const printer = ts.createPrinter({ removeComments: true });
	const found = new Map<string, string>();
	for (const statement of sourceFile.statements) {
		if (!ts.isFunctionDeclaration(statement)) continue;
		const name = statement.name?.text;
		const body = bodyOf(statement, sourceFile, printer);
		if (name !== undefined && body !== undefined) found.set(name, body);
	}
	return found;
}

/** The names a file exports as top-level function declarations, with their normalized bodies. */
function exportedFunctionsOf(file: string): Map<string, string> {
	const source = readFileSync(file, "utf8");
	const sourceFile = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
	const printer = ts.createPrinter({ removeComments: true });
	const found = new Map<string, string>();
	for (const statement of sourceFile.statements) {
		if (!ts.isFunctionDeclaration(statement)) continue;
		const exported = statement.modifiers?.some((modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword);
		const name = statement.name?.text;
		const body = bodyOf(statement, sourceFile, printer);
		if (exported === true && name !== undefined && body !== undefined) found.set(name, body);
	}
	return found;
}

/** Every copied helper in the package's extension tree. */
function copiedHelpersIn(root: string): string[] {
	const lib = new Map<string, string>();
	for (const file of sourceFiles(join(root, "lib"))) {
		const rel = relative(root, file).split(sep).join("/");
		for (const [name, body] of exportedFunctionsOf(file)) lib.set(`${name}\0${body}`, rel);
	}
	const faults: string[] = [];
	for (const file of sourceFiles(join(root, "extensions"))) {
		const rel = relative(root, file).split(sep).join("/");
		for (const [name, body] of functionsOf(file)) {
			const home = lib.get(`${name}\0${body}`);
			if (home !== undefined) faults.push(`${rel} copies ${home}:${name}`);
		}
	}
	return faults.sort();
}

/** A synthetic package root with the given root-relative files. */
function syntheticRoot(files: Record<string, string>): string {
	const root = mkdtempSync(join(tmpdir(), "bytefly-copied-"));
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

describe("copied helpers", () => {
	test("no extension top-level function copies a lib export's name and body", () => {
		expect(copiedHelpersIn(PACKAGE_ROOT)).toEqual([]);
	});

	test("flags an exact copy and accepts a same-named helper with a different body", () => {
		const root = syntheticRoot({
			"lib/text.ts": "export function clip(text: string): string { return text.slice(0, 10); }\n",
			"extensions/a/copy.ts":
				"export function clip(text: string): string {\n\treturn text.slice(0, 10);\n}\n",
			"extensions/b/other.ts":
				"export function clip(text: string): string { return text.slice(0, 20); }\n",
		});
		expect(copiedHelpersIn(root)).toEqual(["extensions/a/copy.ts copies lib/text.ts:clip"]);
	});
});
