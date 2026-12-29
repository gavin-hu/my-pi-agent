/**
 * The intra-extension layering gate for the two largest base extensions.
 *
 * Cross-pack boundaries are `pack-boundary.test.ts`'s and cross-extension imports are
 * `scripts/isolation.test.ts`'s. This gate keeps the model and surface directories inside `plan`
 * and `bytefly` from growing upward edges into the tool or panel layers that sit above them, so a
 * 20k-line extension keeps the direction its directory names promise.
 */

import { afterAll, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve, sep } from "node:path";
import ts from "typescript";

const PACKAGES_ROOT = resolve(import.meta.dir, "../../../packages");

const temps: string[] = [];
afterAll(() => {
	for (const dir of temps) rmSync(dir, { recursive: true, force: true });
});

/** A subdirectory that may not be imported by another subdirectory of the same extension. */
interface LayerRule {
	readonly from: string;
	readonly forbid: readonly string[];
}

/** Forbidden edges, kept small enough to match the production graph rather than a wish list. */
const RULES: Readonly<Record<string, readonly LayerRule[]>> = {
	plan: [
		{ from: "doc", forbid: ["tools", "web", "render", "review"] },
		{ from: "review", forbid: ["tools", "web", "render"] },
		{ from: "render", forbid: ["tools", "web"] },
		{ from: "web", forbid: ["tools"] },
	],
	bytefly: [
		{ from: "settings", forbid: ["panel", "header", "update", "transcript", "composer", "project"] },
		{
			from: "transcript",
			forbid: ["settings", "panel", "header", "footer", "update", "notify", "project", "composer"],
		},
		{ from: "header", forbid: ["panel", "footer", "transcript", "composer", "project", "notify"] },
		{ from: "footer", forbid: ["panel", "header", "transcript", "composer", "project"] },
		{
			from: "composer",
			forbid: ["panel", "header", "footer", "transcript", "update", "notify", "project", "settings"],
		},
		{
			from: "notify",
			forbid: ["settings", "panel", "header", "footer", "update", "transcript", "composer", "project"],
		},
		{
			from: "update",
			forbid: ["settings", "panel", "header", "footer", "transcript", "composer", "notify", "project"],
		},
		{ from: "project", forbid: ["panel", "header", "transcript", "composer", "notify", "update"] },
	],
};

/** Every `.ts` file under a directory, skipping tests and `node_modules`. */
function productionFiles(root: string): string[] {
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
		} else if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) {
			const argument = node.arguments[0];
			if (argument !== undefined && ts.isStringLiteral(argument)) found.push(argument.text);
		}
		ts.forEachChild(node, visit);
	};
	visit(parsed);
	return found;
}

/** The first subdirectory segment under `root`, or `undefined` for a root-level file. */
function layerOf(root: string, file: string): string | undefined {
	const rel = relative(root, file);
	const segments = rel.split(sep);
	return segments.length > 1 ? segments[0] : undefined;
}

/** Forbidden internal edges under one extension root. */
function layerFaults(root: string, rules: readonly LayerRule[]): string[] {
	const faults: string[] = [];
	for (const file of productionFiles(root)) {
		const fromLayer = layerOf(root, file);
		if (fromLayer === undefined) continue;
		const forbidden = rules.find((rule) => rule.from === fromLayer)?.forbid ?? [];
		if (forbidden.length === 0) continue;
		const fileRel = relative(root, file).split(sep).join("/");
		for (const specifier of specifiersOf(file, readFileSync(file, "utf8"))) {
			if (!specifier.startsWith(".")) continue;
			const target = resolve(dirname(file), specifier);
			if (target === root || !target.startsWith(`${root}${sep}`)) continue;
			const targetLayer = layerOf(root, target);
			if (targetLayer === undefined || targetLayer === fromLayer) continue;
			if (forbidden.includes(targetLayer)) {
				faults.push(`${fileRel} -> ${relative(root, target).split(sep).join("/")}`);
			}
		}
	}
	return faults.sort();
}

/** Faults across the configured extensions under `packagesRoot`. */
function extensionLayerFaults(packagesRoot: string): string[] {
	const faults: string[] = [];
	for (const [extension, rules] of Object.entries(RULES)) {
		const root = join(packagesRoot, "pi-bytefly", "extensions", extension);
		for (const fault of layerFaults(root, rules)) faults.push(`${extension}/${fault}`);
	}
	return faults;
}

/** Build a synthetic packages tree under a temporary directory. */
function syntheticPackages(files: Record<string, string>): string {
	const root = mkdtempSync(join(tmpdir(), "bytefly-layering-"));
	temps.push(root);
	for (const [path, source] of Object.entries(files)) {
		const full = join(root, "packages", path);
		mkdirSync(dirname(full), { recursive: true });
		writeFileSync(full, source);
	}
	return join(root, "packages");
}

describe("intra-extension layering", () => {
	test("plan and bytefly production sources respect their internal layer directions", () => {
		expect(extensionLayerFaults(PACKAGES_ROOT)).toEqual([]);
	});

	test("a model layer importing a surface or tool layer is flagged", () => {
		const packages = syntheticPackages({
			"pi-bytefly/extensions/plan/doc/model.ts": [
				'import { tool } from "../tools/register.ts";',
				'import { shared } from "../blocks.ts";',
				"export const ok = shared;",
			].join("\n"),
			"pi-bytefly/extensions/plan/tools/register.ts": "export const tool = 1;\n",
			"pi-bytefly/extensions/plan/blocks.ts": "export const shared = 1;\n",
			"pi-bytefly/extensions/bytefly/header/head.ts": 'import { panel } from "../panel/commands.ts";\n',
			"pi-bytefly/extensions/bytefly/panel/commands.ts": "export const panel = 1;\n",
		});
		expect(extensionLayerFaults(packages)).toEqual([
			"plan/doc/model.ts -> tools/register.ts",
			"bytefly/header/head.ts -> panel/commands.ts",
		]);
	});
});
