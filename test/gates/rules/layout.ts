/**
 * The test tree's layout.
 *
 * A suite lives beside the extension or `lib/` subsystem it covers; `test/` holds only the shared
 * helpers, the tiers and the package-level contracts; and the path is the declaration: any `*.test.ts`
 * under a package's `extensions/` or `lib/`, under `scripts/`, or under `test/` is a suite, and a
 * `.test.ts` anywhere else is a layout failure. A file outside that shape is a file the next session
 * will not find, which is why this is a law and not a feature test.
 */

import type { Law } from "../law.ts";
import { kindDirs, sourceRoots, type Tree, withFiles } from "../tree.ts";

/**
 * The directories `test/` may hold.
 *
 * `helpers/` is the shared doubles every case may import; a tier holds library code *and the cases
 * about that library*, so it is a directory rather than another helper. A tier joins this list with
 * the first file that lives in it — nothing is admitted in advance, because a directory that holds
 * nothing is a promise rather than a place.
 *
 * `ledger/` and `gates/` are the two entries that are not tiers: they hold data a gate reads — one
 * module per named suite height, and one module per law — and admitting them to this one list is
 * what keeps the list closed rather than growing a second allowlist (#1247, #1256).
 */
const TIERS: readonly string[] = ["helpers", "kernel", "property", "acceptance", "ledger", "gates"];

/** The directories directly under a prefix. */
function dirsUnder(tree: Tree, prefix: string): string[] {
	const found = new Set<string>();
	for (const path of tree.paths()) {
		if (!path.startsWith(prefix)) continue;
		const [first, ...rest] = path.slice(prefix.length).split("/");
		if (first !== undefined && first !== "" && rest.length > 0) found.add(first);
	}
	return [...found].sort();
}

export const layout: Law = {
	id: "layout",
	why: "a suite lives beside what it covers, `test/` holds only the tiers and the package-level contracts, and a test file outside those roots is refused",
	check(tree: Tree): string[] {
		const problems: string[] = [];
		const dirs = dirsUnder(tree, "test/");
		const stray = dirs.filter((name) => !TIERS.includes(name));
		if (stray.length > 0)
			problems.push(`test/: add the tier to the list with the first file that lives in it (${stray.join(", ")})`);
		if (!dirs.includes("helpers")) problems.push("test/: the shared helpers are the one directory that always exists");

		const tests = tree.paths().filter((path) => path.endsWith(".test.ts"));
		const suiteLess = kindDirs(tree, "extensions/").flatMap((prefix) =>
			dirsUnder(tree, prefix)
				.filter((name) => !tests.some((path) => path.startsWith(`${prefix}${name}/`)))
				.map((name) => `${prefix}${name}`),
		);
		if (suiteLess.length > 0)
			problems.push(`every extension directory holds a suite beside it (${suiteLess.join(", ")})`);

		const sourceKinds = [...sourceRoots(tree), ...kindDirs(tree, "scripts/")];
		const looseHelpers = tree
			.paths()
			.filter((path) => path.endsWith("/helpers.ts"))
			.filter((path) => sourceKinds.some((root) => path.startsWith(root)))
			.filter((path) => !path.startsWith("test/helpers"));
		if (looseHelpers.length > 0) problems.push(`a helper lives only under test/helpers (${looseHelpers.join(", ")})`);

		const roots = ["test/", ...sourceKinds];
		const strayTests = tests.filter((path) => !roots.some((root) => path.startsWith(root)));
		if (strayTests.length > 0)
			problems.push(`a suite lives under test/, scripts/, or beside its extension or lib (${strayTests.join(", ")})`);
		return problems;
	},
	broken(tree: Tree): Tree {
		// A test file outside every root the layout admits: the suite the next session will not find.
		return withFiles(tree, { "docs/orphan.test.ts": "export {};\n" });
	},
};
