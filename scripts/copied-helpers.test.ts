/**
 * The copied-helper gate: an extension does not restate a function base `lib/` already exports.
 *
 * The rule lives in `packages/pi-bytefly/lib/README.md`: "A helper that exists here must be imported,
 * not redefined." A name alone cannot measure it — several extensions have their own `clip` or
 * `repoRoot` with a different body — so the gate compares the normalized body, reporting both the
 * same-named and the renamed copy. A deliberate wrapper around the lib function keeps its own body
 * and passes.
 */

import { afterAll, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative, sep } from "node:path";
import ts from "typescript";

/** The repository root: this suite sits in `scripts/`. */
const REPO = join(import.meta.dir, "..");

const temps: string[] = [];
afterAll(() => {
	for (const dir of temps) rmSync(dir, { recursive: true, force: true });
});

/** Every `.ts` source one directory tree holds, tests excluded, sorted. */
function sourceFiles(root: string): string[] {
	if (!existsSync(root)) return [];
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

/** Every pack under `packages/` that carries an `extensions/` directory. */
function extensionRoots(repoRoot: string): string[] {
	const packagesRoot = join(repoRoot, "packages");
	if (!existsSync(packagesRoot)) return [];
	return readdirSync(packagesRoot, { withFileTypes: true })
		.filter((entry) => entry.isDirectory() && entry.name !== "node_modules")
		.map((entry) => join(packagesRoot, entry.name))
		.filter((dir) => existsSync(join(dir, "package.json")) && existsSync(join(dir, "extensions")))
		.sort();
}

/** The normalized signature and body of one top-level function declaration, or undefined when it has none. */
function bodyOf(node: ts.FunctionDeclaration, sourceFile: ts.SourceFile, printer: ts.Printer): string | undefined {
	if (node.body === undefined || node.name === undefined) return undefined;
	const async = node.modifiers?.some((modifier) => modifier.kind === ts.SyntaxKind.AsyncKeyword) ? "async " : "";
	const type = node.type === undefined ? "" : printer.printNode(ts.EmitHint.Unspecified, node.type, sourceFile);
	return `${async}${type}\0${printer.printNode(ts.EmitHint.Unspecified, node.body, sourceFile)}`;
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

/** Every copied helper in any pack's extension tree against base `lib/`, by name or by body alone. */
function copiedHelpersIn(repoRoot: string): string[] {
	const lib = new Map<string, { rel: string; name: string }>();
	const libBodies = new Map<string, { rel: string; name: string }>();
	for (const file of sourceFiles(join(repoRoot, "packages", "pi-bytefly", "lib"))) {
		const rel = relative(repoRoot, file).split(sep).join("/");
		for (const [name, body] of exportedFunctionsOf(file)) {
			const home = { rel, name };
			lib.set(`${name}\0${body}`, home);
			if (!libBodies.has(body)) libBodies.set(body, home);
		}
	}
	const faults: string[] = [];
	for (const pack of extensionRoots(repoRoot)) {
		for (const file of sourceFiles(join(pack, "extensions"))) {
			const rel = relative(repoRoot, file).split(sep).join("/");
			for (const [name, body] of functionsOf(file)) {
				const same = lib.get(`${name}\0${body}`);
				if (same !== undefined) {
					faults.push(`${rel} copies ${same.rel}:${same.name}`);
					continue;
				}
				const renamed = libBodies.get(body);
				if (renamed !== undefined) faults.push(`${rel} copies ${renamed.rel}:${renamed.name} as ${name}`);
			}
		}
	}
	return faults.sort();
}

/** A synthetic repository root with the given repo-relative files. */
function syntheticRoot(files: Record<string, string>): string {
	const root = mkdtempSync(join(tmpdir(), "bytefly-copied-"));
	temps.push(root);
	for (const [path, source] of Object.entries(files)) {
		const full = join(root, path);
		mkdirSync(dirname(full), { recursive: true });
		writeFileSync(full, source);
	}
	return root;
}

describe("copied helpers", () => {
	test("no extension function in any pack copies a base lib export's body by name or rename", () => {
		expect(copiedHelpersIn(REPO)).toEqual([]);
	});

	test("flags an exact or renamed copy in base or a facet and accepts a same-named helper with a different body", () => {
		const root = syntheticRoot({
			"packages/pi-bytefly/package.json": JSON.stringify({ name: "@gavin-hu/pi-bytefly" }),
			"packages/pi-bytefly/lib/text.ts": "export function clip(text: string): string { return text.slice(0, 10); }\n",
			"packages/pi-bytefly/extensions/a/copy.ts":
				"export function clip(text: string): string {\n\treturn text.slice(0, 10);\n}\n",
			"packages/pi-bytefly/extensions/b/other.ts":
				"export function clip(text: string): string { return text.slice(0, 20); }\n",
			"packages/pi-bytefly/extensions/c/renamed.ts":
				"function sliceIt(text: string): string {\n\treturn text.slice(0, 10);\n}\n",
			"packages/pi-bytefly-team/package.json": JSON.stringify({ name: "@gavin-hu/pi-bytefly-team" }),
			"packages/pi-bytefly-team/extensions/team/copy.ts":
				"export function clip(text: string): string {\n\treturn text.slice(0, 10);\n}\n",
		});
		expect(copiedHelpersIn(root)).toEqual([
			"packages/pi-bytefly-team/extensions/team/copy.ts copies packages/pi-bytefly/lib/text.ts:clip",
			"packages/pi-bytefly/extensions/a/copy.ts copies packages/pi-bytefly/lib/text.ts:clip",
			"packages/pi-bytefly/extensions/c/renamed.ts copies packages/pi-bytefly/lib/text.ts:clip as sliceIt",
		]);
	});
});
