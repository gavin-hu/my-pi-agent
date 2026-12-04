/**
 * One deferral site for a module in an entry.
 *
 * Every extension defers most of what it does: a screen, a store, a parser, a page. What must not
 * happen is two modules of one entry each writing their own `import()` of the same target, and
 * #1193 is the proof — the job entry's two halves each loaded `lib/host/config.ts`, both started
 * that load at the same session start (the pending drain calls `load` without awaiting it), and
 * under Pi's loader (one jiti per extension, `moduleCache: false`) the second caller was handed the
 * in-progress module object. `loadConfigSection` is hoisted, so it answered while the module's own
 * `const`s were still uninitialised, and `/jobs` died with "Cannot access 'SHARED_CONFIG_FILE'
 * before initialization" on every call until the next session start.
 *
 * The unit is the module. A target two *files* of one entry defer can be driven in two ticks; a
 * target one file defers twice is that file's own code — the two branches of one action, or a
 * function apiece — and no ordering of them makes a second load observable. So the rule groups by
 * file, and the in-file repeats the tree carries are ordinary code rather than debt.
 *
 * The mechanism is free. The rule counts literals, so a factory record of `lazy` loaders, a plain
 * `() => import(...)` thunk and a collapsed single site all pass — an entry whose graph does not
 * carry `lib/core/lazy.ts` pays nothing for the rule. And a `typeof import("…")` in type position
 * is not a site at all, because `importEdges` reports no node for an `ImportTypeNode`: that is what
 * leaves #1208's `Lazy<typeof import(...)>` record and #1212's session alias correct.
 *
 * One pair may stand, with a row naming the card that retires it: `OWED` holds `session-bus`, whose
 * three pairs are cross-tick latent and whose fix costs a budget module the entry's row cannot take
 * plus 86 call sites in 20 fixtures (#1211). A row is a claim with a deadline — the case below fails
 * a row whose pair has gone, so a fix and its row land together. #1195's twenty-five-row table was
 * the rule abdicating, which is why this is one row and not a table.
 *
 * The walk is the extension's whole directory rather than its static graph, because the two sites of
 * a race are exactly what the graph does not hold. `lib/host/config.ts` keeps a case of its own
 * below: it is this rule's first instance, and the sentence a person reads when its second site
 * comes back.
 */

import { existsSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, test } from "bun:test";
import { tempDir } from "./helpers/env.ts";
import { posixPath } from "./helpers/files.ts";
import { importEdges, resolveFile } from "./helpers/graph.ts";
import { dirsOf, extensionsDir, repo, sourceFiles } from "./helpers/scan.ts";

/** The one document every extension reads, a section of its own apiece. */
const SHARED_DOCUMENT = join(repo, "lib", "host", "config.ts");

/**
 * Every extension on disk, by name: the tree's shape rather than the manifest's claim.
 *
 * A directory without an `index.ts` is not an entry, the same rule the registration budget reads.
 */
const ENTRIES = dirsOf(extensionsDir).filter((name) => existsSync(join(extensionsDir, name, "index.ts")));

/**
 * The modules one entry's files defer, each as the `import()` sites that reach it.
 *
 * One parse per file for the whole entry: the rule asks this once per directory, and a reader that
 * walked it again per target would spend a parse per target on the same text.
 */
function deferralsOf(files: readonly string[]): Map<string, string[]> {
	const byTarget = new Map<string, string[]>();
	for (const file of files) {
		for (const edge of importEdges(file)) {
			// A deferral is the edge `deferred` names: a static import is the budget's question, and a
			// type-only form is erased, so neither is a load that can be observed mid-flight.
			if (!edge.deferred) continue;
			const resolved = resolveFile(file, edge.specifier);
			if (resolved === null) continue;
			const target = posixPath(resolved);
			const sites = byTarget.get(target) ?? [];
			sites.push(`${posixPath(relative(repo, file))}:${edge.line}`);
			byTarget.set(target, sites);
		}
	}
	for (const sites of byTarget.values()) sites.sort();
	return byTarget;
}

/** The `import()` sites in `files` that resolve to `target`, as `path:line`, sorted. */
function deferralSites(files: readonly string[], target: string): string[] {
	return deferralsOf(files).get(posixPath(target)) ?? [];
}

/** The module a `path:line` site names. */
function moduleOfSite(site: string): string {
	return site.slice(0, site.lastIndexOf(":"));
}

/** One target two modules of one entry defer, and the sites that defer it. */
interface Pair {
	/** The module, repo-relative, as a failure names it. */
	target: string;
	/** Its sites, as `path:line`, sorted. */
	sites: string[];
}

/**
 * The modules one entry defers from two or more of its own files.
 *
 * Grouped by file, not by site: two `import()`s in one module are that module's own code, and two
 * files can be driven in different ticks — which is the shape #1193 found, and the only shape this
 * rule is about.
 */
function pairsOf(files: readonly string[]): Pair[] {
	const pairs: Pair[] = [];
	for (const [target, sites] of deferralsOf(files)) {
		if (new Set(sites.map(moduleOfSite)).size <= 1) continue;
		pairs.push({ target: posixPath(relative(repo, target)), sites });
	}
	return pairs;
}

/**
 * The entries whose pair stands, each naming the card that will collapse it.
 *
 * A `why` is the measurement the card was parked with, because a row that says only "later" is the
 * comment #1195's table became. `#1211` is blocked rather than dropped: its three pairs are
 * cross-tick latent, and the fix costs one budget module (the bus measures 42 against a row of 42)
 * plus 86 call sites across 20 fixture files.
 */
interface Owed {
	/** The card that retires the row, as the board spells an id. */
	card: string;
	/** What the tree does today, and what its fix costs. */
	why: string;
}

const OWED: Readonly<Record<string, Owed>> = {
	"session-bus": {
		card: "#1211",
		why: "three cross-tick latent pairs (`lib/session/record.ts`, `hosts.ts`, `temps.ts`); the fix costs one budget module and 86 call sites in 20 fixtures",
	},
	board: {
		card: "#1276",
		why: "thirteen pairs, every one of them latent until #1254 moved the domain out of `lib/workflow/` and so into the walk this rule takes; the fix is one loader module per target, which is a refactor rather than a rename",
	},
};

describe("every module an entry defers", () => {
	test("is deferred from one module of that entry", () => {
		const byEntry = new Map(ENTRIES.map((name) => [name, deferralsOf(sourceFiles(join(extensionsDir, name)))]));
		const deferred = [...byEntry.values()].flatMap((byTarget) => [...byTarget.values()]).flat();
		// A walker that stopped resolving `import()` would pass the assertion below vacuously.
		expect(deferred.length, "the walk found no deferral in the tree at all").toBeGreaterThan(150);

		const offenders = [...byEntry].flatMap(([name, byTarget]) => {
			if (name in OWED) return [];
			return [...byTarget]
				.filter(([, sites]) => new Set(sites.map(moduleOfSite)).size > 1)
				.map(
					([target, sites]) =>
						`extensions/${name}: ${posixPath(relative(repo, target))} is deferred from ${sites.join(", ")}; one module loads it and every other site awaits that load — or a row in OWED naming the card that will collapse the pair`,
				);
		});
		expect(
			offenders,
			"two `import()`s of one module in two modules of one entry can read a half-initialised namespace (#1193)",
		).toEqual([]);
	});

	test("a row names the card that retires it, and an entry that still has the pair", () => {
		for (const [name, row] of Object.entries(OWED)) {
			expect(row.card, `OWED["${name}"] must name the card that will retire the row`).toMatch(/^#\d+$/);
			expect(row.why.trim(), `OWED["${name}"] must say what the tree does today`).not.toBe("");
			expect(ENTRIES, `OWED names extensions/${name}, which is not an entry on disk`).toContain(name);
			expect(
				pairsOf(sourceFiles(join(extensionsDir, name))).map((pair) => pair.target),
				`OWED["${name}"] has outlived its pair: ${row.card} landed, so drop the row`,
			).not.toEqual([]);
		}
	});
});

describe("the shared config document", () => {
	test("every extension defers it from one module", () => {
		const all = ENTRIES.flatMap((name) => deferralSites(sourceFiles(join(extensionsDir, name)), SHARED_DOCUMENT));
		// A reader that stopped resolving `import()` would make every case below vacuous.
		expect(all.length, "no extension defers lib/host/config.ts at all").toBeGreaterThan(0);

		const offenders = ENTRIES.flatMap((name) => {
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

	test("makes a pair of two modules, and no pair of two sites in one module", () => {
		// The rule's unit, proved rather than asserted: the same two literals that red the rule when
		// they sit in two files pass when they sit in one, because one file is one load path.
		const { files } = fixture({
			"one.ts": 'export const load = (): Promise<unknown> => import("./target.ts");\n',
			"two.ts": 'export const load = (): Promise<unknown> => import("./target.ts");\n',
			"twice.ts":
				'export const load = (): Promise<unknown> => import("./target.ts");\nexport const again = (): Promise<unknown> => import("./target.ts");\n',
		});
		expect(pairsOf([files["one.ts"] ?? "", files["two.ts"] ?? ""])).toHaveLength(1);
		expect(pairsOf([files["twice.ts"] ?? ""])).toHaveLength(0);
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
