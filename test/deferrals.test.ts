/**
 * One deferral site for the shared config document.
 *
 * Every extension reads its settings from one file, `bytefly.json`, under a section of its own,
 * so the module that reads it is deferred — and it is deferred from exactly one place per
 * extension. #1193 is why the second half is a rule and not a preference: the job entry's two
 * halves each wrote their own `await import()` of `lib/host/config.ts`, both start their load at
 * the same session start (the pending drain calls `load` without awaiting it), and under Pi's
 * loader — one jiti per extension, `moduleCache: false` — the second caller was handed the
 * in-progress module object. `loadConfigSection` is hoisted, so it answered while the module's
 * own `const`s were still uninitialised, and `/jobs` died with "Cannot access
 * 'SHARED_CONFIG_FILE' before initialization" on every call until the next session start.
 *
 * The walk is the extension's whole directory rather than its static graph, because the two
 * sites of a race are exactly the ones the graph already holds. One document, one site is the
 * rule the tree can state; a *screen* two commands open (`lib/tui/screen-session.ts`) and a
 * helper two stores defer (`lib/session/temps.ts`) are different shapes — those two start in
 * different ticks by construction — and a rule for them belongs with the registration budget,
 * where a target deferred from two modules is still fine.
 */

import { writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, test } from "bun:test";
import { tempDir } from "./helpers/env.ts";
import { posixPath } from "./helpers/files.ts";
import { importEdges, resolveFile } from "./helpers/graph.ts";
import { dirsOf, extensionsDir, repo, sourceFiles } from "./helpers/scan.ts";

/** The one document every extension reads, a section of its own apiece. */
const SHARED_DOCUMENT = join(repo, "lib", "host", "config.ts");

/**
 * The `import()` sites in `files` that resolve to `target`, as `path:line`, sorted.
 *
 * A deferral is the edge `deferred` names: a static import is the registration budget's question,
 * and a type-only one is erased, so neither is a load that can be observed mid-flight.
 */
function deferralSites(files: readonly string[], target: string): string[] {
	const wanted = posixPath(target);
	const sites: string[] = [];
	for (const file of files) {
		for (const edge of importEdges(file)) {
			if (!edge.deferred) continue;
			const resolved = resolveFile(file, edge.specifier);
			if (resolved === null || posixPath(resolved) !== wanted) continue;
			sites.push(`${posixPath(relative(repo, file))}:${edge.line}`);
		}
	}
	return sites.sort();
}

describe("the shared config document", () => {
	test("every extension defers it from one module", () => {
		const all = dirsOf(extensionsDir).flatMap((name) =>
			deferralSites(sourceFiles(join(extensionsDir, name)), SHARED_DOCUMENT),
		);
		// A reader that stopped resolving `import()` would make every case below vacuous.
		expect(all.length, "no extension defers lib/host/config.ts at all").toBeGreaterThan(0);

		const offenders = dirsOf(extensionsDir).flatMap((name) => {
			const sites = deferralSites(sourceFiles(join(extensionsDir, name)), SHARED_DOCUMENT);
			if (sites.length <= 1) return [];
			return [
				`extensions/${name}: ${sites.join(", ")} each defer lib/host/config.ts; one module loads it and the other awaits that load`,
			];
		});
		expect(offenders, "two `import()`s of one module in one tick can read a half-initialised namespace").toEqual([]);
	});
});

describe("the deferral reader", () => {
	/** A tree with one target module and the modules a case names, written from source. */
	function fixture(bodies: Record<string, string>): { target: string; files: Record<string, string> } {
		const dir = tempDir("deferrals-");
		const target = join(dir, "target.ts");
		writeFileSync(target, "export const VALUE = 1;\nexport function read(): number {\n\treturn VALUE;\n}\n");
		const files: Record<string, string> = {};
		for (const [name, source] of Object.entries(bodies)) {
			const file = join(dir, name);
			writeFileSync(file, source);
			files[name] = file;
		}
		return { target, files };
	}

	test("counts two sites in two modules, and one in one", () => {
		const { target, files } = fixture({
			"one.ts": 'export const load = (): Promise<unknown> => import("./target.ts");\n',
			"two.ts": 'export const load = (): Promise<unknown> => import("./target.ts");\n',
		});
		expect(deferralSites([files["one.ts"] ?? "", files["two.ts"] ?? ""], target)).toHaveLength(2);
		expect(deferralSites([files["one.ts"] ?? ""], target)).toHaveLength(1);
	});

	test("reads a static import and a type import as no deferral at all", () => {
		const { target, files } = fixture({
			"static.ts":
				'import { read } from "./target.ts";\nimport type { read as Read } from "./target.ts";\nvoid read;\nexport type R = typeof Read;\n',
		});
		expect(deferralSites([files["static.ts"] ?? ""], target)).toEqual([]);
	});

	test("resolves the specifier, so another module's deferral is not counted", () => {
		const { target, files } = fixture({
			"other.ts": 'export const load = (): Promise<unknown> => import("./other-target.ts");\n',
			"other-target.ts": "export const OTHER = 2;\n",
		});
		const other = files["other-target.ts"] ?? "";
		expect(deferralSites([files["other.ts"] ?? ""], target)).toEqual([]);
		expect(deferralSites([files["other.ts"] ?? ""], other)).toHaveLength(1);
	});
});
