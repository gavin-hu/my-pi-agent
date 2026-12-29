/**
 * The deferred-import gate: every literal relative `import()` in shipped source names a file
 * that exists.
 *
 * A deferred module is imported on a later call, so a renamed or moved file otherwise fails
 * mid-turn instead of at the gate. This suite replaces the per-entry runtime source scan with
 * one static pass over every pack's shipped TypeScript, and also carries a synthetic fault case
 * so a scanner that stops flagging a missing target goes red.
 */

import { afterAll, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve, sep } from "node:path";
import ts from "typescript";

/** The repository root: this suite sits in `scripts/`. */
const REPO = join(import.meta.dir, "..");
const PACKAGES_ROOT = join(REPO, "packages");

const temps: string[] = [];
afterAll(() => {
	for (const dir of temps) rmSync(dir, { recursive: true, force: true });
});

/** Every shipped `.ts` file under the packs, skipping suites and `node_modules`. */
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

/** The literal relative dynamic-import specifiers one source writes, in source order. */
function deferredSpecifiers(file: string, source: string): string[] {
	const out: string[] = [];
	const parsed = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
	const visit = (node: ts.Node): void => {
		if (
			ts.isCallExpression(node) &&
			node.expression.kind === ts.SyntaxKind.ImportKeyword &&
			node.arguments.length > 0
		) {
			const argument = node.arguments[0];
			if (argument !== undefined && ts.isStringLiteral(argument) && argument.text.startsWith(".")) {
				out.push(argument.text);
			}
		}
		ts.forEachChild(node, visit);
	};
	visit(parsed);
	return out;
}

/** Whether a relative specifier resolves to a source file on disk. */
function targetExists(from: string, specifier: string): boolean {
	const base = resolve(dirname(from), specifier);
	return [base, `${base}.ts`, `${base}.tsx`, join(base, "index.ts")].some((candidate) => existsSync(candidate));
}

/** Every missing literal deferred target under `packagesRoot`, as `file -> specifier`. */
function deferredFaults(packagesRoot: string): string[] {
	const repoRoot = dirname(packagesRoot);
	const faults: string[] = [];
	for (const file of shippedFiles(packagesRoot)) {
		const rel = relative(repoRoot, file).split(sep).join("/");
		for (const specifier of deferredSpecifiers(file, readFileSync(file, "utf8"))) {
			if (!targetExists(file, specifier)) faults.push(`${rel} -> ${specifier}`);
		}
	}
	return faults;
}

/** A synthetic packages root with the given files written. */
function syntheticPackages(files: Record<string, string>): string {
	const root = mkdtempSync(join(tmpdir(), "bytefly-deferred-imports-"));
	temps.push(root);
	for (const [path, source] of Object.entries(files)) {
		const full = join(root, "packages", path);
		mkdirSync(dirname(full), { recursive: true });
		writeFileSync(full, source);
	}
	return join(root, "packages");
}

describe("deferred imports", () => {
	test("every literal relative dynamic import names an existing shipped file", () => {
		expect(deferredFaults(PACKAGES_ROOT)).toEqual([]);
	});

	test("flags a missing target, ignores variables and packages, and accepts an existing file", () => {
		const packages = syntheticPackages({
			"pack-a/package.json": JSON.stringify({ name: "@gavin-hu/pack-a" }),
			"pack-a/extensions/a/index.ts": [
				'export const found = () => import("./here.ts");',
				'export const gone = () => import("./missing.ts");',
				'export const dynamic = (name: string) => import(name);',
				'export const packageImport = () => import("some-package");',
			].join("\n"),
			"pack-a/extensions/a/here.ts": "export const here = 1;\n",
			"pack-a/extensions/a/gone.test.ts": 'export const skipped = () => import("./never.ts");\n',
		});
		expect(deferredFaults(packages)).toEqual(["packages/pack-a/extensions/a/index.ts -> ./missing.ts"]);
	});
});
