/**
 * The extension entry static-graph ratchet: every extension entry pays its static value imports at
 * start, so each entry's reachable module count may only fall.
 *
 * A static import or value re-export is an edge; `import type`/`export type`, `typeof import()` and
 * dynamic `import()` are not — they do not evaluate at registration. The baseline below is the
 * count after the team package's module moves; raise one deliberately in a commit that says why.
 */

import {
	existsSync,
	mkdirSync,
	mkdtempSync,
	readdirSync,
	readFileSync,
	rmSync,
	statSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve, sep } from "node:path";
import { afterAll, describe, expect, test } from "bun:test";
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

/** Every workspace pack under `packages/`, by its manifest name. */
function packsUnder(packagesRoot: string): Pack[] {
	if (!existsSync(packagesRoot)) return [];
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

/** Every extension entry named by the root manifest or a pack manifest, repo-relative posix. */
function entriesOf(repoRoot: string): string[] {
	const manifests = [join(repoRoot, "package.json")];
	const packagesRoot = join(repoRoot, "packages");
	if (existsSync(packagesRoot)) {
		for (const entry of readdirSync(packagesRoot, { withFileTypes: true })) {
			if (entry.isDirectory() && existsSync(join(packagesRoot, entry.name, "package.json"))) {
				manifests.push(join(packagesRoot, entry.name, "package.json"));
			}
		}
	}
	const entries = new Set<string>();
	for (const manifestPath of manifests) {
		let manifest: { pi?: { extensions?: unknown } };
		try {
			manifest = JSON.parse(readFileSync(manifestPath, "utf8")) as { pi?: { extensions?: unknown } };
		} catch {
			continue;
		}
		const list = manifest.pi?.extensions;
		if (!Array.isArray(list)) continue;
		for (const item of list) {
			if (typeof item !== "string") continue;
			const absolute = resolve(dirname(manifestPath), item);
			entries.add(relative(repoRoot, absolute).split(sep).join("/"));
		}
	}
	return [...entries].sort();
}

/** Whether an import declaration evaluates at module load. */
function isValueImport(node: ts.ImportDeclaration): boolean {
	const clause = node.importClause;
	if (clause === undefined) return true;
	if (clause.isTypeOnly) return false;
	if (clause.name !== undefined) return true;
	const bindings = clause.namedBindings;
	if (bindings === undefined) return true;
	if (ts.isNamespaceImport(bindings)) return true;
	return bindings.elements.some((element) => !element.isTypeOnly);
}

/** Whether an export declaration evaluates its target at module load. */
function isValueExport(node: ts.ExportDeclaration): boolean {
	if (node.isTypeOnly) return false;
	if (node.exportClause === undefined) return true;
	if (ts.isNamespaceExport(node.exportClause)) return true;
	return node.exportClause.elements.some((element) => !element.isTypeOnly);
}

/** The static value import specifiers one source names. */
function staticSpecifiersOf(file: string): string[] {
	const source = readFileSync(file, "utf8");
	const parsed = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
	const found: string[] = [];
	const visit = (node: ts.Node): void => {
		if (ts.isImportDeclaration(node) && isValueImport(node) && ts.isStringLiteral(node.moduleSpecifier)) {
			found.push(node.moduleSpecifier.text);
		} else if (
			ts.isExportDeclaration(node) &&
			isValueExport(node) &&
			node.moduleSpecifier !== undefined &&
			ts.isStringLiteral(node.moduleSpecifier)
		) {
			found.push(node.moduleSpecifier.text);
		} else if (
			ts.isImportEqualsDeclaration(node) &&
			!node.isTypeOnly &&
			ts.isExternalModuleReference(node.moduleReference) &&
			ts.isStringLiteral(node.moduleReference.expression)
		) {
			found.push(node.moduleReference.expression.text);
		}
		ts.forEachChild(node, visit);
	};
	visit(parsed);
	return found;
}

/** The repo file a specifier names, when it names a known source in a pack. */
function targetOf(specifier: string, fromFile: string, packs: readonly Pack[]): string | undefined {
	let target: string | undefined;
	if (specifier.startsWith(".")) {
		target = resolve(dirname(fromFile), specifier);
	} else {
		for (const pack of packs) {
			if (specifier.startsWith(`${pack.name}/`)) {
				target = join(pack.dir, specifier.slice(pack.name.length + 1));
				break;
			}
		}
	}
	if (target === undefined || !existsSync(target)) return undefined;
	return statSync(target).isFile() ? target : undefined;
}

/** The unique files reachable from one entry by static value imports and re-exports. */
function staticClosureOf(entry: string, packs: readonly Pack[]): string[] {
	const seen = new Set<string>();
	const queue = [entry];
	while (queue.length > 0) {
		const file = queue.pop();
		if (file === undefined || seen.has(file)) continue;
		seen.add(file);
		for (const specifier of staticSpecifiersOf(file)) {
			const target = targetOf(specifier, file, packs);
			if (target !== undefined && !seen.has(target)) queue.push(target);
		}
	}
	return [...seen].sort();
}

/**
 * The baseline closure sizes, repo-relative entry → modules.
 *
 * Raised by one for every entry reaching the TUI kit when `host/process-state.ts` became the
 * typed home for the chip and dock-chrome slots shared across Pi's module caches. Raised again for
 * `bytefly` when its host-probe module moved into the extension, and for `goal`, `question`
 * and `serve` when `host/channel.ts` replaced the narrower `host/event-bus.ts` they reach through
 * rails and the mount contract (the other entries already carried that module). Raised again when
 * `host/env.ts` split into `environment.ts`, `worktree.ts` and `session-context.ts` (the worktree
 * module now reaches `process-state.ts` through its typed slot), when `surface/page/paths.ts` and
 * `surface/web/breakpoints.ts` became pure leaves off the look modules, and when the team store's
 * empty-dir helper moved into the extension. Raised by three for `bytefly` when the transcript
 * block split its per-tool policy, typed row state and ANSI call rewriting into `policy.ts`,
 * `row-state.ts` and `ansi.ts`, replacing its tool-name sets and escaped-string surgery. Added
 * `tool-guide` when the advisory hooks split into their own extension, and raised by two for its
 * `command.ts` and `advisory.ts` pure modules. Raised by one for the entries reaching
 * `host/platform.ts`, the one host-platform descriptor that
 * replaced the per-extension OS branches and is reached through `host/files.ts`. Raised by five
 * for `file-read` when the schema took the shared `tool-schema.ts`, the extraction moved to
 * `extract/worker-client.ts` over `host/budget.ts` and its `host/timer.ts`, and the XLSX
 * formatter split into `extract/xlsx-format.ts`. Raised by one for `memory` when recall planning
 * moved out of `format.ts` into `recall.ts`.
 */
const BASELINE: Readonly<Record<string, number>> = {
	"packages/pi-bytefly-code/extensions/codebase/index.ts": 40,
	// team: +1 for tool/define.ts, the shared VerbDef surface that keeps schemas/tables/docs one source,
	// and +1 for host/platform.ts reached through host/files.ts after the platform descriptor merge.
	"packages/pi-bytefly-team/extensions/team/index.ts": 129,
	"packages/pi-bytefly-wechat/extensions/wechat/index.ts": 51,
	"packages/pi-bytefly/extensions/bytefly/index.ts": 111,
	"packages/pi-bytefly/extensions/code/index.ts": 42,
	"packages/pi-bytefly/extensions/context/index.ts": 9,
	"packages/pi-bytefly/extensions/file-open/index.ts": 18,
	"packages/pi-bytefly/extensions/file-read/index.ts": 40,
	"packages/pi-bytefly/extensions/git/index.ts": 88,
	"packages/pi-bytefly/extensions/goal/index.ts": 26,
	// job: +1 for the client's row-cache/announcements split out of the session client.
	"packages/pi-bytefly/extensions/job/index.ts": 43,
	// memory: +1 for recall.ts, the pure injection planning split out of format.ts.
	"packages/pi-bytefly/extensions/memory/index.ts": 31,
	"packages/pi-bytefly/extensions/pending/index.ts": 15,
	"packages/pi-bytefly/extensions/plan/index.ts": 83,
	"packages/pi-bytefly/extensions/question/index.ts": 19,
	"packages/pi-bytefly/extensions/serve/index.ts": 26,
	"packages/pi-bytefly/extensions/subagent/index.ts": 46,
	"packages/pi-bytefly/extensions/todo/index.ts": 43,
	"packages/pi-bytefly/extensions/tool-guide/index.ts": 11,
	"packages/pi-bytefly/extensions/web-access/index.ts": 47,
};

/** Every entry whose closure has no baseline or has grown past it. */
function faultsOf(repoRoot: string, baseline: Readonly<Record<string, number>>): string[] {
	const packagesRoot = join(repoRoot, "packages");
	const packs = packsUnder(packagesRoot);
	const entries = entriesOf(repoRoot);
	const faults: string[] = [];
	for (const entry of entries) {
		const actual = staticClosureOf(join(repoRoot, entry), packs).length;
		const budget = baseline[entry];
		if (budget === undefined) faults.push(`${entry}: missing baseline (actual ${actual})`);
		else if (actual > budget) faults.push(`${entry}: static closure grew from ${budget} to ${actual}`);
	}
	for (const entry of Object.keys(baseline)) {
		if (!entries.includes(entry)) faults.push(`${entry}: baseline names no entry`);
	}
	return faults.sort();
}

/** A synthetic repository with the given repo-relative files. */
function syntheticRoot(files: Record<string, string>): string {
	const root = mkdtempSync(join(tmpdir(), "bytefly-entry-graph-"));
	temps.push(root);
	for (const [path, source] of Object.entries(files)) {
		const full = join(root, path);
		mkdirSync(dirname(full), { recursive: true });
		writeFileSync(full, source);
	}
	return root;
}

describe("extension entry static graph", () => {
	test("no extension entry's static closure grows past its baseline", () => {
		expect(faultsOf(REPO, BASELINE)).toEqual([]);
	});

	test("counts static value imports and ignores type-only and dynamic edges", () => {
		const root = syntheticRoot({
			"package.json": JSON.stringify({ pi: { extensions: ["./packages/pack/extensions/a/index.ts"] } }),
			"packages/pack/package.json": JSON.stringify({
				name: "@gavin-hu/pack",
				pi: { extensions: ["./extensions/a/index.ts"] },
			}),
			"packages/pack/extensions/a/index.ts": [
				'import { value } from "./static.ts";',
				'import type { Shape } from "./typed.ts";',
				'export type { Other } from "./typed.ts";',
				'export const load = async () => import("./lazy.ts");',
				"export const copy = value;",
			].join("\n"),
			"packages/pack/extensions/a/static.ts": 'import { nested } from "./nested.ts";\nexport const value = nested;\n',
			"packages/pack/extensions/a/nested.ts": "export const nested = 1;\n",
			"packages/pack/extensions/a/typed.ts":
				"export interface Shape { n: number }\nexport interface Other { n: number }\n",
			"packages/pack/extensions/a/lazy.ts": "export const lazy = 1;\n",
		});
		const packs = packsUnder(join(root, "packages"));
		const closure = staticClosureOf(join(root, "packages/pack/extensions/a/index.ts"), packs).map((file) =>
			relative(join(root, "packages/pack/extensions/a"), file),
		);
		expect(closure).toEqual(["index.ts", "nested.ts", "static.ts"]);
		expect(faultsOf(root, { "packages/pack/extensions/a/index.ts": 2 })).toEqual([
			"packages/pack/extensions/a/index.ts: static closure grew from 2 to 3",
		]);
	});
});
