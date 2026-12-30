/**
 * The intra-extension layering gates for the extensions with subject directories: base's `plan`
 * and `bytefly`, and the facet entries `codebase` and `team`.
 *
 * Cross-pack boundaries are `pack-boundary.test.ts`'s and cross-extension imports are
 * `scripts/isolation.test.ts`'s. This gate keeps the lower directories of an extension — the
 * floor, the records, the models — from growing upward edges into the surfaces, routes, doors or
 * wiring that sit above them, so a large extension keeps the direction its directory names
 * promise.
 */

import { afterAll, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve, sep } from "node:path";
import ts from "typescript";

const PACKAGES_ROOT = resolve(import.meta.dir, "../../../packages");

const temps: string[] = [];
afterAll(() => {
	for (const dir of temps) rmSync(dir, { recursive: true, force: true });
});

/** A subdirectory's edges to the sibling subdirectories of the same extension. */
interface LayerRule {
	readonly from: string;
	/** Sibling layers this layer may not import. */
	readonly forbid: readonly string[];
	/** When present, the only sibling layers this layer may import: a floor names what it reads. */
	readonly only?: readonly string[];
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
	codebase: [
		// The settings reader and the tree reader sit at the floor.
		{ from: "config", forbid: [], only: [] },
		{ from: "tree", forbid: [], only: [] },
		// The diff and comment models read below the page, shell and transport that draw them.
		{ from: "diff", forbid: ["doors", "page", "shell", "transport", "view"] },
		{ from: "comment", forbid: ["doors", "shell", "tree", "view"] },
		// The assembler and the client views read the models, never the routes or the doors.
		{ from: "page", forbid: ["doors", "shell", "transport", "view", "tree"] },
		{ from: "view", forbid: ["doors", "config"] },
		{ from: "transport", forbid: ["doors"] },
		// The shell frame reads the diff and the transport, never the settings or the models above it.
		{ from: "shell", forbid: ["comment", "config", "doors", "page", "tree", "view"] },
	],
	team: [
		// The store floor and the record rungs every feature reads.
		{ from: "session", forbid: [], only: [] },
		{ from: "board", forbid: [], only: ["session"] },
		{ from: "role", forbid: [], only: ["session"] },
		{ from: "inbox", forbid: [], only: ["session"] },
		{ from: "escalation", forbid: [], only: ["board"] },
		{ from: "evidence", forbid: [], only: ["board"] },
		{ from: "git", forbid: [], only: ["board"] },
		{ from: "artifact", forbid: [], only: ["board"] },
		{ from: "roster", forbid: [], only: ["board", "session", "tool"] },
		// The work: cards and mail read the records and each other, never the surfaces or the wiring.
		{ from: "card", forbid: ["mail", "page", "view", "transport", "tui", "command", "round", "lead"] },
		{ from: "mail", forbid: ["page", "view", "transport", "tui", "command", "round", "lead"] },
		// The verb vocabulary and the surfaces sit below the wiring that mounts them.
		{ from: "tool", forbid: [], only: ["card", "mail"] },
		{ from: "transport", forbid: [], only: ["card", "view"] },
		{ from: "view", forbid: [], only: ["board", "card", "inbox", "roster"] },
		{
			from: "page",
			forbid: [
				"command",
				"round",
				"member",
				"lead",
				"mail",
				"tool",
				"tui",
				"artifact",
				"evidence",
				"git",
				"inbox",
				"role",
			],
		},
		{
			from: "tui",
			forbid: [
				"page",
				"view",
				"transport",
				"command",
				"round",
				"member",
				"lead",
				"mail",
				"dispatch",
				"escalation",
				"human",
				"artifact",
				"evidence",
				"git",
				"inbox",
				"role",
			],
		},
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
		const rule = rules.find((entry) => entry.from === fromLayer);
		if (rule === undefined) continue;
		const forbidden = rule.forbid;
		const only = rule.only;
		if (forbidden.length === 0 && only === undefined) continue;
		const fileRel = relative(root, file).split(sep).join("/");
		for (const specifier of specifiersOf(file, readFileSync(file, "utf8"))) {
			if (!specifier.startsWith(".")) continue;
			const target = resolve(dirname(file), specifier);
			if (target === root || !target.startsWith(`${root}${sep}`)) continue;
			const targetLayer = layerOf(root, target);
			if (targetLayer === undefined || targetLayer === fromLayer) continue;
			if (forbidden.includes(targetLayer) || (only !== undefined && !only.includes(targetLayer))) {
				faults.push(`${fileRel} -> ${relative(root, target).split(sep).join("/")}`);
			}
		}
	}
	return faults.sort();
}

/** The pack directory and extension root each workspace manifest declares, by extension name. */
function declaredExtensions(packagesRoot: string): Map<string, { pack: string; extension: string }> {
	const found = new Map<string, { pack: string; extension: string }>();
	for (const entry of readdirSync(packagesRoot, { withFileTypes: true })) {
		if (!entry.isDirectory() || entry.name === "node_modules") continue;
		const manifestPath = join(packagesRoot, entry.name, "package.json");
		if (!existsSync(manifestPath)) continue;
		const manifest = JSON.parse(readFileSync(manifestPath, "utf8")) as {
			pi?: { extensions?: unknown };
		};
		const entries = Array.isArray(manifest.pi?.extensions) ? manifest.pi.extensions : [];
		for (const value of entries) {
			if (typeof value !== "string") continue;
			const match = /^\.\/extensions\/([^/]+)\//.exec(value);
			if (match?.[1] === undefined) continue;
			found.set(match[1], { pack: entry.name, extension: match[1] });
		}
	}
	return found;
}

/** Faults across the configured extensions under `packagesRoot`. */
function extensionLayerFaults(packagesRoot: string): string[] {
	const faults: string[] = [];
	const declared = declaredExtensions(packagesRoot);
	for (const [extension, rules] of Object.entries(RULES)) {
		const located = declared.get(extension);
		if (located === undefined) {
			faults.push(`${extension}/<missing>: no pack manifest declares this extension`);
			continue;
		}
		const root = join(packagesRoot, located.pack, "extensions", located.extension);
		for (const fault of layerFaults(root, rules)) faults.push(`${extension}/${fault}`);
	}
	return faults;
}

/** Build a synthetic packages tree under a temporary directory, manifest per pack included. */
function syntheticPackages(files: Record<string, string>): string {
	const root = mkdtempSync(join(tmpdir(), "bytefly-layering-"));
	temps.push(root);
	const extensionsByPack = new Map<string, Set<string>>();
	for (const [path, source] of Object.entries(files)) {
		const full = join(root, "packages", path);
		mkdirSync(dirname(full), { recursive: true });
		writeFileSync(full, source);
		const [pack, dir, extension] = path.split("/");
		if (pack === undefined || dir !== "extensions" || extension === undefined) continue;
		if (!extensionsByPack.has(pack)) extensionsByPack.set(pack, new Set());
		extensionsByPack.get(pack)?.add(extension);
	}
	for (const [pack, extensions] of extensionsByPack) {
		const entries = [...extensions].sort().map((extension) => `./extensions/${extension}/index.ts`);
		writeFileSync(join(root, "packages", pack, "package.json"), JSON.stringify({ pi: { extensions: entries } }));
	}
	return join(root, "packages");
}

describe("intra-extension layering", () => {
	test("plan, bytefly, codebase and team production sources respect their internal layer directions", () => {
		expect(extensionLayerFaults(PACKAGES_ROOT)).toEqual([]);
	});

	test("a forbidden edge and a floor reaching out of its layer are both flagged", () => {
		const packages = syntheticPackages({
			"base/extensions/plan/doc/model.ts": [
				'import { tool } from "../tools/register.ts";',
				'import { shared } from "../blocks.ts";',
				"export const ok = shared;",
			].join("\n"),
			"base/extensions/plan/tools/register.ts": "export const tool = 1;\n",
			"base/extensions/plan/blocks.ts": "export const shared = 1;\n",
			"base/extensions/bytefly/header/head.ts": 'import { panel } from "../panel/commands.ts";\n',
			"base/extensions/bytefly/panel/commands.ts": "export const panel = 1;\n",
			"code/extensions/codebase/diff/model.ts": 'import { doors } from "../doors/review.ts";\n',
			"code/extensions/codebase/doors/review.ts": "export const doors = 1;\n",
			"team-pack/extensions/team/session/store.ts": 'import { card } from "../card/call.ts";\n',
			"team-pack/extensions/team/card/call.ts": "export const card = 1;\n",
		});
		expect(extensionLayerFaults(packages)).toEqual([
			"plan/doc/model.ts -> tools/register.ts",
			"bytefly/header/head.ts -> panel/commands.ts",
			"codebase/diff/model.ts -> doors/review.ts",
			"team/session/store.ts -> card/call.ts",
		]);
	});
});
