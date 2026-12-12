/**
 * The test tree's layout.
 *
 * A suite lives beside the extension or `lib/` subsystem it covers; `test/` holds only the shared
 * helpers, the manifest, the tiers and the package-level contracts; and every test file is declared
 * in `test/suite-manifest.ts` — a root contract under `ROOT_SUITES`, a capability suite under its
 * owner's list. A file outside that shape is a file the next session will not find, which is why this
 * is a law and not a feature test.
 */

import { EXTENSION_SUITES, declaredRootSuites, declaredSuiteFiles } from "../../suite-manifest.ts";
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

/** Every test file under one of the roots the layout governs. */
function testsUnder(tree: Tree, roots: readonly string[]): string[] {
	return tree.paths().filter((path) => roots.some((root) => path.startsWith(root)) && path.endsWith(".test.ts"));
}

export const layout: Law = {
	id: "layout",
	why: "a suite lives beside what it covers, `test/` holds only the tiers and the declared contracts, and every test file is declared",
	check(tree: Tree): string[] {
		const problems: string[] = [];
		const dirs = dirsUnder(tree, "test/");
		const stray = dirs.filter((name) => !TIERS.includes(name));
		if (stray.length > 0)
			problems.push(`test/: add the tier to the list with the first file that lives in it (${stray.join(", ")})`);
		if (!dirs.includes("helpers")) problems.push("test/: the shared helpers are the one directory that always exists");
		// The manifest's fourth list is the whole set: a contract here that is not declared, or a
		// declared one that is gone, is the same failure in either direction.
		const roots = testsUnder(tree, ["test/"]);
		const undeclaredRoot = roots.filter((path) => !declaredRootSuites().includes(path));
		const missingRoot = declaredRootSuites().filter((path) => !roots.includes(path));
		if (undeclaredRoot.length > 0)
			problems.push(`test/: declare the contract in test/suite-manifest.ts (${undeclaredRoot.join(", ")})`);
		if (missingRoot.length > 0)
			problems.push(`test/: create the declared contract, or remove it (${missingRoot.join(", ")})`);

		const suiteLess = kindDirs(tree, "extensions/")
			.flatMap((prefix) => dirsUnder(tree, prefix))
			.filter((name) => (EXTENSION_SUITES[name] ?? []).length === 0);
		if (suiteLess.length > 0)
			problems.push(`declare a capability suite in test/suite-manifest.ts (${suiteLess.join(", ")})`);

		const sourceKinds = [...sourceRoots(tree), ...kindDirs(tree, "scripts/")];
		const looseHelpers = tree
			.paths()
			.filter((path) => path.endsWith("/helpers.ts"))
			.filter((path) => sourceKinds.some((root) => path.startsWith(root)))
			.filter((path) => !path.startsWith("test/helpers"));
		if (looseHelpers.length > 0) problems.push(`a helper lives only under test/helpers (${looseHelpers.join(", ")})`);

		const declared = new Set(declaredSuiteFiles());
		const undeclared = testsUnder(tree, sourceKinds).filter((path) => !declared.has(path));
		if (undeclared.length > 0) problems.push(`declare the suite in test/suite-manifest.ts (${undeclared.join(", ")})`);
		const gone = declaredSuiteFiles().filter((path) => tree.text(path) === undefined);
		if (gone.length > 0)
			problems.push(`create the declared suite, or remove it from the manifest (${gone.join(", ")})`);
		return problems;
	},
	broken(tree: Tree): Tree {
		// A test file nobody declared: the suite the next session will not find.
		return withFiles(tree, { "test/orphan.test.ts": "export {};\n" });
	},
};
