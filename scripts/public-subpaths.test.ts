/**
 * The base public-subpath gate: a facet imports base through `lib/` or not at all.
 *
 * The isolation gate checks shipped extension sources for sibling imports and skips tests, so a
 * facet suite could reach into a base extension's private modules unnoticed. An explicit `exports`
 * map on `@gavin-hu/pi-bytefly` was assessed and declined: the e2e workspaces import base
 * extensions for fixtures, and keeping `./extensions/*` reachable would still allow the facet
 * imports this gate exists to refuse. This gate scans every facet source and test instead:
 * package imports of base must sit under `lib/`, and a relative import must not resolve into a
 * base path outside `lib/`. A subpath import must also name a file that exists, so a moved module
 * fails here as well as in the facet's own type check. There is no allowlist.
 */

import { afterAll, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve, sep } from "node:path";
import ts from "typescript";

/** The repository root: this suite sits in `scripts/`. */
const REPO = join(import.meta.dir, "..");

/** Every pack lives under `packages/`. */
const PACKAGES_ROOT = join(REPO, "packages");

/** Base's package name and directory; facets may reach its `lib/` subpaths only. */
const BASE_PACKAGE = "@gavin-hu/pi-bytefly";
const BASE_DIR = "pi-bytefly";

const temps: string[] = [];
afterAll(() => {
	for (const dir of temps) rmSync(dir, { recursive: true, force: true });
});

interface Pack {
	dir: string;
	name: string;
}

/** The facet packs under `packagesRoot`: every `@gavin-hu/pi-bytefly-*` manifest. */
function facetPacks(packagesRoot: string): Pack[] {
	const packs: Pack[] = [];
	for (const entry of readdirSync(packagesRoot, { withFileTypes: true })) {
		if (!entry.isDirectory() || entry.name === "node_modules") continue;
		const dir = join(packagesRoot, entry.name);
		let name: unknown;
		try {
			name = (JSON.parse(readFileSync(join(dir, "package.json"), "utf8")) as { name?: unknown }).name;
		} catch {
			continue;
		}
		if (typeof name === "string" && name.startsWith(`${BASE_PACKAGE}-`)) packs.push({ dir, name });
	}
	return packs.sort((left, right) => left.name.localeCompare(right.name));
}

/** Every `.ts` file under `root`, skipping `node_modules`, sorted. */
function tsFiles(root: string): string[] {
	const found: string[] = [];
	const walk = (dir: string): void => {
		for (const entry of readdirSync(dir, { withFileTypes: true })) {
			if (entry.name === "node_modules") continue;
			const full = join(dir, entry.name);
			if (entry.isDirectory()) {
				walk(full);
				continue;
			}
			if (entry.name.endsWith(".ts")) found.push(full);
		}
	};
	walk(root);
	return found.sort();
}

/** Whether `target` sits inside `dir` on a segment boundary. */
function inside(target: string, dir: string): boolean {
	return target === dir || target.startsWith(`${dir}${sep}`);
}

/** Every import, re-export and dynamic-import specifier in one source. */
function specifiersOf(file: string, source: string): string[] {
	const found: string[] = [];
	const parsed = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
	const visit = (node: ts.Node): void => {
		if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
			found.push(node.moduleSpecifier.text);
		} else if (
			ts.isExportDeclaration(node) &&
			node.moduleSpecifier !== undefined &&
			ts.isStringLiteral(node.moduleSpecifier)
		) {
			found.push(node.moduleSpecifier.text);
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
		}
		ts.forEachChild(node, visit);
	};
	visit(parsed);
	return found;
}

/** The faults in every facet pack under `packagesRoot`, sorted and unique. */
function publicSubpathFaults(packagesRoot: string): string[] {
	const baseDir = join(packagesRoot, BASE_DIR);
	const repoRoot = dirname(packagesRoot);
	const faults = new Set<string>();
	for (const pack of facetPacks(packagesRoot)) {
		for (const file of tsFiles(pack.dir)) {
			const rel = relative(repoRoot, file).split(sep).join("/");
			for (const specifier of specifiersOf(file, readFileSync(file, "utf8"))) {
				if (specifier === BASE_PACKAGE || specifier.startsWith(`${BASE_PACKAGE}/`)) {
					const subpath = specifier === BASE_PACKAGE ? "" : specifier.slice(BASE_PACKAGE.length + 1);
					if (!subpath.startsWith("lib/")) faults.add(`${rel} -> ${specifier}`);
					else if (!existsSync(join(baseDir, subpath))) faults.add(`${rel} -> ${specifier} (missing file)`);
					continue;
				}
				if (!specifier.startsWith(".")) continue;
				const target = resolve(dirname(file), specifier);
				if (!inside(target, baseDir)) continue;
				const baseRel = relative(baseDir, target).split(sep).join("/");
				if (!baseRel.startsWith("lib/")) {
					faults.add(`${rel} -> ${specifier} (resolves to packages/${BASE_DIR}/${baseRel})`);
				}
			}
		}
	}
	return [...faults].sort();
}

/** A synthetic repository root with a base pack and one facet pack. */
function syntheticPackages(files: Record<string, string>): string {
	const root = mkdtempSync(join(tmpdir(), "bytefly-public-subpaths-"));
	temps.push(root);
	for (const [path, source] of Object.entries(files)) {
		const full = join(root, path);
		mkdirSync(dirname(full), { recursive: true });
		writeFileSync(full, source);
	}
	return join(root, "packages");
}

describe("base public subpaths", () => {
	test("no facet source or test imports base outside its lib subpaths", () => {
		expect(publicSubpathFaults(PACKAGES_ROOT)).toEqual([]);
	});

	test("flags a facet extension import, package root and relative escape, while allowing lib subpaths", () => {
		const packages = syntheticPackages({
			"packages/pi-bytefly/package.json": JSON.stringify({ name: BASE_PACKAGE }),
			"packages/pi-bytefly/lib/host/policy.ts": "export const effectOf = () => undefined;\n",
			"packages/pi-bytefly/extensions/plan/policy.ts": "export const planMode = () => undefined;\n",
			"packages/pi-bytefly-code/package.json": JSON.stringify({ name: `${BASE_PACKAGE}-code` }),
			"packages/pi-bytefly-code/extensions/codebase/good.ts": [
				'import { effectOf } from "@gavin-hu/pi-bytefly/lib/host/policy.ts";',
				'export const dynamicLib = () => import("@gavin-hu/pi-bytefly/lib/host/policy.ts");',
				'export const otherPack = "@gavin-hu/pi-bytefly-team/extensions/team/index.ts";',
				"export const ok = effectOf;",
			].join("\n"),
			"packages/pi-bytefly-code/extensions/codebase/bad.ts": [
				'import { planMode } from "@gavin-hu/pi-bytefly/extensions/plan/policy.ts";',
				'import { gone } from "@gavin-hu/pi-bytefly/lib/host/missing.ts";',
				'export const lazy = () => import("@gavin-hu/pi-bytefly/extensions/job/types.ts");',
				'export const root = require("@gavin-hu/pi-bytefly");',
				'export { planMode as again } from "../../../pi-bytefly/extensions/plan/policy.ts";',
			].join("\n"),
		});
		expect(publicSubpathFaults(packages)).toEqual([
			"packages/pi-bytefly-code/extensions/codebase/bad.ts -> ../../../pi-bytefly/extensions/plan/policy.ts (resolves to packages/pi-bytefly/extensions/plan/policy.ts)",
			"packages/pi-bytefly-code/extensions/codebase/bad.ts -> @gavin-hu/pi-bytefly",
			"packages/pi-bytefly-code/extensions/codebase/bad.ts -> @gavin-hu/pi-bytefly/extensions/job/types.ts",
			"packages/pi-bytefly-code/extensions/codebase/bad.ts -> @gavin-hu/pi-bytefly/extensions/plan/policy.ts",
			"packages/pi-bytefly-code/extensions/codebase/bad.ts -> @gavin-hu/pi-bytefly/lib/host/missing.ts (missing file)",
		]);
	});
});
