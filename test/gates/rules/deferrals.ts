/**
 * One deferral site for a module in an entry.
 *
 * Every extension defers most of what it does: a screen, a store, a parser, a page. What must not happen
 * is two modules of one entry each writing their own `import()` of the same target — #1193's bug, where
 * the job entry's two halves each loaded `lib/host/config.ts` at the same session start and the second
 * caller was handed a half-initialised module. The unit is the module, not the site: two `import()`s in
 * one file are that file's own code and no ordering of them makes a second load observable, while two
 * files can be driven in different ticks.
 *
 * The mechanism is free — a factory of `lazy` loaders, a `() => import(...)` thunk and a single site all
 * pass — and a `typeof import("…")` in type position is not a site at all, because the reader reports
 * the `import()` call and nothing else.
 *
 * A pair may stand for a while only as a row naming the card that retires it, and the row reds the day
 * that card lands. No row stands today.
 */

import type { Law } from "../law.ts";
import { edgesOf, entriesOf, resolveSpecifier } from "../graph.ts";
import { type Tree, withFiles } from "../tree.ts";

/** The one document every extension reads, a section of its own apiece: the rule's first instance. */
const SHARED_DOCUMENT = "lib/host/config.ts";

/** The fewest deferral sites the tree is known to hold, below which the reader has stopped resolving. */
const LEAST_SITES = 150;

/** One target two modules of one entry defer, and the sites that defer it. */
interface Pair {
	target: string;
	sites: string[];
}

/**
 * The modules an entry's files defer, each as the `path:line` sites that reach it.
 *
 * `edgesOf` reports a dynamic `import()` as a deferral and a static or type-only form as not one, which
 * is the whole distinction the rule is about.
 */
function deferralsOf(tree: Tree, files: readonly string[]): Map<string, string[]> {
	const byTarget = new Map<string, string[]>();
	for (const file of files) {
		for (const edge of edgesOf(tree, file)) {
			if (!edge.deferred) continue;
			const target = resolveSpecifier(tree, file, edge.specifier);
			if (target === undefined) continue;
			const sites = byTarget.get(target) ?? [];
			sites.push(`${file}:${edge.line}`);
			byTarget.set(target, sites);
		}
	}
	for (const sites of byTarget.values()) sites.sort();
	return byTarget;
}

/** The module a `path:line` site names. */
function moduleOfSite(site: string): string {
	return site.slice(0, site.lastIndexOf(":"));
}

/** Every module one entry owns: the whole directory, because the two sites of a race are not its graph. */
function filesOf(tree: Tree, dir: string): string[] {
	return tree
		.paths()
		.filter((path) => path.startsWith(`${dir}/`) && path.endsWith(".ts") && !path.endsWith(".test.ts"));
}

/** The entry directories the tree holds, by the manifests' own claim. */
function entryDirs(tree: Tree): string[] {
	return entriesOf(tree)
		.filter((path) => path.endsWith("/index.ts"))
		.map((path) => path.slice(0, -"/index.ts".length));
}

/** The modules one entry defers from two or more of its own files. */
function pairsOf(tree: Tree, dir: string): Pair[] {
	const pairs: Pair[] = [];
	for (const [target, sites] of deferralsOf(tree, filesOf(tree, dir))) {
		if (new Set(sites.map(moduleOfSite)).size <= 1) continue;
		pairs.push({ target, sites });
	}
	return pairs;
}

/** The entries whose pair stands, each naming the card that will collapse it. */
const OWED: Readonly<Record<string, string>> = {};

/** The module the tree holds at this package-relative path, wherever it lives. */
function sharedDocument(tree: Tree): string | undefined {
	return tree.paths().find((path) => path === SHARED_DOCUMENT || path.endsWith(`/${SHARED_DOCUMENT}`));
}

export const deferrals: Law = {
	id: "deferrals",
	why: "a module an entry defers is deferred from one of that entry's modules, and lib/host/config.ts is deferred once per entry",
	check(tree: Tree): string[] {
		const problems: string[] = [];
		const dirs = entryDirs(tree);
		const document = sharedDocument(tree);
		if (dirs.length === 0) return ["no entry was found, so every rule below is vacuous"];

		const totals = dirs.map((dir) => deferralsOf(tree, filesOf(tree, dir)));
		const sites = totals.flatMap((byTarget) => [...byTarget.values()]).flat();
		if (sites.length <= LEAST_SITES) problems.push(`${sites.length} deferral sites; the reader stopped resolving`);

		for (const dir of dirs) {
			if (dir in OWED) continue;
			for (const pair of pairsOf(tree, dir)) {
				problems.push(
					`${dir}: ${pair.target} is deferred from ${pair.sites.join(", ")}; one module loads it and every other site awaits that load — or a row in OWED naming the card that will collapse the pair`,
				);
			}
		}

		for (const [dir, row] of Object.entries(OWED)) {
			if (!/^#\d+$/.test(row)) problems.push(`OWED["${dir}"]: ${row} is not a card id`);
			if (!dirs.includes(dir)) problems.push(`OWED names ${dir}, which is not an entry on disk`);
			if (pairsOf(tree, dir).length === 0) problems.push(`OWED["${dir}"] has outlived its pair: ${row} landed`);
		}

		if (document === undefined) return [...problems, `${SHARED_DOCUMENT} is not in the tree`];
		let deferredAtAll = 0;
		for (const dir of dirs) {
			const at = deferralsOf(tree, filesOf(tree, dir)).get(document) ?? [];
			deferredAtAll += at.length;
			if (at.length <= 1) continue;
			problems.push(`${dir}: ${at.join(", ")} each defer ${SHARED_DOCUMENT}; one module loads it and the other awaits`);
		}
		if (deferredAtAll === 0) problems.push(`no entry defers ${SHARED_DOCUMENT}, so the rule above is vacuous`);
		return problems;
	},
	broken(tree: Tree): Tree {
		// Two files of one entry defering the same module: #1193's shape, proved by construction.
		const dir = entryDirs(tree)[0];
		if (dir === undefined) return withFiles(tree, { "extensions/x/index.ts": "export const x = 1;\n" });
		const loader = (name: string): string =>
			`export const ${name} = (): Promise<unknown> => import("@gavin-hu/pi-bytefly/lib/base/text.ts");\n`;
		return withFiles(tree, { [`${dir}/a.ts`]: loader("one"), [`${dir}/b.ts`]: loader("two") });
	},
};
